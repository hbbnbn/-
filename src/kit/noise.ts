/**
 * Детерминированный шум с зерном.
 *
 * Все функции чистые: результат зависит только от координат, зерна и параметров; состояния нет,
 * память в процессе вычисления не выделяется (кроме необязательного объекта результата `worley2`,
 * который в горячих циклах следует передавать готовым). Зерно — целое число (берутся младшие 32 бита);
 * разные зёрна дают независимые поля.
 *
 * Координаты — в единицах решётки шума: период решётки равен 1. Чтобы получить шум с характерным
 * размером λ метров, координаты делят на λ.
 *
 * Диапазоны:
 *   valueNoise*, gradientNoise*, fbm* — [−1, 1], среднее около нуля;
 *   worley2 — расстояния до ближайшей (F1) и второй по близости (F2) опорной точки, F1 ≤ F2.
 *
 * Периодические варианты повторяются по первой координате с целым периодом `period` (в ячейках
 * решётки): f(x + period, …) = f(x, …). Они нужны по окружности: если азимут φ перевести в
 * x = φ / 2π · period, шов на φ = 0 исчезает.
 */

/** Перемешивание 32-битного целого (lowbias32): каждый бит входа влияет на все биты выхода. */
function mix(h: number): number {
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15
  h = Math.imul(h, 0x846ca68b)
  h ^= h >>> 16
  return h >>> 0
}

/** Начальное значение хеша для зерна. */
function seedHash(seed: number): number {
  return mix((seed ^ 0x5bd1e995) >>> 0)
}

const TO_UNIT = 1 / 4294967296

/** Остаток от деления, всегда неотрицательный. */
function wrap(i: number, period: number): number {
  const m = i % period
  return m < 0 ? m + period : m
}

/** Сглаживающая кривая пятой степени: нулевые первая и вторая производные на концах. */
function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

/** Единичные направления градиентов на плоскости. */
const GRAD2 = (() => {
  const n = 64
  const g = new Float64Array(n * 2)
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2
    g[i * 2] = Math.cos(a)
    g[i * 2 + 1] = Math.sin(a)
  }
  return g
})()

/** Единичные направления градиентов в пространстве (равномерно по сфере, спираль Фибоначчи). */
const GRAD3 = (() => {
  const n = 64
  const g = new Float64Array(n * 3)
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < n; i++) {
    const z = 1 - ((i + 0.5) / n) * 2
    const r = Math.sqrt(1 - z * z)
    const a = golden * i
    g[i * 3] = r * Math.cos(a)
    g[i * 3 + 1] = r * Math.sin(a)
    g[i * 3 + 2] = z
  }
  return g
})()

/** Наибольшее значение градиентного шума с единичными градиентами — √N/2; множители приводят диапазон к [−1, 1]. */
const GRAD2_SCALE = Math.SQRT2
const GRAD3_SCALE = 2 / Math.sqrt(3)

function clampUnit(v: number): number {
  return v > 1 ? 1 : v < -1 ? -1 : v
}

// ---------------------------------------------------------------------------------------------
// Шум значений.

function value2(x: number, y: number, seed: number, period: number): number {
  const fx = Math.floor(x)
  const fy = Math.floor(y)
  const tx = x - fx
  const ty = y - fy
  let ix0 = fx | 0
  let ix1 = (fx + 1) | 0
  if (period > 0) {
    ix0 = wrap(ix0, period)
    ix1 = wrap(ix1, period)
  }
  const iy0 = fy | 0
  const h = seedHash(seed)
  const hx0 = mix(h ^ ix0)
  const hx1 = mix(h ^ ix1)
  const v00 = mix(hx0 ^ iy0) * TO_UNIT
  const v10 = mix(hx1 ^ iy0) * TO_UNIT
  const v01 = mix(hx0 ^ ((iy0 + 1) | 0)) * TO_UNIT
  const v11 = mix(hx1 ^ ((iy0 + 1) | 0)) * TO_UNIT
  const u = fade(tx)
  const v = fade(ty)
  const a = v00 + (v10 - v00) * u
  const b = v01 + (v11 - v01) * u
  return (a + (b - a) * v) * 2 - 1
}

/** Шум значений на плоскости: случайные значения в узлах решётки, гладкая интерполяция. Диапазон [−1, 1]. */
export function valueNoise2(x: number, y: number, seed: number): number {
  return value2(x, y, seed, 0)
}

