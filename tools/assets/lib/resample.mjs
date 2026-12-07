/**
 * Потоковое изменение размера картинки с раздельными проходами (по строке, затем по столбцам).
 *
 * Исходные снимки огромны (21600×10800 — 233 млн пикселей), поэтому строки приходят по одной,
 * сразу переводятся в линейный свет через таблицу, сжимаются по горизонтали и накапливаются в
 * нескольких строках результата; готовая строка отдаётся в `onRow`. В памяти — только результат
 * и несколько строк, а не весь снимок.
 *
 * Края: по долготе (X) изображение замкнуто (шов на 180° не виден), по широте (Y) — край
 * повторяется. Фильтры: `lanczos3` (резкий, для цвета и огней), `box` (среднее по площади, для
 * масок и маленьких карт), `catmull` (бикубический, для увеличения), `triangle`.
 */

function lanczos3(x) {
  const a = Math.abs(x)
  if (a < 1e-9) return 1
  if (a >= 3) return 0
  const px = Math.PI * x
  return (3 * Math.sin(px) * Math.sin(px / 3)) / (px * px)
}

function catmull(x) {
  const a = Math.abs(x)
  if (a < 1) return 1.5 * a * a * a - 2.5 * a * a + 1
  if (a < 2) return -0.5 * a * a * a + 2.5 * a * a - 4 * a + 2
  return 0
}

function triangle(x) {
  const a = Math.abs(x)
  return a < 1 ? 1 - a : 0
}

const KERNELS = {
  lanczos3: { support: 3, f: lanczos3 },
  catmull: { support: 2, f: catmull },
  triangle: { support: 1, f: triangle },
}

/**
 * План одной оси: для каждого пикселя результата — список индексов исходных пикселей и весов
 * (сумма весов равна 1). Формат CSR: пиксель j использует элементы offsets[j]…offsets[j+1]−1.
 */
export function axisPlan(srcSize, dstSize, filter, wrap) {
  const scale = srcSize / dstSize
  const idx = []
  const w = []
  const offsets = new Int32Array(dstSize + 1)
  const fold = (i) => {
    if (wrap) return ((i % srcSize) + srcSize) % srcSize
    return i < 0 ? 0 : i >= srcSize ? srcSize - 1 : i
  }
  for (let j = 0; j < dstSize; j++) {
    offsets[j] = idx.length
    const c = (j + 0.5) * scale // центр пикселя результата в координатах исходника (края пикселей — целые)
    const start = idx.length
    let sum = 0
    if (filter === 'box' && scale >= 1) {
      const h = scale / 2
      for (let i = Math.floor(c - h); i < c + h; i++) {
        const o = Math.min(c + h, i + 1) - Math.max(c - h, i)
        if (o <= 0) continue
        idx.push(fold(i))
        w.push(o)
        sum += o
      }
    } else {
      const k = KERNELS[filter === 'box' ? 'triangle' : filter]
      if (!k) throw new Error(`resample: неизвестный фильтр ${filter}`)
      const fs = Math.max(scale, 1) // при уменьшении фильтр растягивается
      const r = k.support * fs
      for (let i = Math.ceil(c - r - 0.5); i <= Math.floor(c + r - 0.5); i++) {
        const v = k.f((i + 0.5 - c) / fs)
        if (v === 0) continue
        idx.push(fold(i))
        w.push(v)
        sum += v
      }
    }
    for (let t = start; t < idx.length; t++) w[t] /= sum
  }
  offsets[dstSize] = idx.length
  return { offsets, idx: Int32Array.from(idx), w: Float32Array.from(w) }
}

/** Вертикальный план, инвертированный: для каждой исходной строки — какие строки результата она питает. */
function invertPlan(plan, srcSize, dstSize) {
  const lists = Array.from({ length: srcSize }, () => new Map())
  const last = new Int32Array(dstSize)
  for (let j = 0; j < dstSize; j++) {
    let mx = 0
    for (let t = plan.offsets[j]; t < plan.offsets[j + 1]; t++) {
      const y = plan.idx[t]
      lists[y].set(j, (lists[y].get(j) ?? 0) + plan.w[t])
      if (y > mx) mx = y
    }
    last[j] = mx
  }
  return { users: lists.map((m) => [...m.entries()].sort((a, b) => a[0] - b[0])), last }
}

/**
 * Изменение размера потоком строк.
 *
 *   const rs = new Resampler({ srcW, srcH, dstW, dstH, channels: 3, filter: 'lanczos3', lut: SRGB_TO_LINEAR,
 *                              onRow: (j, row) => {...} })
 *   rs.push(y, bytes)   // y = 0…srcH−1 строго по порядку; bytes — строка srcW·channels (Uint8 с `lut` или Float32)
 *
 * `onRow(j, row)` получает строку результата (Float32Array длиной dstW·channels; буфер потом
 * используется повторно — копируйте то, что нужно сохранить).
 */
