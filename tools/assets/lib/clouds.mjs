/**
 * Прозрачность облаков из цветного снимка VIIRS («Blue Marble 2015») и безоблачной основы BMNG.
 *
 * Модель в линейном свете, по пикселю: C = B·(1−a) + W·a, где C — яркость снимка с облаками,
 * B — яркость поверхности (BMNG), W = 0,85 — яркость облака (серо-белое). Отсюда
 * a = (Yc − Yb)/(W − Yb). Это перенос на Node модели lab-скрипта cloud_alpha.py с двумя добавками,
 * которых там не было:
 *
 *  1. Лёд и снег. Над яркой поверхностью (Yb > 0,45) облако на снимке неотличимо от поверхности,
 *     знаменатель W − Yb близок к нулю и a шумит. Прозрачность плавно гасится до нуля к Yb = 0,72:
 *     Антарктида и Гренландия остаются без облаков, лёд и так белый в цветовой карте.
 *  2. Солнечный блик. На спутнике Suomi NPP блик на воде даёт полосы ложной «облачности» на
 *     низких широтах. Оценка по океану: «пол» прозрачности (15-й процентиль по ячейке 0,2°×1°
 *     над чистой водой), из него выделяются полосы уже 7° по долготе (раскрытие min–max вдоль
 *     полосы, наклонённой на 12,7°/cos φ), устойчивые по 15 широтам (35-й процентиль); блик
 *     вычитается над водой между 45° ю. ш. и 35° с. ш. Полосы ослабляются, но не пропадают
 *     полностью — см. docs/accuracy.md.
 *
 * Жёсткие пределы метода: полярная ночь (чёрные пиксели снимка) даёт a = 0; цветные пиксели
 * (насыщенность, лесные пожары, мелководье с бликом) не считаются облаком: a умножается на
 * 1 − 2·насыщенность.
 */
import { SRGB_TO_LINEAR, luminance709 } from './color.mjs'

export const CLOUD_WHITE = 0.85
export const ICE_RELIABLE_BELOW = 0.45
export const ICE_UNRELIABLE_ABOVE = 0.72
export const GLINT_SLANT_DEG = 12.7
export const GLINT_OPEN_CELLS = 35
export const GLINT_PERSIST_ROWS = 15
export const GLINT_PERSIST_PERCENTILE = 35
export const GLINT_FLOOR_PERCENTILE = 15
export const GLINT_MAX = 0.35
export const GLINT_LAT_MIN = -45
export const GLINT_LAT_MAX = 35

/**
 * Первичная прозрачность. `viirs` — RGB 8 бит (w·h·3), `baseY` — линейная яркость BMNG (w·h).
 * Возвращает { alpha: Float32Array, nodata: Uint8Array (1 — нет данных) }.
 */
export function cloudAlphaRaw({ viirs, baseY, width, height, white = CLOUD_WHITE }) {
  const n = width * height
  const alpha = new Float32Array(n)
  const nodata = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const r8 = viirs[i * 3]
    const g8 = viirs[i * 3 + 1]
    const b8 = viirs[i * 3 + 2]
    const mx = Math.max(r8, g8, b8)
    if (mx < 4) {
      nodata[i] = 1
      continue
    }
    const mn = Math.min(r8, g8, b8)
    const yc = luminance709(SRGB_TO_LINEAR[r8], SRGB_TO_LINEAR[g8], SRGB_TO_LINEAR[b8])
    const yb = baseY[i]
    let a = (yc - yb) / Math.max(white - yb, 1e-3)
    a = a < 0 ? 0 : a > 1 ? 1 : a
    const sat = (mx - mn) / mx
    const k = 1 - 2 * sat
    alpha[i] = k <= 0 ? 0 : a * (k > 1 ? 1 : k)
  }
  return { alpha, nodata }
}

/** Гасит прозрачность над яркой поверхностью (лёд, снег) по яркости основы. */
export function applyIceReliability(alpha, baseY) {
  const lo = ICE_RELIABLE_BELOW
  const hi = ICE_UNRELIABLE_ABOVE
  for (let i = 0; i < alpha.length; i++) {
    const y = baseY[i]
    if (y <= lo) continue
    alpha[i] = y >= hi ? 0 : alpha[i] * ((hi - y) / (hi - lo))
  }
}

