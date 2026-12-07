/**
 * Мелкая повторяющаяся фурнитура: крепёж, заклёпки, электрические разъёмы, штуцеры трубопроводов,
 * хомуты и бандажи, петли, замки, ручки и простые органы управления на панелях.
 *
 * Каждая функция строит ОДИН прототип для экземплярной отрисовки (src/craft/prototypes.ts): одна
 * сетка — один материал. Вещи из нескольких материалов (разъём с изолятором, лампа с линзой, кнопка
 * с ободком) собираются из нескольких прототипов функциями размещения в src/craft/hardware.ts.
 *
 * Система прототипа: начало на посадочной поверхности, ось +Y — наружу от неё, плоскость XZ — сама
 * поверхность. Азимут ψ отсчитывается от +X к −Z (против часовой стрелки при взгляде с +Y): точка на
 * радиусе r — (r·cos ψ, y, −r·sin ψ), как у контуров в plate.ts. Исключения оговорены у функций:
 * проходные штуцеры и бандажи стоят на оси трубы или жгута, ось X — вдоль неё (как у кадров
 * framesAlong из path.ts).
 *
 * Уровни детализации:
 *   0 — крупный план: настоящие фаски (дуги пересечения конуса фаски с гранями шестигранника),
 *       скругления кромок, шлицы и углубления под ключ, резьба намечена двумя-тремя канавками;
 *   1 — упрощённые фаски, без канавок; головка болта — 50–100 треугольников;
 *   2 — простые призмы и цилиндры без шлицев и фасок;
 *   3 — то же, грубее (на этом уровне мелочь обычно вовсе не рисуется, см. LOD_FEATURE_SIZE).
 *
 * Сетки замкнуты и ориентированы наружу. Составные тела (головка и выступающий конец шпильки, бурт
 * под головкой, перья шлица над основанием головки) собираются из нескольких замкнутых оболочек,
 * входящих друг в друга: скрытые внутренние грани дешевле булевых операций и снаружи не видны.
 * Объём такой сетки по формуле дивергенции — сумма объёмов оболочек, а не объём тела.
 */
import { Matrix4, ShapeUtils, Vector2, Vector3 } from 'three'
import { lathe } from './lathe'
import type { MeshBuilder } from './mesh'
import { type OutlineVertex, type Profile, type ProfilePoint, circleProfile, outline, rectProfile } from './profile'
import { filletPath, sweep } from './sweep'
import { type Lod, arcSegments, circleSegments } from './tess'

const TAU = Math.PI * 2
const HALF_PI = Math.PI / 2
const DEG = Math.PI / 180
const SQRT3 = Math.sqrt(3)

/** Миллиметры в метры. */
function mm(value: number): number {
  return value * 1e-3
}

// ---------------------------------------------------------------------------------------------
// Проверки входа
// ---------------------------------------------------------------------------------------------

function positive(value: number, what: string): void {
  if (!(value > 0) || !Number.isFinite(value)) throw new Error(`${what}: нужно положительное число, получено ${value}`)
}

function nonNegative(value: number, what: string): void {
  if (!(value >= 0) || !Number.isFinite(value)) throw new Error(`${what}: нужно неотрицательное число, получено ${value}`)
}

function lessThan(value: number, limit: number, what: string): void {
  if (!(value < limit)) throw new Error(`${what}: ${value} м — должно быть меньше ${limit} м`)
}

// ---------------------------------------------------------------------------------------------
// Разбиение
// ---------------------------------------------------------------------------------------------

/**
 * Наименьшее число сегментов окружности мелкой фурнитуры по уровням детализации. Допуск стрелки
 * у болта диаметром 5 мм на дальних уровнях дал бы треугольник; силуэт круглой головки не должен
 * становиться многоугольником раньше, чем сама головка перестанет рисоваться.
 */
export const HARDWARE_MIN_SEGMENTS: readonly [number, number, number, number] = [12, 8, 6, 6]

/** Число сегментов окружности радиуса radius для фурнитуры: из допуска стрелки, но не меньше минимума уровня. */
export function roundSegments(radius: number, lod: Lod): number {
  return circleSegments(radius, lod, HARDWARE_MIN_SEGMENTS[lod])
}

/** Число точек на сторону шестигранника для фаски: на крупном плане дуга пересечения видна. */
function hexSamples(lod: Lod): number {
  return lod === 0 ? 4 : lod === 1 ? 2 : 1
}

// ---------------------------------------------------------------------------------------------
// Сетка из строк и столбцов
// ---------------------------------------------------------------------------------------------

/**
 * Прямоугольная сетка вершин rows × cols. Столбцы идут «по кругу» (вдоль строки), строки — «вдоль
 * образующей». Наружу смотрит du × dv, где u — направление вдоль строки, v — от строки к следующей:
 * для колец против часовой стрелки (взгляд с +Y), идущих снизу вверх, это нормаль от оси.
 */
class Grid {
  readonly pos: Float64Array
  readonly nrm: Float64Array

  constructor(
    readonly rows: number,
    readonly cols: number,
  ) {
    this.pos = new Float64Array(rows * cols * 3)
    this.nrm = new Float64Array(rows * cols * 3)
  }

  /** Записать вершину (i, j); нормаль нормируется. */
  set(i: number, j: number, x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    const k = (i * this.cols + j) * 3
    this.pos[k] = x
    this.pos[k + 1] = y
    this.pos[k + 2] = z
    const len = Math.hypot(nx, ny, nz) || 1
    this.nrm[k] = nx / len
    this.nrm[k + 1] = ny / len
    this.nrm[k + 2] = nz / len
  }

  x(i: number, j: number): number {
    return this.pos[(i * this.cols + j) * 3]!
  }

  y(i: number, j: number): number {
    return this.pos[(i * this.cols + j) * 3 + 1]!
  }

  z(i: number, j: number): number {
    return this.pos[(i * this.cols + j) * 3 + 2]!
  }

  emit(b: MeshBuilder): void {
    emitGrid(b, this.rows, this.cols, this.pos, this.nrm)
  }
}

function samePoint(p: Float64Array, i: number, j: number): boolean {
  return p[i * 3] === p[j * 3] && p[i * 3 + 1] === p[j * 3 + 1] && p[i * 3 + 2] === p[j * 3 + 2]
}

/** Удвоенная площадь треугольника (i, j, k) буфера положений, в квадрате. */
function area2sq(p: Float64Array, i: number, j: number, k: number): number {
  const ax = p[j * 3]! - p[i * 3]!
  const ay = p[j * 3 + 1]! - p[i * 3 + 1]!
  const az = p[j * 3 + 2]! - p[i * 3 + 2]!
  const bx = p[k * 3]! - p[i * 3]!
  const by = p[k * 3 + 1]! - p[i * 3 + 1]!
  const bz = p[k * 3 + 2]! - p[i * 3 + 2]!
  const cx = ay * bz - az * by
  const cy = az * bx - ax * bz
  const cz = ax * by - ay * bx
  return cx * cx + cy * cy + cz * cz
}

/** Треугольники с совпавшими вершинами (полюс, сошедшийся столбец) пропускаются. */
const MIN_AREA2_SQ = 1e-40

function emitGrid(b: MeshBuilder, rows: number, cols: number, pos: Float64Array, nrm: Float64Array): void {
  const base = b.vertexCount
  const v = new Float64Array(cols)
  for (let i = 0; i < rows; i++) {
    let u = 0
    for (let j = 0; j < cols; j++) {
      const k = (i * cols + j) * 3
      if (j > 0) u += Math.hypot(pos[k]! - pos[k - 3]!, pos[k + 1]! - pos[k - 2]!, pos[k + 2]! - pos[k - 1]!)
      if (i > 0) {
        const q = k - cols * 3
        v[j] = v[j]! + Math.hypot(pos[k]! - pos[q]!, pos[k + 1]! - pos[q + 1]!, pos[k + 2]! - pos[q + 2]!)
      }
      b.vertex(pos[k]!, pos[k + 1]!, pos[k + 2]!, nrm[k]!, nrm[k + 1]!, nrm[k + 2]!, u, v[j]!)
    }
  }
  for (let i = 0; i + 1 < rows; i++) {
    for (let j = 0; j + 1 < cols; j++) {
      const a = i * cols + j
      const c = a + cols + 1
      const d = a + cols
      if (!samePoint(pos, a, a + 1) && !samePoint(pos, a + 1, c) && !samePoint(pos, a, c) && area2sq(pos, a, a + 1, c) > MIN_AREA2_SQ) {
        b.tri(base + a, base + a + 1, base + c)
      }
      if (!samePoint(pos, a, c) && !samePoint(pos, c, d) && !samePoint(pos, a, d) && area2sq(pos, a, c, d) > MIN_AREA2_SQ) {
        b.tri(base + a, base + c, base + d)
      }
    }
  }
}

/** Две оси в плоскости с нормалью n (для развёртки крышек): t1, t2 и n — правая тройка. */
function planeAxes(nx: number, ny: number, nz: number): [number, number, number, number, number, number] {
  // Вспомогательная ось — наименее параллельная нормали.
  let hx = 0
  let hy = 0
  let hz = 0
  if (Math.abs(ny) < 0.9) hy = 1
  else hx = 1
  // t1 = h × n, t2 = n × t1.
  let ax = hy * nz - hz * ny
  let ay = hz * nx - hx * nz
  let az = hx * ny - hy * nx
  const la = Math.hypot(ax, ay, az)
  ax /= la
  ay /= la
  az /= la
  const bx = ny * az - nz * ay
  const by = nz * ax - nx * az
  const bz = nx * ay - ny * ax
  return [ax, ay, az, bx, by, bz]
}