/** Шум значений, периодический по x с целым периодом `period` (ячеек). */
export function valueNoise2Periodic(x: number, y: number, period: number, seed: number): number {
  return value2(x, y, seed, checkPeriod(period))
}

/** Шум значений в пространстве. Диапазон [−1, 1]. */
export function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const fx = Math.floor(x)
  const fy = Math.floor(y)
  const fz = Math.floor(z)
  const u = fade(x - fx)
  const v = fade(y - fy)
  const w = fade(z - fz)
  const ix = fx | 0
  const iy = fy | 0
  const iz = fz | 0
  const h = seedHash(seed)
  let result = 0
  // Восемь вершин ячейки, трилинейная интерполяция со сглаживанием.
  for (let k = 0; k < 2; k++) {
    const hz = mix(h ^ ((iz + k) | 0))
    let plane = 0
    for (let j = 0; j < 2; j++) {
      const hy = mix(hz ^ ((iy + j) | 0))
      const a = mix(hy ^ ix) * TO_UNIT
      const b = mix(hy ^ ((ix + 1) | 0)) * TO_UNIT
      const row = a + (b - a) * u
      plane = j === 0 ? row : plane + (row - plane) * v
    }
    result = k === 0 ? plane : result + (plane - result) * w
  }
  return result * 2 - 1
}

// ---------------------------------------------------------------------------------------------
// Градиентный шум (Перлин).

function gradient2(x: number, y: number, seed: number, period: number): number {
  const fx = Math.floor(x)
  const fy = Math.floor(y)
  const dx = x - fx
  const dy = y - fy
  let ix0 = fx | 0
  let ix1 = (fx + 1) | 0
  if (period > 0) {
    ix0 = wrap(ix0, period)
    ix1 = wrap(ix1, period)
  }
  const iy0 = fy | 0
  const iy1 = (fy + 1) | 0
  const h = seedHash(seed)
  const hx0 = mix(h ^ ix0)
  const hx1 = mix(h ^ ix1)
  const g00 = (mix(hx0 ^ iy0) & 63) * 2
  const g10 = (mix(hx1 ^ iy0) & 63) * 2
  const g01 = (mix(hx0 ^ iy1) & 63) * 2
  const g11 = (mix(hx1 ^ iy1) & 63) * 2
  const n00 = GRAD2[g00]! * dx + GRAD2[g00 + 1]! * dy
  const n10 = GRAD2[g10]! * (dx - 1) + GRAD2[g10 + 1]! * dy
  const n01 = GRAD2[g01]! * dx + GRAD2[g01 + 1]! * (dy - 1)
  const n11 = GRAD2[g11]! * (dx - 1) + GRAD2[g11 + 1]! * (dy - 1)
  const u = fade(dx)
  const v = fade(dy)
  const a = n00 + (n10 - n00) * u
  const b = n01 + (n11 - n01) * u
  return clampUnit((a + (b - a) * v) * GRAD2_SCALE)
}

/** Градиентный шум Перлина на плоскости. Диапазон [−1, 1], ноль в узлах решётки. */
export function gradientNoise2(x: number, y: number, seed: number): number {
  return gradient2(x, y, seed, 0)
}

/** Градиентный шум, периодический по x с целым периодом `period` (ячеек). */
export function gradientNoise2Periodic(x: number, y: number, period: number, seed: number): number {
  return gradient2(x, y, seed, checkPeriod(period))
}

function gradient3(x: number, y: number, z: number, seed: number, period: number): number {
  const fx = Math.floor(x)
  const fy = Math.floor(y)
  const fz = Math.floor(z)
  const dx = x - fx
  const dy = y - fy
  const dz = z - fz
  const u = fade(dx)
  const v = fade(dy)
  const w = fade(dz)
  let ix0 = fx | 0
  let ix1 = (fx + 1) | 0
  if (period > 0) {
    ix0 = wrap(ix0, period)
    ix1 = wrap(ix1, period)
  }
  const iy = fy | 0
  const iz = fz | 0
  const h = seedHash(seed)
  let result = 0
  for (let k = 0; k < 2; k++) {
    const hz = mix(h ^ ((iz + k) | 0))
    const ez = dz - k
    let plane = 0
    for (let j = 0; j < 2; j++) {
      const hy = mix(hz ^ ((iy + j) | 0))
      const ey = dy - j
      const ga = (mix(hy ^ ix0) & 63) * 3
      const gb = (mix(hy ^ ix1) & 63) * 3
      const a = GRAD3[ga]! * dx + GRAD3[ga + 1]! * ey + GRAD3[ga + 2]! * ez
      const b = GRAD3[gb]! * (dx - 1) + GRAD3[gb + 1]! * ey + GRAD3[gb + 2]! * ez
      const row = a + (b - a) * u
      plane = j === 0 ? row : plane + (row - plane) * v
    }
    result = k === 0 ? plane : result + (plane - result) * w
  }
  return clampUnit(result * GRAD3_SCALE)
}