export class Resampler {
  constructor({ srcW, srcH, dstW, dstH, channels = 1, filter = 'lanczos3', filterY = filter, wrapX = true, wrapY = false, lut = null, onRow }) {
    this.srcW = srcW
    this.srcH = srcH
    this.dstW = dstW
    this.dstH = dstH
    this.channels = channels
    this.lut = lut
    this.onRow = onRow
    this.px = axisPlan(srcW, dstW, filter, wrapX)
    const py = axisPlan(srcH, dstH, filterY, wrapY)
    const inv = invertPlan(py, srcH, dstH)
    this.users = inv.users
    this.last = inv.last
    this.hrow = new Float32Array(dstW * channels)
    this.active = new Map()
    this.pool = []
    this.next = 0
    // Строки результата, закрывающиеся на строке y исходника.
    this.closing = Array.from({ length: srcH }, () => [])
    for (let j = 0; j < dstH; j++) this.closing[this.last[j]].push(j)
  }

  push(y, data) {
    if (y !== this.next) throw new Error(`Resampler: строки должны идти по порядку (ждали ${this.next}, пришла ${y})`)
    this.next++
    this.horizontal(data)
    const hrow = this.hrow
    const n = hrow.length
    for (const [j, wy] of this.users[y]) {
      let acc = this.active.get(j)
      if (!acc) {
        acc = this.pool.pop() ?? new Float32Array(n)
        acc.fill(0)
        this.active.set(j, acc)
      }
      for (let i = 0; i < n; i++) acc[i] += wy * hrow[i]
    }
    for (const j of this.closing[y]) {
      const acc = this.active.get(j)
      this.onRow(j, acc)
      this.active.delete(j)
      this.pool.push(acc)
    }
  }

  horizontal(data) {
    const { offsets, idx, w } = this.px
    const { dstW, channels: C, lut, hrow } = this
    if (C === 3) {
      if (lut) {
        for (let x = 0; x < dstW; x++) {
          let r = 0
          let g = 0
          let b = 0
          for (let t = offsets[x], e = offsets[x + 1]; t < e; t++) {
            const i = idx[t] * 3
            const wk = w[t]
            r += wk * lut[data[i]]
            g += wk * lut[data[i + 1]]
            b += wk * lut[data[i + 2]]
          }
          const o = x * 3
          hrow[o] = r
          hrow[o + 1] = g
          hrow[o + 2] = b
        }
      } else {
        for (let x = 0; x < dstW; x++) {
          let r = 0
          let g = 0
          let b = 0
          for (let t = offsets[x], e = offsets[x + 1]; t < e; t++) {
            const i = idx[t] * 3
            const wk = w[t]
            r += wk * data[i]
            g += wk * data[i + 1]
            b += wk * data[i + 2]
          }
          const o = x * 3
          hrow[o] = r
          hrow[o + 1] = g
          hrow[o + 2] = b
        }
      }
    } else if (C === 1) {
      for (let x = 0; x < dstW; x++) {
        let s = 0
        if (lut) for (let t = offsets[x], e = offsets[x + 1]; t < e; t++) s += w[t] * lut[data[idx[t]]]
        else for (let t = offsets[x], e = offsets[x + 1]; t < e; t++) s += w[t] * data[idx[t]]
        hrow[x] = s
      }
    } else {
      for (let x = 0; x < dstW; x++) {
        for (let c = 0; c < C; c++) {
          let s = 0
          for (let t = offsets[x], e = offsets[x + 1]; t < e; t++) s += w[t] * (lut ? lut[data[idx[t] * C + c]] : data[idx[t] * C + c])
          hrow[x * C + c] = s
        }
      }
    }
  }
}

/**
 * Целая картинка в Float32Array → Float32Array нужного размера (для небольших и промежуточных карт).
 * `src` — srcW·srcH·channels чисел; `lut` — необязательная таблица для байтовых данных.
 */
export function resampleImage(src, srcW, srcH, channels, dstW, dstH, opts = {}) {
  const out = new Float32Array(dstW * dstH * channels)
  const rs = new Resampler({
    srcW,
    srcH,
    dstW,
    dstH,
    channels,
    filter: opts.filter ?? 'lanczos3',
    filterY: opts.filterY ?? opts.filter ?? 'lanczos3',
    wrapX: opts.wrapX ?? true,
    wrapY: opts.wrapY ?? false,
    lut: opts.lut ?? null,
    onRow: (j, row) => out.set(row, j * dstW * channels),
  })
  const stride = srcW * channels
  for (let y = 0; y < srcH; y++) rs.push(y, src.subarray(y * stride, (y + 1) * stride))
  return out
}