/**
 * Плоская крышка по кольцу из n точек (x, y, z подряд, без повтора первой). При center — веер из
 * точки (cx, cy, cz) (для многоугольников с точками на сторонах и невыпуклых звёзд, видимых из этой
 * точки), иначе веер из первой точки (только выпуклые кольца без точек на одной прямой).
 * Обход выбирается по нормали (nx, ny, nz).
 */
function emitCap(
  b: MeshBuilder,
  ring: Float64Array,
  n: number,
  nx: number,
  ny: number,
  nz: number,
  center: readonly [number, number, number] | null,
): void {
  const [ax, ay, az, bx, by, bz] = planeAxes(nx, ny, nz)
  const ox = center ? center[0] : ring[0]!
  const oy = center ? center[1] : ring[1]!
  const oz = center ? center[2] : ring[2]!
  // Ориентация: знак площади относительно нормали.
  let s = 0
  for (let j = 0; j < n; j++) {
    const k = j * 3
    const l = ((j + 1) % n) * 3
    const px = ring[k]! - ox
    const py = ring[k + 1]! - oy
    const pz = ring[k + 2]! - oz
    const qx = ring[l]! - ox
    const qy = ring[l + 1]! - oy
    const qz = ring[l + 2]! - oz
    s += (py * qz - pz * qy) * nx + (pz * qx - px * qz) * ny + (px * qy - py * qx) * nz
  }
  const flip = s < 0
  const base = b.vertexCount
  for (let j = 0; j < n; j++) {
    const x = ring[j * 3]!
    const y = ring[j * 3 + 1]!
    const z = ring[j * 3 + 2]!
    b.vertex(x, y, z, nx, ny, nz, x * ax + y * ay + z * az, x * bx + y * by + z * bz)
  }
  if (center) {
    const c = b.vertex(ox, oy, oz, nx, ny, nz, ox * ax + oy * ay + oz * az, ox * bx + oy * by + oz * bz)
    for (let j = 0; j < n; j++) {
      const p = base + j
      const q = base + ((j + 1) % n)
      if (flip) b.tri(c, q, p)
      else b.tri(c, p, q)
    }
  } else {
    for (let j = 1; j + 1 < n; j++) {
      if (flip) b.tri(base, base + j + 1, base + j)
      else b.tri(base, base + j, base + j + 1)
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Тела вращения вокруг оси Y
// ---------------------------------------------------------------------------------------------

/** Переводит тело вращения lathe (ось X, азимут от +Y к +Z) в систему фурнитуры: ось Y, азимут от +X к −Z. */
const LATHE_TO_Y = new Matrix4().set(0, 1, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1)

/**
 * Тело вращения вокруг оси Y. Образующая — контур в координатах (x — высота над опорой, y — радиус),
 * по правилам profile.ts: от оси у основания вверх по наружной поверхности к оси у вершины.
 */
export function revolveY(b: MeshBuilder, profile: Profile, segments: number): void {
  b.withTransform(LATHE_TO_Y, () => lathe(b, profile, { segments }))
}

type ProfileRow = readonly [height: number, radius: number, nHeight: number, nRadius: number]

/** Гладкая полоса образующей из точек (высота, радиус) с явными нормалями. */
function strip(rows: readonly ProfileRow[]): ProfilePoint[] {
  const out: ProfilePoint[] = []
  let s = 0
  for (let i = 0; i < rows.length; i++) {
    const [x, y, nx, ny] = rows[i]!
    if (i > 0) {
      const p = rows[i - 1]!
      s += Math.hypot(x - p[0], y - p[1])
    }
    const len = Math.hypot(nx, ny) || 1
    out.push({ x, y, nx: nx / len, ny: ny / len, s })
  }
  return out
}

function profileOf(strips: ProfilePoint[][]): Profile {
  let length = 0
  for (const st of strips) length += st[st.length - 1]!.s - st[0]!.s
  return { strips, closed: false, length }
}

function lerpPoint(a: ProfilePoint, c: ProfilePoint, t: number): ProfilePoint {
  const nx = a.nx + (c.nx - a.nx) * t
  const ny = a.ny + (c.ny - a.ny) * t
  const len = Math.hypot(nx, ny) || 1
  return { x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t, nx: nx / len, ny: ny / len, s: a.s + (c.s - a.s) * t }
}

/** Оставить части полос, где f(p) ≥ 0, с точками пересечения на границе. */
function clipStrips(strips: readonly ProfilePoint[][], f: (p: ProfilePoint) => number): ProfilePoint[][] {
  const out: ProfilePoint[][] = []
  for (const st of strips) {
    let cur: ProfilePoint[] = []
    const flush = () => {
      if (cur.length >= 2) out.push(cur)
      cur = []
    }
    for (let i = 0; i < st.length; i++) {
      const p = st[i]!
      const fp = f(p)
      if (i > 0) {
        const q = st[i - 1]!
        const fq = f(q)
        if ((fq < 0 && fp > 0) || (fq > 0 && fp < 0)) {
          const x = lerpPoint(q, p, fq / (fq - fp))
          const last = cur[cur.length - 1]
          if (!last || last.x !== x.x || last.y !== x.y) cur.push(x)
        }
      }
      if (fp >= 0) {
        const last = cur[cur.length - 1]
        if (!last || last.x !== p.x || last.y !== p.y) cur.push(p)
      } else flush()
    }
    flush()
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Призма с коническими фасками
// ---------------------------------------------------------------------------------------------

/** Коническая фаска торца призмы. */
export interface PrismChamfer {
  /** Радиус окружности, по которой фаска сходит на торец, м; меньше вписанного радиуса многоугольника. */
  radius: number
  /** Наклон фаски: на сколько опускается кромка на единицу радиуса (тангенс угла фаски к торцу). */
  slope: number
}

export interface ChamferedPrismOptions {
  /** Вершины многоугольника в плане: [x0, z0, x1, z1, …]; многоугольник звёздный относительно оси Y. */
  polygon: ArrayLike<number>
  /** Нижний и верхний торцы, м. */
  y0: number
  y1: number
  /** Фаска верхнего торца (конус, срезающий углы, как у шестигранной головки). */
  top?: PrismChamfer | null
  /** Фаска нижнего торца. */
  bottom?: PrismChamfer | null
  /** Число отрезков на каждую сторону многоугольника (≥ 1): по ним видна дуга пересечения фаски с гранью. */
  perEdge?: number
  /** Сгладить нормали боковых граней (рифление, накатка), иначе грани плоские с жёсткими рёбрами. */
  smooth?: boolean
}

/**
 * Призма по многоугольнику (ось Y), торцы которой срезаны коническими фасками: шестигранник
 * головки болта и гайки, накатанная или рифлёная головка. Фаска верхнего торца — конус через
 * окружность top.radius на высоте y1; на каждой грани он высекает дугу, которая и делает гайку гайкой.
 */
export function chamferedPrism(b: MeshBuilder, o: ChamferedPrismOptions): void {
  const src = o.polygon
  const V = Math.floor(src.length / 2)
  if (V < 3) throw new Error('Многоугольник призмы: нужно не меньше трёх вершин')
  if (!(o.y1 > o.y0)) throw new Error('Призма: верхний торец должен быть выше нижнего')
  // Обход против часовой стрелки при взгляде с +Y (площадь в осях (x, −z) положительна).
  let area = 0
  for (let i = 0; i < V; i++) {
    const j = (i + 1) % V
    area += src[2 * j]! * src[2 * i + 1]! - src[2 * i]! * src[2 * j + 1]!
  }
  const poly = new Float64Array(V * 2)
  for (let i = 0; i < V; i++) {
    const from = area > 0 ? i : V - 1 - i
    poly[2 * i] = src[2 * from]!
    poly[2 * i + 1] = src[2 * from + 1]!
  }
  const m = Math.max(1, Math.floor(o.perEdge ?? 1))
  const M = V * m
  const top = o.top ?? null
  const bottom = o.bottom ?? null
  const px = new Float64Array(M)
  const pz = new Float64Array(M)
  const ux = new Float64Array(M)
  const uz = new Float64Array(M)
  const yb = new Float64Array(M)
  const yt = new Float64Array(M)
  const enx = new Float64Array(V)
  const enz = new Float64Array(V)
  for (let e = 0; e < V; e++) {
    const ax = poly[2 * e]!
    const az = poly[2 * e + 1]!
    const n = (e + 1) % V
    const dx = poly[2 * n]! - ax
    const dz = poly[2 * n + 1]! - az
    const len = Math.hypot(dx, dz)
    if (len < 1e-12) throw new Error('Многоугольник призмы: совпадающие соседние вершины')
    enx[e] = -dz / len
    enz[e] = dx / len
    for (let k = 0; k < m; k++) {
      const j = e * m + k
      const x = ax + (dx * k) / m
      const z = az + (dz * k) / m
      const r = Math.hypot(x, z)
      if (r < 1e-12) throw new Error('Многоугольник призмы проходит через ось')
      px[j] = x
      pz[j] = z
      ux[j] = x / r
      uz[j] = z / r
      if (top && !(r > top.radius)) throw new Error('Фаска призмы: окружность фаски должна лежать внутри многоугольника')
      if (bottom && !(r > bottom.radius)) throw new Error('Фаска призмы: окружность фаски должна лежать внутри многоугольника')
      yt[j] = top ? o.y1 - (r - top.radius) * top.slope : o.y1
      yb[j] = bottom ? o.y0 + (r - bottom.radius) * bottom.slope : o.y0
      if (!(yt[j]! - yb[j]! > 1e-9)) throw new Error('Фаски срезают боковую грань призмы целиком: уменьшите фаски или увеличьте высоту')
    }
  }

  // Нижний торец.
  const ring = new Float64Array(M * 3)
  for (let j = 0; j < M; j++) {
    ring[j * 3] = bottom ? bottom.radius * ux[j]! : px[j]!
    ring[j * 3 + 1] = o.y0
    ring[j * 3 + 2] = bottom ? bottom.radius * uz[j]! : pz[j]!
  }
  emitCap(b, ring, M, 0, -1, 0, bottom ? null : [0, o.y0, 0])

  // Нижняя фаска.
  if (bottom) {
    const g = new Grid(2, M + 1)
    const sl = bottom.slope
    for (let c = 0; c <= M; c++) {
      const j = c % M
      g.set(0, c, bottom.radius * ux[j]!, o.y0, bottom.radius * uz[j]!, sl * ux[j]!, -1, sl * uz[j]!)
      g.set(1, c, px[j]!, yb[j]!, pz[j]!, sl * ux[j]!, -1, sl * uz[j]!)
    }
    g.emit(b)
  }

  // Боковые грани.
  if (o.smooth) {
    const g = new Grid(2, M + 1)
    for (let c = 0; c <= M; c++) {
      const j = c % M
      const e = Math.floor(j / m)
      let nx = enx[e]!
      let nz = enz[e]!
      if (j % m === 0) {
        const p = (e + V - 1) % V
        nx += enx[p]!
        nz += enz[p]!
      }
      g.set(0, c, px[j]!, yb[j]!, pz[j]!, nx, 0, nz)
      g.set(1, c, px[j]!, yt[j]!, pz[j]!, nx, 0, nz)
    }
    g.emit(b)
  } else {
    for (let e = 0; e < V; e++) {
      const g = new Grid(2, m + 1)
      for (let k = 0; k <= m; k++) {
        const j = (e * m + k) % M
        g.set(0, k, px[j]!, yb[j]!, pz[j]!, enx[e]!, 0, enz[e]!)
        g.set(1, k, px[j]!, yt[j]!, pz[j]!, enx[e]!, 0, enz[e]!)
      }
      g.emit(b)
    }
  }

  // Верхняя фаска.
  if (top) {
    const g = new Grid(2, M + 1)
    const sl = top.slope
    for (let c = 0; c <= M; c++) {
      const j = c % M
      g.set(0, c, px[j]!, yt[j]!, pz[j]!, sl * ux[j]!, 1, sl * uz[j]!)
      g.set(1, c, top.radius * ux[j]!, o.y1, top.radius * uz[j]!, sl * ux[j]!, 1, sl * uz[j]!)
    }
    g.emit(b)
  }

  // Верхний торец.
  for (let j = 0; j < M; j++) {
    ring[j * 3] = top ? top.radius * ux[j]! : px[j]!
    ring[j * 3 + 1] = o.y1
    ring[j * 3 + 2] = top ? top.radius * uz[j]! : pz[j]!
  }
  emitCap(b, ring, M, 0, 1, 0, top ? null : [0, o.y1, 0])
}

/** Правильный многоугольник в плане: n вершин на радиусе r, первая — на азимуте phase (рад, от +X к −Z). */
export function ngonPolygon(n: number, r: number, phase = 0): Float64Array {
  const out = new Float64Array(n * 2)
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * TAU
    out[2 * i] = r * Math.cos(a)
    out[2 * i + 1] = -r * Math.sin(a)
  }
  return out
}

/** Шестигранник «под ключ» s: грани поперёк оси X (размер по X равен s), рёбра на оси Z (размер e = 2s/√3). */
export function hexagonPolygon(acrossFlats: number): Float64Array {
  return ngonPolygon(6, acrossFlats / SQRT3, Math.PI / 6)
}

/** Прямая накатка: n зубцов с вершинами на радиусе outer (первый — на оси +X) и впадинами на радиусе inner. */
export function knurlPolygon(n: number, outer: number, inner: number): Float64Array {
  const out = new Float64Array(n * 4)
  for (let i = 0; i < 2 * n; i++) {
    const a = (i / (2 * n)) * TAU
    const r = i % 2 === 0 ? outer : inner
    out[2 * i] = r * Math.cos(a)
    out[2 * i + 1] = -r * Math.sin(a)
  }
  return out
}

/**
 * Рифление: n желобков глубиной depth на цилиндре радиуса radius, между желобками — гладкие пояски
 * долей land от шага. На каждый желобок samples точек. Первый поясок — на оси +X.
 */
export function flutedPolygon(n: number, radius: number, depth: number, samples: number, land = 0.35): Float64Array {
  const q = Math.max(2, Math.floor(samples))
  const out = new Float64Array(n * (q + 1) * 2)
  let k = 0
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= q; j++) {
      // Точка j = 0 — середина пояска, затем желобок как полуволна синуса.
      const f = j / (q + 1)
      const a = ((i + f) / n) * TAU
      const g = f <= land / 2 || f >= 1 - land / 2 ? 0 : Math.sin((Math.PI * (f - land / 2)) / (1 - land))
      const r = radius - depth * g
      out[k++] = r * Math.cos(a)
      out[k++] = -r * Math.sin(a)
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Головка со шлицем
// ---------------------------------------------------------------------------------------------

/** Шлиц под отвёртку: прорезь вдоль оси X через всю головку. */
export interface SlotSpec {
  /** Ширина шлица, м. */
  width: number
  /** Глубина от вершины головки, м. */
  depth: number
}

/**
 * Головка — тело вращения по образующей profile (x — высота над опорой, y — радиус; от нижней
 * кромки (0, R) вверх и к оси; радиус вдоль образующей не растёт, высота не убывает) — со шлицем
 * вдоль оси X. Строится из трёх замкнутых оболочек: основание ниже дна шлица и два «пера» по
 * сторонам шлица, опущенные в основание на долю глубины. Стенки и дно шлица — настоящие грани.
 */
export function slottedHead(b: MeshBuilder, profile: Profile, slot: SlotSpec | null, segments: number): void {
  const strips = profile.strips
  const first = strips[0]?.[0]
  const lastStrip = strips[strips.length - 1]
  const apex = lastStrip?.[lastStrip.length - 1]
  if (!first || !apex) throw new Error('Образующая головки пуста')
  if (Math.abs(first.x) > 1e-12) throw new Error('Образующая головки должна начинаться на опорной поверхности (высота 0)')
  if (Math.abs(apex.y) > 1e-12) throw new Error('Образующая головки должна заканчиваться на оси')
  const R = first.y
  const k = apex.x
  const bottomStrip = strip([
    [0, 0, -1, 0],
    [0, R, -1, 0],
  ])
  if (!slot) {
    revolveY(b, profileOf([bottomStrip, ...strips]), segments)
    return
  }
  positive(slot.width, 'Ширина шлица')
  positive(slot.depth, 'Глубина шлица')
  lessThan(slot.depth, k, 'Глубина шлица')
  const half = slot.width / 2
  const yf = k - slot.depth
  // Основание: образующая до дна шлица, сверху — плоское дно.
  const below = clipStrips(strips, (p) => yf - p.x)
  const lastBelow = below[below.length - 1]
  const rf = lastBelow?.[lastBelow.length - 1]?.y ?? 0
  if (!(rf > half * 1.02)) throw new Error('Шлиц шире головки на уровне своего дна')
  const capStrip = strip([
    [yf, rf, 1, 0],
    [yf, 0, 1, 0],
  ])
  revolveY(b, profileOf([bottomStrip, ...below, capStrip]), segments)
  // Перья: часть образующей выше (дно − ε) и дальше от оси, чем полуширина шлица.
  const eps = Math.max(5e-6, 0.03 * slot.depth)
  const land = clipStrips(
    clipStrips(strips, (p) => p.x - (yf - eps)),
    (p) => p.y - half,
  )
  if (land.length === 0) throw new Error('Шлиц срезает головку целиком')
  // Последняя точка — ровно на стенке шлица.
  const lastLand = land[land.length - 1]!
  const tip = lastLand[lastLand.length - 1]!
  lastLand[lastLand.length - 1] = { ...tip, y: half }
  // Плоский верх (цилиндрическая головка): ряд образующей на стенке шлица сошёлся бы в точку на
  // прямой верхней кромке стенки — Т-образный стык. Такой ряд убирается, перо закрывается сверху
  // плоской крышкой по дуге и хорде.
  let flatTop = false
  if (lastLand.length >= 2) {
    const prev = lastLand[lastLand.length - 2]!
    if (prev.y > half && Math.abs(prev.x - tip.x) <= 1e-9 * Math.max(R, k)) {
      lastLand.pop()
      if (lastLand.length < 2) land.pop()
      flatTop = true
    }
  }
  if (land.length === 0) throw new Error('Шлиц срезает головку целиком')
  slotLand(b, land, half, segments, 1, flatTop)
  slotLand(b, land, half, segments, -1, flatTop)
}

/**
 * Перо головки по одну сторону шлица: side = 1 — у z ≤ −half, side = −1 — повёрнутое на 180° вокруг Y.
 * flatTop — последний ряд образующей лежит на плоском торце и закрывается крышкой.
 */
function slotLand(b: MeshBuilder, strips: readonly ProfilePoint[][], half: number, segments: number, side: 1 | -1, flatTop: boolean): void {
  const r0 = strips[0]![0]!.y
  const psi0 = Math.asin(Math.min(1, half / r0))
  const C = Math.max(2, Math.round((segments * (Math.PI - 2 * psi0)) / TAU))
  const chain: number[] = []
  let bottomRing: Float64Array | null = null
  const topRing = new Float64Array((C + 1) * 3)
  for (const st of strips) {
    const g = new Grid(st.length, C + 1)
    for (let i = 0; i < st.length; i++) {
      const p = st[i]!
      const psiA = Math.asin(Math.min(1, half / p.y))
      const span = Math.PI - 2 * psiA
      for (let j = 0; j <= C; j++) {
        const psi = psiA + (span * j) / C
        const c = Math.cos(psi)
        const s = Math.sin(psi)
        g.set(i, j, side * p.y * c, p.x, -side * p.y * s, side * p.ny * c, p.nx, -side * p.ny * s)
      }
      // Цепочка стенки шлица: крайние столбцы каждой (неповторяющейся) строки.
      const n = chain.length
      const lx = g.x(i, 0)
      const ly = g.y(i, 0)
      const lz = g.z(i, 0)
      if (n === 0 || chain[n - 6] !== lx || chain[n - 5] !== ly || chain[n - 4] !== lz) {
        chain.push(lx, ly, lz, g.x(i, C), g.y(i, C), g.z(i, C))
      }
    }
    if (!bottomRing) {
      bottomRing = new Float64Array((C + 1) * 3)
      for (let j = 0; j <= C; j++) {
        bottomRing[j * 3] = g.x(0, j)
        bottomRing[j * 3 + 1] = g.y(0, j)
        bottomRing[j * 3 + 2] = g.z(0, j)
      }
    }
    const last = st.length - 1
    for (let j = 0; j <= C; j++) {
      topRing[j * 3] = g.x(last, j)
      topRing[j * 3 + 1] = g.y(last, j)
      topRing[j * 3 + 2] = g.z(last, j)
    }
    g.emit(b)
  }
  // Плоский торец пера: сегмент круга между дугой последнего ряда и кромкой шлица.
  if (flatTop) emitCap(b, topRing, C + 1, 0, 1, 0, null)
  // Стенка шлица: плоскость z = −side·half, нормаль к середине шлица.
  const S = chain.length / 6
  const wall = new Grid(S, 2)
  for (let i = 0; i < S; i++) {
    wall.set(i, 0, chain[i * 6 + 3]!, chain[i * 6 + 4]!, chain[i * 6 + 5]!, 0, 0, side)
    wall.set(i, 1, chain[i * 6]!, chain[i * 6 + 1]!, chain[i * 6 + 2]!, 0, 0, side)
  }
  wall.emit(b)
  // Низ пера (внутри основания).
  emitCap(b, bottomRing!, C + 1, 0, -1, 0, null)
}

// ---------------------------------------------------------------------------------------------
// Пластина по контуру со скосом кромок
// ---------------------------------------------------------------------------------------------

/**
 * Замкнутый контур в плоскости (x, y) со скруглениями углов (вершины в любом порядке обхода, без
 * дуг-выпуклостей), приведённый к обходу по часовой стрелке — как сечение сплошного тела в profile.ts.
 */
export function closedContour(vertices: readonly OutlineVertex[], lod: Lod): Profile {
  let area = 0
  for (let i = 0; i < vertices.length; i++) {
    const p = vertices[i]!
    const q = vertices[(i + 1) % vertices.length]!
    if (p.bulge) throw new Error('closedContour: дуги-выпуклости не поддерживаются, используйте скругления')
    area += p.x * q.y - q.x * p.y
  }
  return outline(area > 0 ? [...vertices].reverse() : vertices, { closed: true, lod })
}

/** Прямоугольник ширины w (по x) и высоты h (по y) со скруглением углов r, центр в начале. */
export function roundedRectContour(w: number, h: number, r: number, lod: Lod): Profile {
  const f = r > 0 ? Math.min(r, w / 2 - 1e-9, h / 2 - 1e-9) : undefined
  return closedContour(
    [
      { x: -w / 2, y: -h / 2, fillet: f },
      { x: w / 2, y: -h / 2, fillet: f },
      { x: w / 2, y: h / 2, fillet: f },
      { x: -w / 2, y: h / 2, fillet: f },
    ],
    lod,
  )
}

/**
 * Пластина по замкнутому контуру (Profile с closed = true: обход по часовой стрелке, нормали наружу)
 * в плоскости XY, толщина вдоль +Z от 0 до depth. Кромки обеих граней срезаны скосом bevel с нормалями,
 * повёрнутыми от боковой грани к лицевой, — на свету он выглядит как скругление. В острых углах
 * контура скосы сходятся «на ус».
 */
export function slab(b: MeshBuilder, contour: Profile, depth: number, bevel = 0): void {
  positive(depth, 'Толщина пластины')
  if (!contour.closed) throw new Error('Пластина строится только по замкнутому контуру')
  const strips = contour.strips
  const S = strips.length
  const bev = Math.max(0, Math.min(bevel, depth * 0.45))
  // Точки грани, смещённые внутрь на bev (в острых углах — по биссектрисе на bev / cos(θ/2)).
  const insets = strips.map((st, k) => {
    const out = new Float64Array(st.length * 2)
    for (let i = 0; i < st.length; i++) {
      const p = st[i]!
      let nx = p.nx
      let ny = p.ny
      let q: ProfilePoint | undefined
      if (S > 1 && i === 0) {
        const prev = strips[(k - 1 + S) % S]!
        q = prev[prev.length - 1]
      } else if (S > 1 && i === st.length - 1) {
        q = strips[(k + 1) % S]![0]
      }
      if (q) {
        const d = 1 + (p.nx * q.nx + p.ny * q.ny)
        if (d < 0.2) throw new Error('Пластина: слишком острый угол контура для скоса кромки')
        nx = (p.nx + q.nx) / d
        ny = (p.ny + q.ny) / d
      }
      out[i * 2] = p.x - bev * nx
      out[i * 2 + 1] = p.y - bev * ny
    }
    return out
  })
  const z1 = depth - bev
  const z0 = bev
  for (let k = 0; k < S; k++) {
    const st = strips[k]!
    const n = st.length
    const ins = insets[k]!
    const side = new Grid(2, n)
    for (let i = 0; i < n; i++) {
      const p = st[i]!
      side.set(0, i, p.x, p.y, z1, p.nx, p.ny, 0)
      side.set(1, i, p.x, p.y, z0, p.nx, p.ny, 0)
    }
    side.emit(b)
    if (bev > 0) {
      const front = new Grid(2, n)
      const back = new Grid(2, n)
      for (let i = 0; i < n; i++) {
        const p = st[i]!
        front.set(0, i, ins[i * 2]!, ins[i * 2 + 1]!, depth, 0, 0, 1)
        front.set(1, i, p.x, p.y, z1, p.nx, p.ny, 0)
        back.set(0, i, p.x, p.y, z0, p.nx, p.ny, 0)
        back.set(1, i, ins[i * 2]!, ins[i * 2 + 1]!, 0, 0, 0, -1)
      }
      front.emit(b)
      back.emit(b)
    }
  }
  // Грани: многоугольник смещённых точек без повторов на стыках полос.
  const poly: Vector2[] = []
  for (let k = 0; k < S; k++) {
    const ins = insets[k]!
    const n = ins.length / 2
    for (let i = k === 0 ? 0 : 1; i < n; i++) poly.push(new Vector2(ins[i * 2]!, ins[i * 2 + 1]!))
  }
  const firstP = poly[0]!
  const lastP = poly[poly.length - 1]!
  if (poly.length > 1 && Math.abs(firstP.x - lastP.x) < 1e-12 && Math.abs(firstP.y - lastP.y) < 1e-12) poly.pop()
  const tris = ShapeUtils.triangulateShape(poly, [])
  const face = (z: number, up: boolean) => {
    const base = b.vertexCount
    for (const p of poly) b.vertex(p.x, p.y, z, 0, 0, up ? 1 : -1, p.x, p.y)
    for (const t of tris) {
      const a = poly[t[0]!]!
      const c = poly[t[1]!]!
      const d = poly[t[2]!]!
      const area = (c.x - a.x) * (d.y - a.y) - (c.y - a.y) * (d.x - a.x)
      if (area > 0 === up) b.tri(base + t[0]!, base + t[1]!, base + t[2]!)
      else b.tri(base + t[0]!, base + t[2]!, base + t[1]!)
    }
  }
  face(depth, true)
  face(0, false)
}

/** Пластина по контуру в плоскости XZ (толщина по +Y от 0 до depth): контур (x, y) ложится в (x, −z), как в plate.ts. */
function flatSlab(b: MeshBuilder, contour: Profile, depth: number, bevel: number): void {
  // Поворот на −90° вокруг X: (x, y, z) → (x, z, −y).
  b.withTransform(new Matrix4().makeRotationX(-HALF_PI), () => slab(b, contour, depth, bevel))
}

// ---------------------------------------------------------------------------------------------
// Пруток по ломаной
// ---------------------------------------------------------------------------------------------

/** Круглый пруток по ломаной с гибами радиуса bend и плоскими торцами. */
function rod(b: MeshBuilder, points: readonly Vector3[], radius: number, lod: Lod, bend: number, up?: Vector3): void {
  const path = bend > 0 && points.length > 2 ? filletPath(points, bend, lod) : points.map((p) => p.clone())
  sweep(b, path, circleProfile(radius, lod, roundSegments(radius, lod)), { capStart: true, capEnd: true, up })
}

/** Цилиндр вокруг оси Y от y0 до y1 радиуса r, со скруглением верхней кромки f (0 — острая). */
function cylinderY(b: MeshBuilder, r: number, y0: number, y1: number, lod: Lod, topFillet = 0, bottomFillet = 0): void {
  const ft = topFillet > 0 ? Math.min(topFillet, r * 0.9, (y1 - y0) * 0.45) : undefined
  const fb = bottomFillet > 0 ? Math.min(bottomFillet, r * 0.9, (y1 - y0) * 0.45) : undefined
  revolveY(
    b,
    outline(
      [
        { x: y0, y: 0 },
        { x: y0, y: r, fillet: fb },
        { x: y1, y: r, fillet: ft },
        { x: y1, y: 0 },
      ],
      { lod },
    ),
    roundSegments(r, lod),
  )
}

/** Вершины кольцевых канавок «намёка на резьбу» на цилиндре радиуса r между высотами h0 и h1. */
function grooves(h0: number, h1: number, r: number, pitch: number, count: number): OutlineVertex[] {
  const out: OutlineVertex[] = []
  if (count <= 0 || !(h1 > h0)) return out
  const step = (h1 - h0) / count
  const w = Math.min(0.6 * pitch, 0.8 * step)
  const depth = Math.min(0.32 * pitch, 0.3 * r)
  for (let i = 0; i < count; i++) {
    const c = h0 + step * (i + 0.5)
    out.push({ x: c - w / 2, y: r }, { x: c, y: r - depth }, { x: c + w / 2, y: r })
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Таблица метрического крепежа
// ---------------------------------------------------------------------------------------------

/** Типоразмеры метрического крепежа. */
export const METRIC_SIZES = ['M3', 'M4', 'M5', 'M6', 'M8', 'M10', 'M12'] as const
export type MetricSize = (typeof METRIC_SIZES)[number]

/**
 * Размеры метрического крепежа, м. Головки болтов и гайки — по ГОСТ 7798-70 и 5915-70 (советский
 * ряд размеров под ключ: М10 — 17, М12 — 19), бурт под головкой — по ISO 4014; винты с
 * шестигранным углублением — ГОСТ 11738-84; цилиндрическая головка — ГОСТ 1491-80; низкая
 * скруглённая («пан») — ISO 1580; шайбы — ГОСТ 11371-78 и 6402-70 (нормальная пружинная);
 * барашки — по пропорциям ГОСТ 3032-76; невыпадающий винт и поворотный замок — типовые пропорции.
 */
export interface MetricFastener {
  /** Номинальный диаметр резьбы. */
  d: number
  /** Шаг резьбы (крупный). */
  pitch: number
  /** Шестигранник: размер под ключ s, высота головки болта k, высота гайки m, опорный бурт dw × c. */
  hex: { s: number; k: number; m: number; dw: number; c: number }
  /** Цилиндрическая головка с шестигранным углублением: диаметр dk, высота k, размер ключа s, глубина t. */
  cap: { dk: number; k: number; s: number; t: number }
  /** Низкая скруглённая головка со шлицем: диаметр dk, высота k, шлиц n × t. */
  pan: { dk: number; k: number; n: number; t: number }
  /** Цилиндрическая головка со шлицем. */
  cheese: { dk: number; k: number; n: number; t: number }
  /** Потайная головка: диаметр dk, выступ над поверхностью h, шлиц n × t. */
  csk: { dk: number; h: number; n: number; t: number }
  /** Плоская шайба: внутренний диаметр d1, наружный d2, толщина h. */
  washer: { d1: number; d2: number; h: number }
  /** Пружинная шайба: внутренний диаметр d1, ширина сечения b, толщина s. */
  spring: { d1: number; b: number; s: number }
  /** Барашек: размах крыльев e, высота h, диаметр ступицы d1, высота ступицы m, толщина крыла g. */
  wing: { e: number; h: number; d1: number; m: number; g: number }
  /** Невыпадающий винт: накатанная головка dk × k, обойма ds × hs, шлиц n. */
  captive: { dk: number; k: number; ds: number; hs: number; n: number }
  /** Замок «на четверть оборота»: головка dk × k, шлиц n × t, люверс dg × hg. */
  quarter: { dk: number; k: number; n: number; t: number; dg: number; hg: number }
}

/** Строка таблицы в миллиметрах: [d, P, s, k, m, dw, c, cap dk, k, s, t, pan dk, k, n, t, cheese dk, k, n, t, csk dk, washer d1, d2, h, spring d1, b]. */
const METRIC_MM: Record<MetricSize, readonly number[]> = {
  M3: [3, 0.5, 5.5, 2.0, 2.4, 4.6, 0.3, 5.5, 3, 2.5, 1.3, 5.6, 1.8, 0.8, 0.7, 5.5, 2.0, 0.8, 0.85, 5.5, 3.2, 7, 0.5, 3.1, 0.8],
  M4: [4, 0.7, 7, 2.8, 3.2, 5.9, 0.4, 7, 4, 3, 2.0, 8.0, 2.4, 1.2, 1.0, 7.0, 2.6, 1.2, 1.1, 8.4, 4.3, 9, 0.8, 4.1, 1.0],
  M5: [5, 0.8, 8, 3.5, 4.0, 6.9, 0.4, 8.5, 5, 4, 2.5, 9.5, 3.0, 1.2, 1.2, 8.5, 3.3, 1.2, 1.3, 9.3, 5.3, 10, 1.0, 5.1, 1.2],
  M6: [6, 1.0, 10, 4.0, 5.0, 8.9, 0.5, 10, 6, 5, 3.0, 12, 3.6, 1.6, 1.4, 10, 3.9, 1.6, 1.6, 11.3, 6.4, 12, 1.6, 6.1, 1.4],
  M8: [8, 1.25, 13, 5.5, 6.5, 11.6, 0.6, 13, 8, 6, 4.0, 16, 4.8, 2.0, 1.9, 13, 5.0, 2.0, 2.0, 15.8, 8.4, 16, 1.6, 8.2, 2.0],
  M10: [10, 1.5, 17, 7.0, 8.0, 15.2, 0.6, 16, 10, 8, 5.0, 20, 6.0, 2.5, 2.4, 16, 6.0, 2.5, 2.4, 18.3, 10.5, 20, 2.0, 10.2, 2.5],
  M12: [12, 1.75, 19, 8.0, 10.0, 17.0, 0.6, 18, 12, 10, 6.0, 24, 7.2, 3.0, 2.8, 18, 7.0, 3.0, 2.8, 22, 13, 24, 2.5, 12.2, 3.0],
}

/** Округлить до 0,1 мм (значение в мм). */
function r01(v: number): number {
  return Math.round(v * 10) / 10
}

function metricRow(size: MetricSize): MetricFastener {
  const v = METRIC_MM[size].map((x) => x)
  const at = (i: number) => v[i]!
  const d = at(0)
  const cskDk = at(19)
  const cskH = r01(0.15 + 0.025 * cskDk * 1)
  const wingE = r01(4.5 * d + 6)
  const capDk = r01(2.2 * d + 2)
  const qDk = r01(2.4 * d + 2.5)
  const qK = r01(0.5 * d + 1.2)
  return {
    d: mm(d),
    pitch: mm(at(1)),
    hex: { s: mm(at(2)), k: mm(at(3)), m: mm(at(4)), dw: mm(at(5)), c: mm(at(6)) },
    cap: { dk: mm(at(7)), k: mm(at(8)), s: mm(at(9)), t: mm(at(10)) },
    pan: { dk: mm(at(11)), k: mm(at(12)), n: mm(at(13)), t: mm(at(14)) },
    cheese: { dk: mm(at(15)), k: mm(at(16)), n: mm(at(17)), t: mm(at(18)) },
    csk: { dk: mm(cskDk), h: mm(cskH), n: mm(at(13)), t: mm(r01(cskH * 0.7 * 10) / 10) },
    washer: { d1: mm(at(20)), d2: mm(at(21)), h: mm(at(22)) },
    spring: { d1: mm(at(23)), b: mm(at(24)), s: mm(at(24)) },
    wing: { e: mm(wingE), h: mm(r01(wingE * 0.5)), d1: mm(r01(2 * d + 2)), m: mm(r01(1.1 * d + 1)), g: mm(r01(0.25 * d + 0.8)) },
    captive: { dk: mm(capDk), k: mm(r01(0.9 * d + 1.5)), ds: mm(r01(1.7 * d + 1)), hs: mm(r01(0.2 * d + 0.6)), n: mm(at(13)) },
    quarter: { dk: mm(qDk), k: mm(qK), n: mm(r01(0.18 * qDk)), t: mm(r01(0.55 * qK)), dg: mm(r01(qDk * 1.3)), hg: mm(r01(0.3 + 0.03 * d)) },
  }
}

/** Таблица метрического крепежа по типоразмерам, м. */
export const METRIC: Readonly<Record<MetricSize, MetricFastener>> = Object.freeze(
  Object.fromEntries(METRIC_SIZES.map((s) => [s, metricRow(s)])) as Record<MetricSize, MetricFastener>,
)

// ---------------------------------------------------------------------------------------------
// Болты, гайки, винты
// ---------------------------------------------------------------------------------------------

export interface HexBoltHeadOptions {
  /** Размер под ключ (между параллельными гранями), м. Грани поперёк оси X. */
  acrossFlats: number
  /** Высота головки над опорной поверхностью вместе с буртом, м. */
  height: number
  /** Диаметр опорного бурта под головкой, м; 0 — без бурта. По умолчанию 0,9 размера под ключ. */
  washerFaceDiameter?: number
  /** Высота опорного бурта, м. По умолчанию 0,1 высоты головки. */
  washerFaceHeight?: number
  /** Угол фаски головки к торцу, рад. По умолчанию 30°. */
  chamferAngle?: number
  /** Диаметр окружности, где фаска сходит на торец, в долях размера под ключ (меньше 1). По умолчанию 0,92. */
  chamferRatio?: number
  lod?: Lod
}

/**
 * Шестигранная головка болта: торец с конической фаской (дуги на гранях), опорный бурт.
 * Стоит на y = 0, высота height; размер по X — под ключ, по Z — по рёбрам (2s/√3).
 */
export function hexBoltHead(b: MeshBuilder, o: HexBoltHeadOptions): void {
  const lod = o.lod ?? 0
  positive(o.acrossFlats, 'Размер под ключ')
  positive(o.height, 'Высота головки')
  const s = o.acrossFlats
  const k = o.height
  const ratio = o.chamferRatio ?? 0.92
  if (!(ratio > 0 && ratio < 1)) throw new Error('Доля диаметра фаски головки должна быть между 0 и 1')
  const slope = Math.tan(o.chamferAngle ?? 30 * DEG)
  nonNegative(slope, 'Наклон фаски')
  const wfD = o.washerFaceDiameter ?? 0.9 * s
  const wfH = o.washerFaceHeight ?? 0.1 * k
  nonNegative(wfD, 'Диаметр опорного бурта')
  nonNegative(wfH, 'Высота опорного бурта')
  if (wfD > s) throw new Error('Опорный бурт не может быть шире размера под ключ')
  lessThan(wfH, k * 0.5, 'Высота опорного бурта')
  const poly = hexagonPolygon(s)
  if (lod >= 2) {
    chamferedPrism(b, { polygon: poly, y0: 0, y1: k })
    return
  }
  const face = lod === 0 && wfD > 0 && wfH > 0
  const y0 = face ? wfH : 0
  chamferedPrism(b, { polygon: poly, y0, y1: k, top: { radius: (s / 2) * ratio, slope }, perEdge: hexSamples(lod) })
  if (face) {
    // Бурт: верх спрятан внутри шестигранника.
    cylinderY(b, wfD / 2, 0, wfH + 0.3 * (k - wfH), lod)
  }
}

export interface StudEnd {
  /** Диаметр шпильки (резьбы), м. */
  diameter: number
  /** Выступ над гайкой, м. */
  protrusion: number
  /** Шаг резьбы, м — для канавок на крупном плане. По умолчанию 0,15 диаметра. */
  pitch?: number
}

export interface HexNutOptions {
  /** Размер под ключ, м. Грани поперёк оси X. */
  acrossFlats: number
  /** Высота гайки, м. */
  height: number
  /** Конец шпильки (болта), выступающий над гайкой; null — без шпильки. */
  stud?: StudEnd | null
  /** Угол фасок к торцам, рад. По умолчанию 30°. */
  chamferAngle?: number
  /** Диаметр окружности фаски в долях размера под ключ. По умолчанию 0,92. */
  chamferRatio?: number
  lod?: Lod
}

/** Шестигранная гайка с фасками с обеих сторон на конце шпильки (выступ с фаской и намёком на резьбу). */
export function hexNut(b: MeshBuilder, o: HexNutOptions): void {
  const lod = o.lod ?? 0
  positive(o.acrossFlats, 'Размер гайки под ключ')
  positive(o.height, 'Высота гайки')
  const s = o.acrossFlats
  const m = o.height
  const slope = Math.tan(o.chamferAngle ?? 30 * DEG)
  const ratio = o.chamferRatio ?? 0.92
  if (!(ratio > 0 && ratio < 1)) throw new Error('Доля диаметра фаски гайки должна быть между 0 и 1')
  const chamfer = { radius: (s / 2) * ratio, slope }
  const poly = hexagonPolygon(s)
  if (lod >= 2) chamferedPrism(b, { polygon: poly, y0: 0, y1: m })
  else chamferedPrism(b, { polygon: poly, y0: 0, y1: m, top: chamfer, bottom: lod === 0 ? chamfer : null, perEdge: hexSamples(lod) })
  const stud = o.stud
  if (!stud || lod >= 3) return
  positive(stud.diameter, 'Диаметр шпильки')
  positive(stud.protrusion, 'Выступ шпильки')
  if (!(stud.diameter < s * 0.9)) throw new Error('Шпилька толще гайки')
  const r = (stud.diameter / 2) * 0.98
  const h0 = m * 0.5
  const h1 = m + stud.protrusion
  if (lod === 2) {
    cylinderY(b, r, h0, h1, lod)
    return
  }
  const c = Math.min(0.15 * stud.diameter, stud.protrusion * 0.4)
  const pitch = stud.pitch ?? 0.15 * stud.diameter
  const verts: OutlineVertex[] = [
    { x: h0, y: 0 },
    { x: h0, y: r },
  ]
  if (lod === 0) {
    const count = Math.min(3, Math.floor((h1 - c - (m + 0.2 * pitch)) / pitch))
    verts.push(...grooves(m + 0.2 * pitch, m + 0.2 * pitch + count * pitch, r, pitch, count))
  }
  verts.push({ x: h1 - c, y: r }, { x: h1, y: r - c }, { x: h1, y: 0 })
  revolveY(b, outline(verts, { lod }), roundSegments(r, lod))
}

export interface SocketCapHeadOptions {
  /** Диаметр головки, м. */
  headDiameter: number
  /** Высота головки, м. */
  height: number
  /** Размер шестигранного углубления под ключ, м. */
  keySize: number
  /** Глубина углубления, м. */
  recessDepth: number
  /** Радиус скругления верхней кромки, м. По умолчанию 0,08 диаметра. */
  edgeRadius?: number
  lod?: Lod
}

/** Цилиндрическая головка винта с шестигранным углублением под ключ (ГОСТ 11738, DIN 912). */
export function socketCapHead(b: MeshBuilder, o: SocketCapHeadOptions): void {
  const lod = o.lod ?? 0
  positive(o.headDiameter, 'Диаметр головки')
  positive(o.height, 'Высота головки')
  positive(o.keySize, 'Размер ключа')
  positive(o.recessDepth, 'Глубина углубления')
  const R = o.headDiameter / 2
  const k = o.height
  const t = o.recessDepth
  lessThan(t, k * 0.9, 'Глубина углубления')
  const corner = o.keySize / SQRT3
  if (!(corner < R * 0.85)) throw new Error('Углубление под ключ не помещается в головке')
  if (lod >= 2) {
    cylinderY(b, R, 0, k, lod)
    return
  }
  const f = lod === 0 ? Math.min(o.edgeRadius ?? 0.08 * o.headDiameter, (R - corner) * 0.5, k * 0.3) : 0
  // Азимутальная разметка общая для окружности и шестигранника — кольца сшиваются без швов.
  const m = Math.max(lod === 0 ? 2 : 1, Math.ceil(roundSegments(R, lod) / 6))
  const hex = hexagonPolygon(o.keySize)
  const M = 6 * m
  const hx = new Float64Array(M)
  const hz = new Float64Array(M)
  const cx = new Float64Array(M)
  const cz = new Float64Array(M)
  for (let e = 0; e < 6; e++) {
    const ax = hex[2 * e]!
    const az = hex[2 * e + 1]!
    const bx = hex[2 * ((e + 1) % 6)]!
    const bz = hex[2 * ((e + 1) % 6) + 1]!
    for (let q = 0; q < m; q++) {
      const j = e * m + q
      hx[j] = ax + ((bx - ax) * q) / m
      hz[j] = az + ((bz - az) * q) / m
      const len = Math.hypot(hx[j]!, hz[j]!)
      cx[j] = hx[j]! / len
      cz[j] = hz[j]! / len
    }
  }
  const ring = new Float64Array(M * 3)
  for (let j = 0; j < M; j++) {
    ring[j * 3] = R * cx[j]!
    ring[j * 3 + 1] = 0
    ring[j * 3 + 2] = R * cz[j]!
  }
  emitCap(b, ring, M, 0, -1, 0, null)
  // Боковая поверхность и скругление кромки.
  const arc = f > 0 ? arcSegments(f, HALF_PI, lod, 1) : 0
  const side = new Grid(2 + arc, M + 1)
  for (let c = 0; c <= M; c++) {
    const j = c % M
    side.set(0, c, R * cx[j]!, 0, R * cz[j]!, cx[j]!, 0, cz[j]!)
    for (let a = 0; a <= arc; a++) {
      const th = arc > 0 ? (a / arc) * HALF_PI : 0
      const rr = R - f + f * Math.cos(th)
      const yy = k - f + f * Math.sin(th)
      side.set(1 + a, c, rr * cx[j]!, yy, rr * cz[j]!, Math.cos(th) * cx[j]!, Math.sin(th), Math.cos(th) * cz[j]!)
    }
  }
  side.emit(b)
  // Торец: от окружности к шестиграннику.
  const face = new Grid(2, M + 1)
  for (let c = 0; c <= M; c++) {
    const j = c % M
    face.set(0, c, (R - f) * cx[j]!, k, (R - f) * cz[j]!, 0, 1, 0)
    face.set(1, c, hx[j]!, k, hz[j]!, 0, 1, 0)
  }
  face.emit(b)
  // Стенки углубления: нормали к оси.
  for (let e = 0; e < 6; e++) {
    const g = new Grid(2, m + 1)
    const ax = hex[2 * e]!
    const az = hex[2 * e + 1]!
    const bx = hex[2 * ((e + 1) % 6)]!
    const bz = hex[2 * ((e + 1) % 6) + 1]!
    const len = Math.hypot(bx - ax, bz - az)
    const nx = (bz - az) / len
    const nz = -(bx - ax) / len
    for (let q = 0; q <= m; q++) {
      const j = (e * m + q) % M
      g.set(0, q, hx[j]!, k, hz[j]!, nx, 0, nz)
      g.set(1, q, hx[j]!, k - t, hz[j]!, nx, 0, nz)
    }
    g.emit(b)
  }
  // Дно углубления.
  for (let j = 0; j < M; j++) {
    ring[j * 3] = hx[j]!
    ring[j * 3 + 1] = k - t
    ring[j * 3 + 2] = hz[j]!
  }
  emitCap(b, ring, M, 0, 1, 0, [0, k - t, 0])
}

export interface SlottedScrewOptions {
  /** Диаметр головки, м. */
  headDiameter: number
  /** Высота головки над поверхностью, м. */
  height: number
  /** Ширина шлица, м. */
  slotWidth: number
  /** Глубина шлица от вершины головки, м. */
  slotDepth: number
  lod?: Lod
}

/** Образующая низкой скруглённой головки: короткий цилиндр и суперэллиптический купол. */
function panProfile(R: number, k: number, lod: Lod): Profile {
  const hs = 0.3 * k
  const H = k - hs
  const p = 2.6
  const q = Math.max(lod === 0 ? 3 : 2, arcSegments(Math.max(R, H), HALF_PI, lod, 2))
  const rows: ProfileRow[] = [[0, R, 0, 1]]
  for (let i = 0; i <= q; i++) {
    const th = (i / q) * HALF_PI
    const c = Math.cos(th)
    const s = Math.sin(th)
    const r = i === q ? 0 : R * Math.pow(c, 2 / p)
    const y = hs + H * Math.pow(s, 2 / p)
    // Нормаль — градиент (r/R)^p + ((y − hs)/H)^p.
    const nr = i === q ? 0 : Math.pow(r / R, p - 1) / R
    const nh = Math.pow((y - hs) / H, p - 1) / H
    rows.push([y, r, nh, nr])
  }
  return profileOf([strip(rows)])
}

/** Винт с низкой скруглённой головкой («пан», ISO 1580) и прямым шлицем вдоль оси X. */
export function panHeadSlot(b: MeshBuilder, o: SlottedScrewOptions): void {
  const lod = o.lod ?? 0
  checkSlotted(o)
  const R = o.headDiameter / 2
  if (lod >= 2) {
    cylinderY(b, R, 0, o.height, lod)
    return
  }
  slottedHead(b, panProfile(R, o.height, lod), { width: o.slotWidth, depth: o.slotDepth }, roundSegments(R, lod))
}

/** Винт с цилиндрической головкой и шлицем (ГОСТ 1491-80) — самый обычный советский винт. */
export function cheeseHeadSlot(b: MeshBuilder, o: SlottedScrewOptions & { edgeRadius?: number }): void {
  const lod = o.lod ?? 0
  checkSlotted(o)
  const R = o.headDiameter / 2
  const k = o.height
  if (lod >= 2) {
    cylinderY(b, R, 0, k, lod)
    return
  }
  const f = Math.min(o.edgeRadius ?? 0.1 * o.headDiameter, k * 0.4, R * 0.3)
  const profile = outline(
    [
      { x: 0, y: R },
      { x: k, y: R, fillet: f },
      { x: k, y: 0 },
    ],
    { lod },
  )
  slottedHead(b, profile, { width: o.slotWidth, depth: o.slotDepth }, roundSegments(R, lod))
}

/**
 * Потайной винт, видимая часть: плоский чуть выпуклый диск диаметра headDiameter, выступающий над
 * поверхностью на height, со шлицем. Конус головки скрыт в зенковке и не строится.
 */
export function countersunkSlot(b: MeshBuilder, o: SlottedScrewOptions): void {
  const lod = o.lod ?? 0
  checkSlotted(o)
  const R = o.headDiameter / 2
  const h = o.height
  if (lod >= 2) {
    cylinderY(b, R, 0, h, lod)
    return
  }
  // Выпуклость: вершина на 15 % выше кромки, кромка скруглена.
  const rim = h / 1.15
  const profile = outline(
    [
      { x: 0, y: R },
      { x: rim, y: R - 0.25 * rim, fillet: 0.6 * rim },
      { x: h, y: 0 },
    ],
    { lod },
  )
  slottedHead(b, profile, { width: o.slotWidth, depth: o.slotDepth }, roundSegments(R, lod))
}

function checkSlotted(o: SlottedScrewOptions): void {
  positive(o.headDiameter, 'Диаметр головки')
  positive(o.height, 'Высота головки')
  positive(o.slotWidth, 'Ширина шлица')
  positive(o.slotDepth, 'Глубина шлица')
  lessThan(o.slotDepth, o.height, 'Глубина шлица')
  lessThan(o.slotWidth, o.headDiameter * 0.5, 'Ширина шлица')
}

export interface WasherOptions {
  innerDiameter: number
  outerDiameter: number
  thickness: number
  /** Скругление верхних кромок, м. По умолчанию 0,25 толщины, не больше 0,3 мм. */
  bevel?: number
  lod?: Lod
}

/** Плоская шайба (ГОСТ 11371): кольцо со скруглёнными верхними кромками. */
export function washer(b: MeshBuilder, o: WasherOptions): void {
  const lod = o.lod ?? 0
  positive(o.innerDiameter, 'Внутренний диаметр шайбы')
  positive(o.thickness, 'Толщина шайбы')
  if (!(o.outerDiameter > o.innerDiameter * 1.05)) throw new Error('Наружный диаметр шайбы должен быть больше внутреннего')
  const r1 = o.innerDiameter / 2
  const r2 = o.outerDiameter / 2
  const h = o.thickness
  const f = lod <= 1 ? Math.min(o.bevel ?? Math.min(0.25 * h, mm(0.3)), h * 0.45, (r2 - r1) * 0.3) : 0
  const fl = f > 0 ? f : undefined
  revolveY(
    b,
    outline(
      [
        { x: 0, y: r1 },
        { x: 0, y: r2 },
        { x: h, y: r2, fillet: fl },
        { x: h, y: r1, fillet: lod === 0 ? fl : undefined },
      ],
      { closed: true, lod },
    ),
    roundSegments(r2, lod),
  )
}

export interface SpringWasherOptions {
  /** Внутренний диаметр, м. */
  innerDiameter: number
  /** Ширина сечения (радиальная), м. */
  width: number
  /** Толщина сечения, м. */
  thickness: number
  /** Разведение концов по высоте, м. По умолчанию 0,35 толщины (шайба поджата). */
  rise?: number
  /** Ширина разреза, м. По умолчанию 0,8 ширины сечения. */
  gap?: number
  lod?: Lod
}

/** Пружинная шайба (гровер, ГОСТ 6402): разрезное кольцо прямоугольного сечения с разведёнными концами. */
export function springWasher(b: MeshBuilder, o: SpringWasherOptions): void {
  const lod = o.lod ?? 0
  positive(o.innerDiameter, 'Внутренний диаметр шайбы')
  positive(o.width, 'Ширина сечения шайбы')
  positive(o.thickness, 'Толщина шайбы')
  const rm = o.innerDiameter / 2 + o.width / 2
  const gap = o.gap ?? 0.8 * o.width
  positive(gap, 'Ширина разреза')
  const gapAngle = gap / rm
  if (!(gapAngle < 1)) throw new Error('Разрез пружинной шайбы слишком широк')
  const rise = o.rise ?? 0.35 * o.thickness
  nonNegative(rise, 'Разведение концов шайбы')
  const a0 = gapAngle / 2
  const a1 = TAU - gapAngle / 2
  const n = Math.max(lod >= 2 ? 4 : 6, arcSegments(rm, a1 - a0, lod, 4))
  const path: Vector3[] = []
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n
    path.push(new Vector3(rm * Math.cos(a), o.thickness / 2 + (rise * i) / n, -rm * Math.sin(a)))
  }
  const section = lod === 0 ? rectProfile(o.width, o.thickness, Math.min(o.width, o.thickness) * 0.18, lod) : rectProfile(o.width, o.thickness)
  sweep(b, path, section, { capStart: true, capEnd: true, up: new Vector3(0, 1, 0) })
}

/** Образующая купола: короткий цилиндр высотой sideFraction·k и суперэллипс степени p до оси на высоте k. */
function domeProfile(R: number, k: number, lod: Lod, sideFraction: number, p: number): Profile {
  const hs = sideFraction * k
  const H = k - hs
  const q = Math.max(lod === 0 ? 3 : 2, arcSegments(Math.max(R, H), HALF_PI, lod, 2))
  const rows: ProfileRow[] = []
  if (hs > 0) rows.push([0, R, 0, 1])
  for (let i = 0; i <= q; i++) {
    const th = (i / q) * HALF_PI
    const c = Math.cos(th)
    const s = Math.sin(th)
    const r = i === q ? 0 : R * Math.pow(c, 2 / p)
    const y = hs + H * Math.pow(s, 2 / p)
    const nr = i === q ? 0 : Math.pow(r / R, p - 1) / R
    const nh = i === 0 ? 0 : Math.pow((y - hs) / H, p - 1) / H
    rows.push([y, r, nh, nr])
  }
  return profileOf([strip(rows)])
}

export interface WingNutOptions {
  /** Размах крыльев (по оси X), м. */
  span: number
  /** Полная высота, м. */
  height: number
  /** Диаметр ступицы у основания, м. */
  bossDiameter: number
  /** Высота ступицы, м. */
  bossHeight: number
  /** Толщина крыла (по оси Z), м. */
  wingThickness: number
  lod?: Lod
}

/** Гайка-барашек (ГОСТ 3032): коническая ступица и два крыла в плоскости XY. */
export function wingNut(b: MeshBuilder, o: WingNutOptions): void {
  const lod = o.lod ?? 0
  positive(o.span, 'Размах крыльев барашка')
  positive(o.height, 'Высота барашка')
  positive(o.bossDiameter, 'Диаметр ступицы барашка')
  positive(o.bossHeight, 'Высота ступицы барашка')
  positive(o.wingThickness, 'Толщина крыла барашка')
  const rb = o.bossDiameter / 2
  const e2 = o.span / 2
  const h = o.height
  const mb = o.bossHeight
  if (!(e2 > rb * 1.4)) throw new Error('Крылья барашка должны выходить за ступицу')
  if (!(h > mb * 1.2)) throw new Error('Крылья барашка должны быть выше ступицы')
  lessThan(o.wingThickness, rb, 'Толщина крыла барашка')
  // Ступица: усечённый конус со скруглённой верхней кромкой.
  const top = lod <= 1 ? Math.min(0.2 * rb, 0.3 * mb) : undefined
  revolveY(
    b,
    outline(
      [
        { x: 0, y: 0 },
        { x: 0, y: rb },
        { x: mb, y: 0.8 * rb, fillet: top },
        { x: mb, y: 0 },
      ],
      { lod },
    ),
    roundSegments(rb, lod),
  )
  // Крыло: «ухо» с вертикальной наружной кромкой на x = span/2 и плоским верхом на y = height.
  const w = e2 - rb
  const xi = 0.3 * rb
  const fl = (v: number) => (lod <= 1 ? v : undefined)
  const contour = closedContour(
    [
      { x: xi, y: 0.15 * mb },
      { x: rb + 0.25 * w, y: 0.1 * h, fillet: fl(0.15 * w) },
      { x: e2, y: 0.45 * h, fillet: fl(0.25 * w) },
      { x: e2, y: 0.7 * h, fillet: fl(0.25 * w) },
      { x: e2 - 0.3 * w, y: h, fillet: fl(0.2 * w) },
      { x: rb + 0.15 * w, y: h, fillet: fl(0.18 * w) },
      { x: xi, y: 0.95 * mb },
    ],
    lod,
  )
  const g = o.wingThickness
  const bevel = lod === 0 ? Math.min(0.15 * g, mm(0.4)) : 0
  for (const angle of [0, Math.PI]) {
    const m = new Matrix4().makeRotationY(angle).multiply(new Matrix4().makeTranslation(0, 0, -g / 2))
    b.withTransform(m, () => slab(b, contour, g, bevel))
  }
}

export interface CaptiveScrewOptions {
  /** Диаметр накатанной головки (по вершинам зубцов), м. */
  headDiameter: number
  /** Высота накатанной части головки, м. */
  headHeight: number
  /** Диаметр обоймы, удерживающей винт в панели, м. */
  sleeveDiameter: number
  /** Высота обоймы над поверхностью, м. */
  sleeveHeight: number
  /** Ширина шлица на торце головки, м (0 — без шлица). */
  slotWidth?: number
  /** Число зубцов накатки (кратно 4). По умолчанию по шагу около 1 мм, от 24 до 48. */
  knurlCount?: number
  lod?: Lod
}

/**
 * Невыпадающий винт панели: обойма в панели, над ней с зазором накатанная головка, на торце —
 * невысокий поясок со шлицем.
 */
export function captiveScrew(b: MeshBuilder, o: CaptiveScrewOptions): void {
  const lod = o.lod ?? 0
  positive(o.headDiameter, 'Диаметр головки невыпадающего винта')
  positive(o.headHeight, 'Высота головки невыпадающего винта')
  positive(o.sleeveDiameter, 'Диаметр обоймы')
  positive(o.sleeveHeight, 'Высота обоймы')
  const R = o.headDiameter / 2
  const k = o.headHeight
  const hs = o.sleeveHeight
  const gap = 0.12 * k
  const y0 = hs + gap
  const y1 = y0 + k
  // Обойма.
  cylinderY(b, o.sleeveDiameter / 2, 0, hs, lod, lod <= 1 ? Math.min(0.3 * hs, mm(0.4)) : 0)
  // Шейка между обоймой и головкой.
  const neck = Math.min(0.32 * o.headDiameter, 0.4 * o.sleeveDiameter)
  cylinderY(b, neck, hs * 0.5, y0 + 0.5 * k, Math.min(lod, 2) as Lod)
  if (lod >= 2) {
    cylinderY(b, R, y0, y1, lod)
    return
  }
  const depth = Math.min(0.06 * R, mm(0.5))
  const r0 = R - depth - Math.min(0.1 * R, mm(0.6))
  const slope = 1
  if (lod === 0) {
    let n = o.knurlCount ?? 4 * Math.round(Math.min(48, Math.max(24, (TAU * R) / mm(1))) / 4)
    n = Math.max(8, Math.round(n / 4) * 4)
    chamferedPrism(b, { polygon: knurlPolygon(n, R, R - depth), y0, y1, top: { radius: r0, slope } })
  } else {
    chamferedPrism(b, { polygon: ngonPolygon(roundSegments(R, lod), R), y0, y1, top: { radius: r0, slope }, smooth: true })
  }
  // Поясок со шлицем на торце.
  const slotW = o.slotWidth ?? 0
  const rc = r0 * 0.96
  const c = 0.22 * k
  const profile = outline(
    [
      { x: 0, y: rc },
      { x: c + 0.1 * c, y: rc, fillet: 0.4 * c },
      { x: c + 0.1 * c, y: 0 },
    ],
    { lod },
  )
  b.withTransform(new Matrix4().makeTranslation(0, y1 - 0.1 * c, 0), () => {
    slottedHead(b, profile, slotW > 0 ? { width: slotW, depth: 0.75 * c } : null, roundSegments(rc, lod))
  })
}

export interface QuarterTurnOptions {
  /** Диаметр головки, м. */
  headDiameter: number
  /** Высота головки над люверсом, м. */
  headHeight: number
  /** Ширина и глубина шлица, м. */
  slotWidth: number
  slotDepth: number
  /** Диаметр и высота люверса (втулки в панели), м. */
  grommetDiameter: number
  grommetHeight: number
  lod?: Lod
}

/** Замок «на четверть оборота» (типа Dzus): люверс в панели и выпуклая головка с широким шлицем. */
export function quarterTurnFastener(b: MeshBuilder, o: QuarterTurnOptions): void {
  const lod = o.lod ?? 0
  positive(o.headDiameter, 'Диаметр головки замка')
  positive(o.headHeight, 'Высота головки замка')
  positive(o.grommetHeight, 'Высота люверса')
  if (!(o.grommetDiameter > o.headDiameter)) throw new Error('Люверс замка должен быть шире головки')
  const rg = o.grommetDiameter / 2
  const hg = o.grommetHeight
  // Люверс: плоское кольцо со скруглённой кромкой.
  cylinderY(b, rg, 0, hg, lod, lod <= 1 ? 0.6 * hg : 0)
  const R = o.headDiameter / 2
  const k = o.headHeight
  const base = hg * 0.6
  b.withTransform(new Matrix4().makeTranslation(0, base, 0), () => {
    if (lod >= 2) {
      cylinderY(b, R, 0, k + hg - base, lod)
      return
    }
    const profile = domeProfile(R, k + hg - base, lod, 0.35, 2.2)
    slottedHead(b, profile, lod <= 1 ? { width: o.slotWidth, depth: o.slotDepth } : null, roundSegments(R, lod))
  })
}

// ---------------------------------------------------------------------------------------------
// Заклёпки
// ---------------------------------------------------------------------------------------------

/** Диаметры стержня заклёпок, мм. */
export const RIVET_SIZES = [3, 4, 5] as const
export type RivetSize = (typeof RIVET_SIZES)[number]

/** Размеры заклёпок, м: полукруглая головка (ГОСТ 10299-80) D × H, потайная (ГОСТ 10300-80) D и выступ h. */
export const RIVETS: Readonly<Record<RivetSize, { d: number; dome: { D: number; H: number }; flush: { D: number; h: number } }>> = {
  3: { d: mm(3), dome: { D: mm(5.3), H: mm(1.8) }, flush: { D: mm(5.4), h: mm(0.12) } },
  4: { d: mm(4), dome: { D: mm(7.1), H: mm(2.4) }, flush: { D: mm(7.2), h: mm(0.14) } },
  5: { d: mm(5), dome: { D: mm(8.8), H: mm(3.0) }, flush: { D: mm(9.0), h: mm(0.16) } },
}

export interface RivetOptions {
  /** Диаметр головки, м. */
  headDiameter: number
  /** Высота головки над поверхностью, м. */
  height: number
  lod?: Lod
}

/** Заклёпка с полукруглой головкой: сферический сегмент диаметром headDiameter и высотой height. */
export function domeRivet(b: MeshBuilder, o: RivetOptions): void {
  const lod = o.lod ?? 0
  positive(o.headDiameter, 'Диаметр головки заклёпки')
  positive(o.height, 'Высота головки заклёпки')
  const R = o.headDiameter / 2
  const H = o.height
  if (H > R) throw new Error('Головка заклёпки не может быть выше полусферы')
  const Rs = (H * H + R * R) / (2 * H)
  const theta = Math.acos(Math.max(-1, Math.min(1, (Rs - H) / Rs)))
  revolveY(
    b,
    outline(
      [
        { x: 0, y: 0 },
        { x: 0, y: R, bulge: -Math.tan(theta / 4) },
        { x: H, y: 0 },
      ],
      { lod },
    ),
    roundSegments(R, lod),
  )
}

/**
 * Потайная заклёпка, видимая часть: диск диаметром headDiameter, выступающий на height, со слегка
 * выпуклым торцом (без выпуклости он сливался бы с обшивкой и на свету).
 */
export function flushRivet(b: MeshBuilder, o: RivetOptions): void {
  const lod = o.lod ?? 0
  positive(o.headDiameter, 'Диаметр головки заклёпки')
  positive(o.height, 'Выступ головки заклёпки')
  const R = o.headDiameter / 2
  const h = o.height
  if (lod >= 2) {
    cylinderY(b, R, 0, h, lod)
    return
  }
  const rim = h * 0.6
  revolveY(
    b,
    outline(
      [
        { x: 0, y: 0 },
        { x: 0, y: R },
        { x: rim, y: R - rim, fillet: lod === 0 ? rim * 0.8 : undefined },
        { x: h, y: 0 },
      ],
      { lod },
    ),
    roundSegments(R, lod),
  )
}