/** Градиентный шум Перлина в пространстве. Диапазон [−1, 1]. */
export function gradientNoise3(x: number, y: number, z: number, seed: number): number {
  return gradient3(x, y, z, seed, 0)
}

/** Градиентный шум в пространстве, периодический по x с целым периодом `period` (ячеек). */
export function gradientNoise3Periodic(x: number, y: number, z: number, period: number, seed: number): number {
  return gradient3(x, y, z, seed, checkPeriod(period))
}

function checkPeriod(period: number): number {
  if (!Number.isInteger(period) || period < 1) throw new Error(`Период шума должен быть целым числом ячеек не меньше 1, получено ${period}`)
  return period
}

// ---------------------------------------------------------------------------------------------
// Фрактальная сумма октав.

/** Параметры фрактального шума fbm2() и fbm3(): сумма октав базового шума. */
export interface FbmOptions {
  /** Зерно; у каждой октавы своё, производное от него. */
  seed: number
  /** Число октав (по умолчанию 4). */
  octaves?: number
  /** Во сколько раз растёт частота от октавы к октаве (по умолчанию 2). */
  lacunarity?: number
  /** Во сколько раз падает амплитуда от октавы к октаве (по умолчанию 0,5). */
  gain?: number
  /**
   * Основа: gradient — градиентный шум (по умолчанию); value — шум значений;
   * ridged — «гребни» 1 − 2|g|, где g — градиентный шум: острые хребты и складки.
   */
  basis?: 'gradient' | 'value' | 'ridged'
  /**
   * Период по x на основной октаве, ячеек (целое). Если задан, сумма периодична по x с этим периодом:
   * период каждой октавы округляется до целого, частота октавы чуть подправляется под него.
   */
  period?: number
}

function octaveSeed(seed: number, octave: number): number {
  return mix((seed + Math.imul(octave + 1, 0x632be5ab)) >>> 0)
}

function checkFbm(o: FbmOptions): number {
  const octaves = o.octaves ?? 4
  if (!Number.isInteger(octaves) || octaves < 1 || octaves > 24) throw new Error(`Число октав должно быть целым от 1 до 24, получено ${octaves}`)
  if (o.period !== undefined) checkPeriod(o.period)
  return octaves
}

/** Сумма октав шума на плоскости, нормированная к диапазону [−1, 1]. */
export function fbm2(x: number, y: number, o: FbmOptions): number {
  const octaves = checkFbm(o)
  const lacunarity = o.lacunarity ?? 2
  const gain = o.gain ?? 0.5
  const basis = o.basis ?? 'gradient'
  let sum = 0
  let norm = 0
  let amplitude = 1
  let frequency = 1
  for (let i = 0; i < octaves; i++) {
    const seed = octaveSeed(o.seed, i)
    let period = 0
    let f = frequency
    if (o.period !== undefined) {
      period = Math.max(1, Math.round(o.period * frequency))
      f = period / o.period
    }
    let n: number
    if (basis === 'value') n = value2(x * f, y * f, seed, period)
    else {
      n = gradient2(x * f, y * f, seed, period)
      if (basis === 'ridged') n = 1 - 2 * Math.abs(n)
    }
    sum += n * amplitude
    norm += amplitude
    amplitude *= gain
    frequency *= lacunarity
  }
  return sum / norm
}