/** Процентиль с линейной интерполяцией (как numpy.percentile) по отсортированному массиву длины n. */
function percentileSorted(sorted, n, p) {
  if (n === 0) return NaN
  const pos = (p / 100) * (n - 1)
  const lo = Math.floor(pos)
  const hi = Math.min(lo + 1, n - 1)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

function runMinMax(x, rows, cols, k, useMax) {
  const out = new Float32Array(x.length)
  const half = k >> 1
  for (let r = 0; r < rows; r++) {
    const base = r * cols
    for (let c = 0; c < cols; c++) {
      let m = useMax ? -Infinity : Infinity
      for (let d = -half; d <= half; d++) {
        const v = x[base + ((c - d + cols * 4) % cols)]
        if (useMax ? v > m : v < m) m = v
      }
      out[base + c] = m
    }
  }
  return out
}

/**
 * Оценка блика на грубой сетке (rows×cols, по умолчанию 180×1800: 1° по широте, 0,2° по долготе).
 * `water` — 255 вода, `nodata` — 1 нет данных, `baseY` — линейная яркость основы.
 * Возвращает { glint: Float32Array (rows·cols), rows, cols, floor: Float32Array (NaN — нет чистой воды) }.
 */
export function estimateGlint({ alpha, baseY, water, nodata, width, height, rows = 180, cols = 1800 }) {
  // 1. «Пол» прозрачности по ячейкам над чистой водой.
  const floor = new Float32Array(rows * cols).fill(NaN)
  const buf = new Float32Array(Math.ceil(width / cols + 1) * Math.ceil(height / rows + 1))
  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor((r * height) / rows)
    const y1 = Math.floor(((r + 1) * height) / rows)
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * width) / cols)
      const x1 = Math.floor(((c + 1) * width) / cols)
      let m = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0, i = y * width + x0; x < x1; x++, i++) {
          if (water[i] === 255 && nodata[i] === 0 && baseY[i] < 0.2) buf[m++] = alpha[i]
        }
      }
      if (m < (y1 - y0) * (x1 - x0) * 0.3) continue
      const part = buf.subarray(0, m).sort()
      floor[r * cols + c] = percentileSorted(part, m, GLINT_FLOOR_PERCENTILE)
    }
  }

  // 2. Сдвиг рядов вдоль наклона полосы блика (в клетках на градус широты).
  const cellsPerDeg = cols / 360
  const latOf = (r) => 90 - ((r + 0.5) * 180) / rows
  const shift = new Int32Array(rows)
  let acc = 0
  for (let r = 0; r < rows; r++) {
    shift[r] = Math.round(acc)
    const slope = (Math.tan((GLINT_SLANT_DEG * Math.PI) / 180) / Math.cos((latOf(r) * Math.PI) / 180)) * cellsPerDeg * (180 / rows)
    acc += slope
  }
  const shear = (x, sign) => {
    const out = new Float32Array(x.length)
    for (let r = 0; r < rows; r++) {
      const s = sign * shift[r]
      for (let c = 0; c < cols; c++) {
        const v = x[r * cols + ((((c + s) % cols) + cols) % cols)]
        out[r * cols + c] = v
      }
    }
    return out
  }
  const valid = new Float32Array(rows * cols)
  const fz = new Float32Array(rows * cols)
  for (let i = 0; i < fz.length; i++) {
    if (Number.isNaN(floor[i])) continue
    fz[i] = floor[i]
    valid[i] = 1
  }
  const S = shear(fz, +1)
  const V = shear(valid, +1)
  const opened = runMinMax(runMinMax(S, rows, cols, GLINT_OPEN_CELLS, false), rows, cols, GLINT_OPEN_CELLS, true)
  const th = new Float32Array(rows * cols)
  for (let i = 0; i < th.length; i++) {
    const t = S[i] - opened[i]
    th[i] = V[i] > 0.5 ? Math.min(GLINT_MAX, Math.max(0, t)) : NaN
  }

  // 3. Устойчивость по широте: процентиль по окну из K рядов (NaN пропускаются).
  const K = GLINT_PERSIST_ROWS
  const half = K >> 1
  const p = new Float32Array(rows * cols)
  const win = new Float32Array(K)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let m = 0
      for (let d = -half; d <= half; d++) {
        const rr = r + d
        if (rr < 0 || rr >= rows) continue
        const v = th[rr * cols + c]
        if (!Number.isNaN(v)) win[m++] = v
      }
      if (m < K * 0.5) continue
      const part = win.subarray(0, m).sort()
      p[r * cols + c] = percentileSorted(part, m, GLINT_PERSIST_PERCENTILE)
    }
  }
  const g = shear(p, -1)
  for (let r = 0; r < rows; r++) {
    const lat = latOf(r)
    const taper = Math.min(1, Math.max(0, Math.min((lat - GLINT_LAT_MIN) / 10, (GLINT_LAT_MAX - lat) / 10)))
    for (let c = 0; c < cols; c++) g[r * cols + c] *= taper
  }
  return { glint: g, rows, cols, floor }
}

/** Вычитает блик над водой: a' = clamp((a − G)/(1 − G)), G — билинейно развёрнутая грубая сетка. */
export function applyGlint(alpha, { glint, rows, cols }, water, width, height) {
  const x0s = new Int32Array(width)
  const x1s = new Int32Array(width)
  const fxs = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    const xi = ((x + 0.5) * cols) / width - 0.5
    const f = Math.floor(xi)
    x0s[x] = ((f % cols) + cols) % cols
    x1s[x] = (x0s[x] + 1) % cols
    fxs[x] = xi - f
  }
  const gy = new Float32Array(cols)
  let maxG = 0
  for (let y = 0; y < height; y++) {
    const yi = ((y + 0.5) * rows) / height - 0.5
    const yf = Math.floor(yi)
    const y0 = Math.min(rows - 1, Math.max(0, yf))
    const y1 = Math.min(rows - 1, Math.max(0, yf + 1))
    const fy = Math.min(1, Math.max(0, yi - yf))
    let any = false
    for (let c = 0; c < cols; c++) {
      const v = glint[y0 * cols + c] * (1 - fy) + glint[y1 * cols + c] * fy
      gy[c] = v
      if (v > 0) any = true
    }
    if (!any) continue
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (water[i] !== 255) continue
      const G = gy[x0s[x]] * (1 - fxs[x]) + gy[x1s[x]] * fxs[x]
      if (G <= 0) continue
      if (G > maxG) maxG = G
      const a = (alpha[i] - G) / (1 - G)
      alpha[i] = a < 0 ? 0 : a > 1 ? 1 : a
    }
  }
  return maxG
}