/** Сумма октав шума в пространстве, нормированная к диапазону [−1, 1]. */
export function fbm3(x: number, y: number, z: number, o: FbmOptions): number {
  const octaves = checkFbm(o)
  const lacunarity = o.lacunarity ?? 2
  const gain = o.gain ?? 0.5
  const basis = o.basis ?? 'gradient'
  let sum = 0
  let norm = 0
  let amplitude = 1
  let frequency = 1
  for (let i = 0; i < octaves; i++) {
    const seed = octaveSeed(o.seed, i)
    let period = 0
    let f = frequency
    if (o.period !== undefined) {
      period = Math.max(1, Math.round(o.period * frequency))
      f = period / o.period
    }
    let n: number
    if (basis === 'value') {
      if (period > 0) throw new Error('Периодический шум значений в пространстве не поддерживается: возьмите basis gradient')
      n = valueNoise3(x * f, y * f, z * f, seed)
    } else {
      n = gradient3(x * f, y * f, z * f, seed, period)
      if (basis === 'ridged') n = 1 - 2 * Math.abs(n)
    }
    sum += n * amplitude
    norm += amplitude
    amplitude *= gain
    frequency *= lacunarity
  }
  return sum / norm
}

// ---------------------------------------------------------------------------------------------
// Клеточный шум Уорли.

/** Клеточный шум Ворли в точке: расстояния до ближайшей и второй точки и номер ячейки ближайшей. */
export interface WorleyResult {
  /** Расстояние до ближайшей опорной точки (в единицах решётки). */
  f1: number
  /** Расстояние до второй по близости опорной точки. */
  f2: number
  /** 32-битный идентификатор ячейки ближайшей точки: одинаков во всей области её влияния. */
  id: number
}

function worley(x: number, y: number, seed: number, period: number, out: WorleyResult): WorleyResult {
  const fx = Math.floor(x)
  const fy = Math.floor(y)
  const tx = x - fx
  const ty = y - fy
  const h = seedHash(seed)
  let f1 = Infinity
  let f2 = Infinity
  let id = 0
  // Опорная точка — одна на ячейку. Сначала соседние ячейки 3 × 3, затем внешнее кольцо 5 × 5 —
  // только те его ячейки, которые ещё могут оказаться ближе F2.
  for (let ring = 1; ring <= 2; ring++) {
    for (let j = -ring; j <= ring; j++) {
      const gapY = j > 0 ? j - ty : j < 0 ? ty - (j + 1) : 0
      for (let i = -ring; i <= ring; i++) {
        if (ring === 2 && Math.abs(i) < 2 && Math.abs(j) < 2) continue
        const gapX = i > 0 ? i - tx : i < 0 ? tx - (i + 1) : 0
        if (gapX * gapX + gapY * gapY >= f2) continue
        let cx = (fx + i) | 0
        if (period > 0) cx = wrap(cx, period)
        const cy = (fy + j) | 0
        const cell = mix(mix(h ^ cx) ^ cy)
        const px = i + (cell & 0xffff) / 65536 - tx
        const py = j + (cell >>> 16) / 65536 - ty
        const d = px * px + py * py
        if (d < f1) {
          f2 = f1
          f1 = d
          id = cell
        } else if (d < f2) {
          f2 = d
        }
      }
    }
  }
  out.f1 = Math.sqrt(f1)
  out.f2 = Math.sqrt(f2)
  out.id = id
  return out
}

/**
 * Клеточный шум Уорли на плоскости: одна случайная опорная точка в каждой ячейке решётки.
 * Возвращает F1, F2 (F2 − F1 даёт сетку границ ячеек) и идентификатор ячейки ближайшей точки.
 * В горячих циклах передавайте готовый объект `out`.
 */
export function worley2(x: number, y: number, seed: number, out: WorleyResult = { f1: 0, f2: 0, id: 0 }): WorleyResult {
  return worley(x, y, seed, 0, out)
}

/** Клеточный шум Уорли, периодический по x с целым периодом `period` (ячеек). */
export function worley2Periodic(
  x: number,
  y: number,
  period: number,
  seed: number,
  out: WorleyResult = { f1: 0, f2: 0, id: 0 },
): WorleyResult {
  return worley(x, y, seed, checkPeriod(period), out)
}

/** Детерминированное число в [0, 1) по двум целым и зерну — для разброса параметров по ячейкам. */
export function hash2Unit(ix: number, iy: number, seed: number): number {
  return mix(mix(seedHash(seed) ^ (ix | 0)) ^ (iy | 0)) * TO_UNIT
}
