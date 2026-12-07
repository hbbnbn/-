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
import { lessThan, nonNegative, positive } from './check'
import { lathe } from './lathe'
import type { MeshBuilder } from './mesh'
import { roundedBox, sphere } from './primitives'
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
// Разбиение
// ---------------------------------------------------------------------------------------------

/**
 * Наименьшее число сегментов окружности мелкой фурнитуры по уровням детализации. Допуск стрелки
 * у болта диаметром 5 мм на дальних уровнях дал бы треугольник; силуэт круглой головки не должен
 * становиться многоугольником раньше, чем сама головка перестанет рисоваться.
 */
export const HARDWARE_MIN_SEGMENTS: readonly [number, number, number, number] = [12, 8, 8, 8]

/**
 * Число сегментов окружности радиуса radius для фурнитуры: из допуска стрелки, но не меньше минимума
 * уровня, кратное четырём — у тела вращения есть вершины на осях ±X и ±Z, и габарит точно равен диаметру.
 */
export function roundSegments(radius: number, lod: Lod): number {
  return 4 * Math.ceil(circleSegments(radius, lod, HARDWARE_MIN_SEGMENTS[lod]) / 4)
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
function revolveY(b: MeshBuilder, profile: Profile, segments: number): void {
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
interface PrismChamfer {
  /** Радиус окружности, по которой фаска сходит на торец, м; меньше вписанного радиуса многоугольника. */
  radius: number
  /** Наклон фаски: на сколько опускается кромка на единицу радиуса (тангенс угла фаски к торцу). */
  slope: number
}

interface ChamferedPrismOptions {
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
function chamferedPrism(b: MeshBuilder, o: ChamferedPrismOptions): void {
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
function ngonPolygon(n: number, r: number, phase = 0): Float64Array {
  const out = new Float64Array(n * 2)
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * TAU
    out[2 * i] = r * Math.cos(a)
    out[2 * i + 1] = -r * Math.sin(a)
  }
  return out
}

/** Шестигранник «под ключ» s: грани поперёк оси X (размер по X равен s), рёбра на оси Z (размер e = 2s/√3). */
function hexagonPolygon(acrossFlats: number): Float64Array {
  return ngonPolygon(6, acrossFlats / SQRT3, Math.PI / 6)
}

/** Прямая накатка: n зубцов с вершинами на радиусе outer (первый — на оси +X) и впадинами на радиусе inner. */
function knurlPolygon(n: number, outer: number, inner: number): Float64Array {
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
function flutedPolygon(n: number, radius: number, depth: number, samples: number, land = 0.35): Float64Array {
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
interface SlotSpec {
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
function slottedHead(b: MeshBuilder, profile: Profile, slot: SlotSpec | null, segments: number): void {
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
function closedContour(vertices: readonly OutlineVertex[], lod: Lod): Profile {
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
function roundedRectOutline(w: number, h: number, r: number, lod: Lod): Profile {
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
function slab(b: MeshBuilder, contour: Profile, depth: number, bevel = 0): void {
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

/**
 * Круглый пруток по ломаной с гибами радиуса bend (по оси прутка) и плоскими торцами. Гиб круче
 * 1,3 радиуса прутка не допускается: на стыке прямого участка с дугой внутренняя сторона сечения,
 * спроецированная на биссекторную плоскость, заходит за следующее сечение и сетка выворачивается.
 */
function rod(b: MeshBuilder, points: readonly Vector3[], radius: number, lod: Lod, bend: number, up?: Vector3): void {
  // filletPath уменьшает радиус, если дуга не помещается в половину соседних отрезков, — проверяем итог.
  for (let i = 1; i + 1 < points.length; i++) {
    const d1 = new Vector3().subVectors(points[i]!, points[i - 1]!)
    const d2 = new Vector3().subVectors(points[i + 1]!, points[i]!)
    const turn = d1.angleTo(d2)
    if (turn < 1e-6) continue
    const r = Math.min(bend, (0.5 * Math.min(d1.length(), d2.length())) / Math.tan(turn / 2))
    if (!(r >= 1.3 * radius)) throw new Error(`Пруток: радиус гиба ${r} м меньше 1,3 радиуса прутка ${radius} м`)
  }
  const path = points.length > 2 ? filletPath(points, bend, lod) : points.map((p) => p.clone())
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
/** Обозначение метрического типоразмера: 'M3' … 'M12'. */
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

/** Параметры hexBoltHead(): шестигранная головка болта. */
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
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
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

/** Выступающий из гайки конец шпильки или болта. */
export interface StudEnd {
  /** Диаметр шпильки (резьбы), м. */
  diameter: number
  /** Выступ над гайкой, м. */
  protrusion: number
  /** Шаг резьбы, м — для канавок на крупном плане. По умолчанию 0,15 диаметра. */
  pitch?: number
}

/** Параметры hexNut(): шестигранная гайка. */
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
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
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

/** Параметры socketCapHead(): цилиндрическая головка с шестигранным углублением. */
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
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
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

/** Параметры винтов со шлицем: cheeseHeadSlot(), panHeadSlot(), countersunkSlot(). */
export interface SlottedScrewOptions {
  /** Диаметр головки, м. */
  headDiameter: number
  /** Высота головки над поверхностью, м. */
  height: number
  /** Ширина шлица, м. */
  slotWidth: number
  /** Глубина шлица от вершины головки, м. */
  slotDepth: number
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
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

/** Параметры washer(): плоская шайба. */
export interface WasherOptions {
  /** Внутренний диаметр, м. */
  innerDiameter: number
  /** Наружный диаметр, м. */
  outerDiameter: number
  /** Толщина, м. */
  thickness: number
  /** Скругление верхних кромок, м. По умолчанию 0,25 толщины, не больше 0,3 мм. */
  bevel?: number
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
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

/** Параметры springWasher(): пружинная шайба. */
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
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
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
  const n = 2 * Math.ceil(Math.max(roundSegments(rm + o.width / 2, lod), arcSegments(rm, a1 - a0, lod, 4)) / 2)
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

/** Параметры wingNut(): гайка-барашек. */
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
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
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

/** Параметры captiveScrew(): невыпадающий винт панели. */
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
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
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

/** Параметры quarterTurnFastener(): замок «на четверть оборота». */
export interface QuarterTurnOptions {
  /** Диаметр головки, м. */
  headDiameter: number
  /** Высота головки над люверсом, м. */
  headHeight: number
  /** Ширина шлица, м. */
  slotWidth: number
  /** Глубина шлица, м. */
  slotDepth: number
  /** Диаметр люверса (втулки в панели), м. */
  grommetDiameter: number
  /** Высота люверса над панелью, м. */
  grommetHeight: number
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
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
/** Типоразмер заклёпки — элемент RIVET_SIZES. */
export type RivetSize = (typeof RIVET_SIZES)[number]

/** Размеры заклёпок, м: полукруглая головка (ГОСТ 10299-80) D × H, потайная (ГОСТ 10300-80) D и выступ h. */
export const RIVETS: Readonly<Record<RivetSize, { d: number; dome: { D: number; H: number }; flush: { D: number; h: number } }>> = {
  3: { d: mm(3), dome: { D: mm(5.3), H: mm(1.8) }, flush: { D: mm(5.4), h: mm(0.12) } },
  4: { d: mm(4), dome: { D: mm(7.1), H: mm(2.4) }, flush: { D: mm(7.2), h: mm(0.14) } },
  5: { d: mm(5), dome: { D: mm(8.8), H: mm(3.0) }, flush: { D: mm(9.0), h: mm(0.16) } },
}

/** Параметры заклёпок domeRivet() и flushRivet(). */
export interface RivetOptions {
  /** Диаметр головки, м. */
  headDiameter: number
  /** Высота головки над поверхностью, м. */
  height: number
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
  lod?: Lod
}

/**
 * Образующая купола — сферического сегмента с основанием радиуса R на высоте y0 и вершиной на
 * y0 + H (H ≤ R): строки от кромки основания к вершине с точными нормалями сферы. Допуск стрелки
 * рассчитан на крупные детали и дал бы головке заклёпки два отрезка, поэтому на крупном плане
 * дуга не грубее четырёх отрезков, на уровне 1 — двух.
 */
function domeRows(R: number, H: number, y0: number, lod: Lod): ProfileRow[] {
  const Rs = (H * H + R * R) / (2 * H)
  const theta = Math.atan2(R, Rs - H)
  const q = Math.max(lod === 0 ? 4 : lod === 1 ? 2 : 1, arcSegments(Rs, theta, lod, 1))
  const yc = y0 + H - Rs
  const rows: ProfileRow[] = []
  for (let i = 0; i <= q; i++) {
    const phi = theta * (1 - i / q)
    const c = Math.cos(phi)
    const s = Math.sin(phi)
    if (i === 0) rows.push([y0, R, c, s])
    else if (i === q) rows.push([y0 + H, 0, 1, 0])
    else rows.push([yc + Rs * c, Rs * s, c, s])
  }
  return rows
}

/** Заклёпка с полукруглой головкой: сферический сегмент диаметром headDiameter и высотой height. */
export function domeRivet(b: MeshBuilder, o: RivetOptions): void {
  const lod = o.lod ?? 0
  positive(o.headDiameter, 'Диаметр головки заклёпки')
  positive(o.height, 'Высота головки заклёпки')
  const R = o.headDiameter / 2
  const H = o.height
  if (H > R) throw new Error('Головка заклёпки не может быть выше полусферы')
  const base = strip([
    [0, 0, -1, 0],
    [0, R, -1, 0],
  ])
  revolveY(b, profileOf([base, strip(domeRows(R, H, 0, lod))]), roundSegments(R, lod))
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

// ---------------------------------------------------------------------------------------------
// Общие мелочи: повороты осей, рифлёные кольца, головки винтов
// ---------------------------------------------------------------------------------------------

/** Ось Y → +X (поворот вокруг Z на −90°). */
const Y_TO_X = new Matrix4().makeRotationZ(-HALF_PI)
/** Ось Y → −X (поворот вокруг Z на +90°). */
const Y_TO_NEG_X = new Matrix4().makeRotationZ(HALF_PI)
const IDENTITY = new Matrix4()

/** Матрица m (или единичная), перенесённая в точку (x, y, z). */
function placed(m: Matrix4 | null, x: number, y: number, z: number): Matrix4 {
  const t = new Matrix4().makeTranslation(x, y, z)
  return m ? t.multiply(m) : t
}

/**
 * Рифлёный (крупные желобки — накидная гайка) или накатанный (мелкие зубцы — колпачок, головка
 * винта) цилиндр вокруг оси Y от y0 до y1 с фасками обоих торцов. На уровне 1 — гладкий
 * многоугольник с фасками, со второго — цилиндр.
 */
function gripCylinder(b: MeshBuilder, R: number, y0: number, y1: number, lod: Lod, kind: 'fluted' | 'knurled'): void {
  if (lod >= 2) {
    cylinderY(b, R, y0, y1, lod)
    return
  }
  const chamfer = Math.min(mm(0.8), 0.08 * R, 0.2 * (y1 - y0))
  const ch = { radius: R - chamfer, slope: 1 }
  if (lod === 1) {
    chamferedPrism(b, { polygon: ngonPolygon(roundSegments(R, lod), R), y0, y1, top: ch, bottom: ch, smooth: true })
    return
  }
  const depth = Math.min(0.6 * chamfer, kind === 'fluted' ? mm(0.6) : mm(0.3))
  const polygon =
    kind === 'fluted'
      ? flutedPolygon(Math.max(8, Math.round((TAU * R) / mm(4))), R, depth, 3)
      : knurlPolygon(Math.max(16, 4 * Math.round((TAU * R) / mm(1.2) / 4)), R, R - depth)
  chamferedPrism(b, { polygon, y0, y1, top: ch, bottom: ch, smooth: kind === 'fluted' })
}

/** Шестигранник под ключ s вдоль оси Y от y0 до y1 с фасками обоих торцов (на уровнях 0–1). */
function hexBodyY(b: MeshBuilder, s: number, y0: number, y1: number, lod: Lod, chamferTop = true, chamferBottom = true): void {
  const ch = lod <= 1 ? { radius: 0.46 * s, slope: Math.tan(30 * DEG) } : null
  chamferedPrism(b, {
    polygon: hexagonPolygon(s),
    y0,
    y1,
    top: chamferTop ? ch : null,
    bottom: chamferBottom ? ch : null,
    perEdge: hexSamples(lod),
  })
}

/** Головка винта с низкой скруглённой головкой из таблицы METRIC, стоящая на плоскости y = y0 в точке (x, z). */
function panScrewAt(b: MeshBuilder, size: MetricSize, x: number, y0: number, z: number, lod: Lod): void {
  const t = METRIC[size]
  b.withTransform(placed(null, x, y0, z), () =>
    panHeadSlot(b, { headDiameter: t.pan.dk, height: t.pan.k, slotWidth: t.pan.n, slotDepth: t.pan.t, lod }),
  )
}

/**
 * Гнездо контакта на торце изолятора (позолоченная втулка): плоский диск диаметра diameter,
 * утопленный на 0,2 мм и выступающий на 0,15 мм. Начало — на торце изолятора.
 */
export function contactSocket(b: MeshBuilder, diameter: number, lod: Lod = 0): void {
  positive(diameter, 'Диаметр контакта')
  cylinderY(b, diameter / 2, -mm(0.2), mm(0.15), lod)
}

// ---------------------------------------------------------------------------------------------
// Круглые разъёмы
// ---------------------------------------------------------------------------------------------

/** Типоразмеры круглых разъёмов: наружный диаметр резьбы патрубка розетки, мм (как число в обозначении 2РМ22). */
export const ROUND_CONNECTOR_SIZES = [14, 18, 22, 28, 36] as const
/** Типоразмер круглого разъёма — элемент ROUND_CONNECTOR_SIZES. */
export type RoundConnectorSize = (typeof ROUND_CONNECTOR_SIZES)[number]

/**
 * Размеры круглого разъёма с накидной гайкой, м. Пропорции типовые для серий 2РМ/РС (чертежей
 * разъёмов станции нет): розетка с квадратным фланцем на четырёх винтах и резьбовым патрубком,
 * вилка с рифлёной накидной гайкой, корпусом и хвостовиком с зажимом кабеля.
 */
export interface RoundConnectorDims {
  /** Типоразмер: наружный диаметр резьбы патрубка, мм. */
  size: RoundConnectorSize
  /** Наружный диаметр резьбы патрубка. */
  thread: number
  /** Сторона квадратного фланца. */
  flange: number
  /** Толщина фланца. */
  flangeThickness: number
  /** Радиус углов фланца. */
  flangeCorner: number
  /** Расстояние между осями крепёжных отверстий по стороне квадрата. */
  holePitch: number
  /** Винты фланца. */
  screw: MetricSize
  /** Высота патрубка над фланцем. */
  barrel: number
  /** Внутренний диаметр патрубка. */
  bore: number
  /** Заглубление изолятора от торца патрубка. */
  insertRecess: number
  /** Наружный диаметр накидной гайки вилки. */
  nutDiameter: number
  /** Зазор от накидной гайки до фланца. */
  nutGap: number
  /** Длина накидной гайки. */
  nutLength: number
  /** Диаметр корпуса вилки за гайкой. */
  bodyDiameter: number
  /** Длина корпуса вилки. */
  bodyLength: number
  /** Прямой хвостовик: длина от корпуса до среза. */
  backshellLength: number
  /** Диаметр кабеля. */
  cable: number
  /** Число контактов. */
  contacts: number
  /** Шаг расстановки контактов. */
  contactPitch: number
}

const ROUND_CONTACTS: Record<RoundConnectorSize, number> = { 14: 4, 18: 7, 22: 10, 28: 19, 36: 32 }

/** Размеры круглого разъёма по типоразмеру. */
export function roundConnectorDims(size: RoundConnectorSize): RoundConnectorDims {
  if (!ROUND_CONNECTOR_SIZES.includes(size)) throw new Error(`Нет круглого разъёма типоразмера ${size}`)
  const D = size
  const flange = D + 10
  const barrel = r01(0.5 * D + 5)
  return {
    size,
    thread: mm(D),
    flange: mm(flange),
    flangeThickness: mm(D <= 22 ? 2 : 2.5),
    flangeCorner: mm(2),
    holePitch: mm(flange - 6),
    screw: 'M3',
    barrel: mm(barrel),
    bore: mm(D - 3),
    insertRecess: mm(2.5),
    nutDiameter: mm(D + 5),
    nutGap: mm(1),
    nutLength: mm(barrel + 1),
    bodyDiameter: mm(D + 1),
    bodyLength: mm(r01(0.4 * D + 4)),
    backshellLength: mm(r01(0.6 * D + 8)),
    cable: mm(r01(0.45 * D)),
    contacts: ROUND_CONTACTS[size],
    contactPitch: mm(D <= 18 ? 2.5 : 2.8),
  }
}

/** Высота торца изолятора круглого разъёма над панелью, м. */
export function roundInsertFace(d: RoundConnectorDims): number {
  return d.flangeThickness + d.barrel - d.insertRecess
}

/** Высоты и вылеты вилки круглого разъёма в системе розетки, м. */
export interface RoundPlugLayout {
  /** Высота низа накидной гайки над панелью. */
  nutBottom: number
  /** Высота верха накидной гайки. */
  nutTop: number
  /** Высота верха корпуса вилки. */
  bodyTop: number
  /** Срез прямого хвостовика. */
  glandTop: number
  /** Радиус патрубка углового хвостовика. */
  elbowRadius: number
  /** Высота горизонтальной оси углового хвостовика. */
  elbowAxis: number
  /** Конец колена углового хвостовика по X. */
  elbowEnd: number
  /** Длина гайки зажима кабеля углового хвостовика. */
  glandNut: number
}

/** Высоты и вылеты вилки круглого разъёма типоразмера d, м. */
export function roundPlugLayout(d: RoundConnectorDims): RoundPlugLayout {
  const nutBottom = d.flangeThickness + d.nutGap
  const nutTop = nutBottom + d.nutLength
  const bodyTop = nutTop + d.bodyLength
  const rb = d.bodyDiameter / 2
  const re = Math.min(0.8 * rb, d.cable / 2 + mm(2.5))
  return {
    nutBottom,
    nutTop,
    bodyTop,
    glandTop: bodyTop + d.backshellLength,
    elbowRadius: re,
    elbowAxis: bodyTop + 1.6 * re + mm(1),
    elbowEnd: 1.6 * re + 0.5 * rb + mm(4),
    glandNut: 0.8 * re + mm(2),
  }
}

/** Выход кабеля из вилки в системе розетки: центр среза хвостовика и направление кабеля. */
export function roundPlugCableExit(d: RoundConnectorDims, angled: boolean): { position: Vector3; direction: Vector3 } {
  const l = roundPlugLayout(d)
  if (angled) return { position: new Vector3(l.elbowEnd - mm(0.5) + l.glandNut, l.elbowAxis, 0), direction: new Vector3(1, 0, 0) }
  return { position: new Vector3(0, l.glandTop, 0), direction: new Vector3(0, 1, 0) }
}

/**
 * Расстановка контактов на торце изолятора: [x0, z0, x1, z1, …], м. Центральный контакт (от семи
 * контактов) и кольца с шагом contactPitch — как у типовых раскладок круглых разъёмов.
 */
export function roundContactLayout(d: RoundConnectorDims): Float64Array {
  const p = d.contactPitch
  const out: number[] = []
  let left = d.contacts
  if (left >= 7) {
    out.push(0, 0)
    left--
  }
  const rMax = d.bore / 2 - 0.6 * p
  for (let k = 1; left > 0; k++) {
    const r = k * p
    if (r > rMax) throw new Error(`Контакты разъёма ${d.size} не помещаются на изоляторе`)
    const m = Math.min(left, Math.max(3, Math.floor((TAU * r) / p)))
    for (let i = 0; i < m; i++) {
      const a = HALF_PI + (i / m) * TAU
      out.push(r * Math.cos(a), -r * Math.sin(a))
    }
    left -= m
  }
  return Float64Array.from(out)
}

/**
 * Розетка круглого разъёма (металл): квадратный фланец и резьбовой патрубок с ключом на стенке.
 * Изолятор, контакты и винты фланца — отдельные прототипы (src/craft/hardware.ts).
 */
export function roundReceptacle(b: MeshBuilder, d: RoundConnectorDims, lod: Lod = 0): void {
  const tf = d.flangeThickness
  flatSlab(b, roundedRectOutline(d.flange, d.flange, d.flangeCorner, lod), tf, lod === 0 ? Math.min(mm(0.3), 0.3 * tf) : 0)
  const R = d.thread / 2
  const ri = d.bore / 2
  const top = tf + d.barrel
  const floor = roundInsertFace(d) - mm(0.5)
  const verts: OutlineVertex[] = [
    { x: 0.5 * tf, y: 0 },
    { x: 0.5 * tf, y: R },
  ]
  if (lod === 0) {
    const h0 = tf + mm(1.5)
    const h1 = top - mm(1.5)
    verts.push(...grooves(h0, h1, R, mm(1), Math.min(6, Math.floor((h1 - h0) / mm(1)))))
  }
  const c = lod <= 1 ? Math.min(mm(0.4), 0.3 * (R - ri)) : 0
  if (c > 0) verts.push({ x: top - c, y: R }, { x: top, y: R - c })
  else verts.push({ x: top, y: R })
  verts.push({ x: top, y: ri }, { x: floor, y: ri }, { x: floor, y: 0 })
  revolveY(b, outline(verts, { lod }), roundSegments(R, lod))
  if (lod === 0) {
    // Направляющий выступ на стенке патрубка (азимут 90°), основанием в дне и в стенке.
    const h = top - mm(0.6) - floor + mm(0.2)
    b.withTransform(placed(null, 0, floor - mm(0.2) + h / 2, -(ri - mm(0.5))), () => roundedBox(b, { size: [mm(1.5), h, mm(1.4)] }))
  }
}

/** Изолятор круглого разъёма (пластмасса): диск в патрубке розетки, торец — на высоте roundInsertFace. */
export function roundInsert(b: MeshBuilder, d: RoundConnectorDims, lod: Lod = 0): void {
  const top = roundInsertFace(d)
  cylinderY(b, d.bore / 2 - mm(0.05), top - mm(0.8), top, lod, lod === 0 ? mm(0.3) : 0)
}

/** Параметры roundPlug(): вилка круглого разъёма. */
export interface RoundPlugOptions {
  /** Угловой хвостовик (кабель уходит вдоль +X) вместо прямого (вдоль +Y). */
  angled?: boolean
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
  lod?: Lod
}

/**
 * Вилка круглого разъёма (металл) в сочленённом положении, в системе розетки: рифлёная накидная
 * гайка закрывает патрубок, за ней корпус и хвостовик — прямой со скобой зажима кабеля или угловой
 * с гайкой зажима. Выход кабеля — roundPlugCableExit.
 */
export function roundPlug(b: MeshBuilder, d: RoundConnectorDims, o: RoundPlugOptions = {}): void {
  const lod = o.lod ?? 0
  const l = roundPlugLayout(d)
  gripCylinder(b, d.nutDiameter / 2, l.nutBottom, l.nutTop, lod, 'fluted')
  const rb = d.bodyDiameter / 2
  cylinderY(b, rb, l.nutTop - mm(0.5), l.bodyTop, lod, lod <= 1 ? Math.min(mm(0.8), 0.1 * rb) : 0)
  if (o.angled) {
    const re = l.elbowRadius
    // Концы колена спрятаны в корпусе и в гайке зажима: прямые участки вдвое длиннее радиуса гиба.
    const path = [
      new Vector3(0, l.bodyTop - 1.5 * re, 0),
      new Vector3(0, l.elbowAxis, 0),
      new Vector3(l.elbowEnd - mm(1.5) + l.glandNut, l.elbowAxis, 0),
    ]
    rod(b, path, re, lod, 1.5 * re)
    b.withTransform(placed(Y_TO_X, l.elbowEnd - mm(0.5), l.elbowAxis, 0), () => hexBodyY(b, 2.16 * re, 0, l.glandNut, lod))
    return
  }
  const rg = d.cable / 2 + mm(2)
  const L = d.backshellLength
  const y0 = l.bodyTop - mm(0.5)
  revolveY(
    b,
    outline(
      [
        { x: y0, y: 0 },
        { x: y0, y: 0.92 * rb },
        { x: l.bodyTop + 0.45 * L, y: rg, fillet: lod <= 1 ? Math.min(mm(3), 0.2 * L) : undefined },
        { x: l.glandTop, y: rg, fillet: lod <= 1 ? mm(0.6) : undefined },
        { x: l.glandTop, y: 0 },
      ],
      { lod },
    ),
    roundSegments(rb, lod),
  )
  if (lod <= 1) {
    // Скоба зажима кабеля поперёк хвостовика и два винта на ней.
    const yb = l.glandTop - mm(3)
    b.withTransform(placed(null, 0, yb, 0), () => roundedBox(b, { size: [2 * rg + mm(7), mm(3.5), 1.6 * rg], radius: mm(0.5), lod }))
    for (const sx of [-1, 1]) {
      b.withTransform(placed(null, sx * (rg + mm(1.8)), 0, 0), () => cylinderY(b, mm(1.3), yb + mm(1.5), yb + mm(2.9), lod, mm(0.3)))
    }
  }
}

/** Пылезащитный колпачок, навёрнутый на патрубок розетки (металл): накатанный стакан с ушком цепочки. */
export function roundDustCap(b: MeshBuilder, d: RoundConnectorDims, lod: Lod = 0): void {
  const l = roundPlugLayout(d)
  const R = d.nutDiameter / 2 - mm(1)
  const y1 = d.flangeThickness + d.barrel + mm(2)
  gripCylinder(b, R, l.nutBottom, y1, lod, 'knurled')
  if (lod <= 1) cylinderY(b, R - mm(1.6), y1 - mm(0.3), y1 + mm(0.8), lod, mm(0.5))
  if (lod <= 2) {
    b.withTransform(placed(null, R + mm(1.5), l.nutBottom + mm(0.3), 0), () =>
      flatSlab(b, roundedRectOutline(mm(5), mm(4), mm(1.5), lod), mm(1), 0),
    )
  }
}

// ---------------------------------------------------------------------------------------------
// Прямоугольные разъёмы
// ---------------------------------------------------------------------------------------------

/** Типоразмеры прямоугольных разъёмов по числу контактов (ряд РП15). */
export const RECT_CONNECTOR_SIZES = [9, 15, 23, 32] as const
/** Типоразмер прямоугольного разъёма — элемент RECT_CONNECTOR_SIZES. */
export type RectConnectorSize = (typeof RECT_CONNECTOR_SIZES)[number]

/**
 * Размеры прямоугольного разъёма с трапециевидной обечайкой, м. Пропорции по образцу РП15 (они
 * близки к D-sub: шаг контактов 2,77 мм, ряды через 2,84 мм, фланец высотой 12,5 мм). Широкий ряд
 * контактов — к −Z, крепёжные отверстия — на оси X.
 */
export interface RectConnectorDims {
  /** Число контактов (типоразмер). */
  contacts: RectConnectorSize
  /** Контактов в широком и узком рядах. */
  rows: readonly [number, number]
  /** Шаг контактов в ряду. */
  pitch: number
  /** Расстояние между рядами контактов. */
  rowPitch: number
  /** Наружная ширина обечайки по широкой стороне. */
  shroudWidth: number
  /** Наружная высота обечайки (по Z). */
  shroudHeight: number
  /** Вылет обечайки над фланцем. */
  shroudDepth: number
  /** Толщина стенки обечайки. */
  wall: number
  /** Ширина фланца (по X). */
  flangeWidth: number
  /** Высота фланца (по Z). */
  flangeHeight: number
  /** Толщина фланца. */
  flangeThickness: number
  /** Расстояние между осями крепёжных отверстий. */
  holeSpacing: number
  /** Размер под ключ шестигранной стойки под винты вилки. */
  jackpostAcrossFlats: number
  /** Высота стойки над фланцем. */
  jackpostHeight: number
  /** Ширина кожуха вилки. */
  hoodWidth: number
  /** Глубина кожуха вилки (по Z). */
  hoodDepth: number
  /** Высота корпуса кожуха. */
  hoodHeight: number
  /** Высота нижней части кожуха с ушами. */
  earHeight: number
  /** Диаметр кабеля. */
  cable: number
  /** Диаметр головки винта-барашка вилки. */
  jackscrewDiameter: number
}

/** Размеры прямоугольного разъёма по числу контактов. */
export function rectConnectorDims(contacts: RectConnectorSize): RectConnectorDims {
  if (!RECT_CONNECTOR_SIZES.includes(contacts)) throw new Error(`Нет прямоугольного разъёма на ${contacts} контактов`)
  const top = Math.ceil(contacts / 2)
  const Wt = r01((top - 1) * 2.77 + 5.8)
  const Wf = r01(Wt + 14)
  return {
    contacts,
    rows: [top, contacts - top],
    pitch: mm(2.77),
    rowPitch: mm(2.84),
    shroudWidth: mm(Wt),
    shroudHeight: mm(8),
    shroudDepth: mm(6),
    wall: mm(0.6),
    flangeWidth: mm(Wf),
    flangeHeight: mm(12.5),
    flangeThickness: mm(1),
    holeSpacing: mm(r01(Wf - 5.8)),
    jackpostAcrossFlats: mm(4.8),
    jackpostHeight: mm(6),
    hoodWidth: mm(Wt + 1),
    hoodDepth: mm(10),
    hoodHeight: mm(r01(0.5 * Wt + 10)),
    earHeight: mm(4),
    cable: mm(r01(Math.min(0.2 * Wt + 3, 7))),
    jackscrewDiameter: mm(6),
  }
}

/** Трапециевидный контур в плоскости (x, y): широкая сторона вверху (+y; на поверхности — к −Z), боковые стороны под 10°. */
function dShapeContour(width: number, height: number, lod: Lod): Profile {
  const wb = width - 2 * height * Math.tan(10 * DEG)
  const rt = Math.min(mm(1), 0.2 * height)
  const rb = Math.min(mm(1.6), 0.3 * height)
  return closedContour(
    [
      { x: -wb / 2, y: -height / 2, fillet: rb },
      { x: wb / 2, y: -height / 2, fillet: rb },
      { x: width / 2, y: height / 2, fillet: rt },
      { x: -width / 2, y: height / 2, fillet: rt },
    ],
    lod,
  )
}

/** Высота торца изолятора прямоугольного разъёма над панелью, м (на 0,1 мм выше торца обечайки). */
export function rectInsertFace(d: RectConnectorDims): number {
  return d.flangeThickness + d.shroudDepth + mm(0.1)
}

/** Расстановка контактов прямоугольного разъёма: [x0, z0, …], м; широкий ряд — у −Z. */
export function rectContactLayout(d: RectConnectorDims): Float64Array {
  const out: number[] = []
  const [a, c] = d.rows
  for (let i = 0; i < a; i++) out.push((i - (a - 1) / 2) * d.pitch, -d.rowPitch / 2)
  for (let i = 0; i < c; i++) out.push((i - (c - 1) / 2) * d.pitch, d.rowPitch / 2)
  return Float64Array.from(out)
}

/** Высоты вилки прямоугольного разъёма в системе розетки, м. */
export function rectPlugLayout(d: RectConnectorDims): { flange: number; earTop: number; body: number; top: number; cableExit: number } {
  const flange = d.flangeThickness + d.shroudDepth
  const ears = flange + d.flangeThickness
  const body = ears + d.earHeight - mm(0.3)
  const top = body + d.hoodHeight
  return { flange, earTop: ears + d.earHeight, body, top, cableExit: top + mm(5) }
}

/** Розетка прямоугольного разъёма (металл): фланец и трапециевидная обечайка. Изолятор, контакты и стойки — отдельные прототипы. */
export function rectReceptacle(b: MeshBuilder, d: RectConnectorDims, lod: Lod = 0): void {
  const tf = d.flangeThickness
  flatSlab(b, roundedRectOutline(d.flangeWidth, d.flangeHeight, mm(1), lod), tf, lod === 0 ? mm(0.2) : 0)
  b.withTransform(placed(null, 0, 0.5 * tf, 0), () =>
    flatSlab(b, dShapeContour(d.shroudWidth, d.shroudHeight, lod), d.shroudDepth + 0.5 * tf, lod === 0 ? mm(0.25) : 0),
  )
}

/** Изолятор прямоугольного разъёма (пластмасса): трапеция внутри обечайки, торец на rectInsertFace. */
export function rectInsert(b: MeshBuilder, d: RectConnectorDims, lod: Lod = 0): void {
  const top = rectInsertFace(d)
  const w = 2 * d.wall
  b.withTransform(placed(null, 0, top - mm(1.2), 0), () =>
    flatSlab(b, dShapeContour(d.shroudWidth - 1.05 * w, d.shroudHeight - w, lod), mm(1.2), 0),
  )
}

/** Шестигранная стойка разъёма (сталь), начало — на фланце розетки. */
export function jackpost(b: MeshBuilder, d: RectConnectorDims, lod: Lod = 0): void {
  hexBodyY(b, d.jackpostAcrossFlats, 0, d.jackpostHeight, lod, true, false)
}

/**
 * Вилка прямоугольного разъёма (металл) в сочленённом положении, в системе розетки: ответная
 * обечайка, фланец, кожух с ушами под винты и кабельный ввод сверху (кабель уходит вдоль +Y).
 */
export function rectPlug(b: MeshBuilder, d: RectConnectorDims, lod: Lod = 0): void {
  const l = rectPlugLayout(d)
  const tf = d.flangeThickness
  const y0 = tf + mm(0.8)
  b.withTransform(placed(null, 0, y0, 0), () =>
    flatSlab(b, dShapeContour(d.shroudWidth + mm(1.2), d.shroudHeight + mm(1.2), lod), l.flange - y0 + mm(0.3), 0),
  )
  b.withTransform(placed(null, 0, l.flange, 0), () =>
    flatSlab(b, roundedRectOutline(d.flangeWidth, d.flangeHeight, mm(1), lod), tf, lod === 0 ? mm(0.2) : 0),
  )
  b.withTransform(placed(null, 0, l.flange + tf - mm(0.2), 0), () =>
    flatSlab(b, roundedRectOutline(d.flangeWidth - mm(1), d.flangeHeight - mm(1.5), mm(1.5), lod), d.earHeight + mm(0.2), lod === 0 ? mm(0.4) : 0),
  )
  b.withTransform(placed(null, 0, l.body, 0), () =>
    flatSlab(b, roundedRectOutline(d.hoodWidth, d.hoodDepth, mm(2.5), lod), d.hoodHeight, lod <= 1 ? mm(1) : 0),
  )
  cylinderY(b, d.cable / 2 + mm(1.2), l.top - mm(0.3), l.cableExit, lod, lod <= 1 ? mm(0.5) : 0)
}

/** Винт-барашек вилки прямоугольного разъёма (сталь): накатанная головка на шейке, начало — на ушах кожуха. */
export function jackscrew(b: MeshBuilder, d: RectConnectorDims, lod: Lod = 0): void {
  const R = d.jackscrewDiameter / 2
  cylinderY(b, 0.6 * R, -mm(0.3), mm(0.9), lod)
  gripCylinder(b, R, mm(0.6), mm(5.6), lod, 'knurled')
}

// ---------------------------------------------------------------------------------------------
// Штуцеры трубопроводов
// ---------------------------------------------------------------------------------------------

/** Наружные диаметры трубок, мм. */
export const TUBE_FITTING_SIZES = [6, 8, 10, 12] as const
/** Типоразмер ниппельного соединения — элемент TUBE_FITTING_SIZES. */
export type TubeFittingSize = (typeof TUBE_FITTING_SIZES)[number]

/**
 * Ниппельное соединение трубки, м: накидная гайка на резьбе штуцера и корпус под ключ. Ряд
 * размеров — по образцу ниппельных соединений гидро- и пневмосистем (трубка 6 — гайка М12×1,5 под
 * ключ 14; 8 — М14, 17; 10 — М16, 19; 12 — М18, 22). Чертежей арматуры станции нет.
 */
export interface TubeFittingDims {
  /** Наружный диаметр трубки. */
  tube: number
  /** Наружный диаметр резьбы штуцера. */
  thread: number
  /** Размер накидной гайки под ключ. */
  nutAcrossFlats: number
  /** Длина накидной гайки. */
  nutLength: number
  /** Размер корпуса штуцера под ключ. */
  bodyAcrossFlats: number
  /** Длина корпуса штуцера. */
  bodyLength: number
  /** Открытая резьба между корпусом и гайкой. */
  gap: number
  /** Хвостовик гайки, в который входит трубка. */
  tail: number
  /** Высота контргайки проходного штуцера. */
  jamHeight: number
}

const FITTING_MM: Record<TubeFittingSize, readonly [number, number, number, number]> = {
  6: [12, 14, 11, 17],
  8: [14, 17, 13, 19],
  10: [16, 19, 14, 22],
  12: [18, 22, 16, 24],
}

/** Размеры ниппельного соединения под трубку tube, мм. */
export function tubeFittingDims(tube: TubeFittingSize): TubeFittingDims {
  const row = FITTING_MM[tube]
  if (!row) throw new Error(`Нет штуцера под трубку ${tube} мм`)
  const [thread, s, L, sb] = row
  return {
    tube: mm(tube),
    thread: mm(thread),
    nutAcrossFlats: mm(s),
    nutLength: mm(L),
    bodyAcrossFlats: mm(sb),
    bodyLength: mm(r01(0.6 * sb)),
    gap: mm(1.5),
    tail: mm(2),
    jamHeight: mm(r01(0.35 * sb)),
  }
}

/**
 * Вылеты портов, м: union — от середины прямого соединения до среза хвостовика гайки; elbow — от
 * точки пересечения осей уголка или тройника; bulkhead — высота среза над панелью у проходного.
 * Трубка входит в хвостовик гайки: её можно вести насквозь, внутри гайки она не видна.
 */
export function tubeFittingPorts(f: TubeFittingDims): { union: number; elbow: number; bulkhead: number } {
  return {
    union: f.bodyLength / 2 + f.gap + f.nutLength + f.tail,
    elbow: f.bodyAcrossFlats / 2 + f.gap + f.nutLength + f.tail,
    bulkhead: f.jamHeight + 2 * f.gap + f.nutLength + f.tail,
  }
}

/** Накидная гайка вдоль +Y от y = 0 (торец к корпусу) с хвостовиком под трубку; capped — глухая гайка-заглушка. */
function unionNutY(b: MeshBuilder, f: TubeFittingDims, lod: Lod, capped: boolean): void {
  const s = f.nutAcrossFlats
  const L = f.nutLength
  hexBodyY(b, s, 0, L, lod, true, lod === 0)
  if (capped) {
    if (lod <= 1) cylinderY(b, 0.36 * s, L - mm(0.3), L + mm(1.2), lod, mm(0.8))
    return
  }
  if (lod <= 2) cylinderY(b, f.tube / 2 + mm(1.2), L - mm(0.3), L + f.tail, lod, lod <= 1 ? mm(0.6) : 0)
}

/**
 * Порт штуцера вдоль оси, в которую матрица axis переводит +Y: открытая резьба от грани корпуса
 * face и накидная гайка за ней; extra — дополнительная длина открытой резьбы.
 */
function fittingPort(b: MeshBuilder, f: TubeFittingDims, axis: Matrix4, face: number, lod: Lod, capped = false, extra = 0): void {
  b.withTransform(axis, () => {
    cylinderY(b, 0.49 * f.thread, face - mm(0.5), face + f.gap + extra + mm(0.5), lod)
    b.withTransform(placed(null, 0, face + f.gap + extra, 0), () => unionNutY(b, f, lod, capped))
  })
}

/** Прямое ниппельное соединение на трубке вдоль оси X; начало — середина корпуса на оси трубки. */
export function tubeUnion(b: MeshBuilder, f: TubeFittingDims, lod: Lod = 0): void {
  const Lb = f.bodyLength
  b.withTransform(Y_TO_X, () => hexBodyY(b, f.bodyAcrossFlats, -Lb / 2, Lb / 2, lod))
  fittingPort(b, f, Y_TO_X, Lb / 2, lod)
  fittingPort(b, f, Y_TO_NEG_X, Lb / 2, lod)
}

/** Уголок 90°: порты вдоль −X и +Y, начало — в точке пересечения осей трубок. */
export function tubeElbow(b: MeshBuilder, f: TubeFittingDims, lod: Lod = 0): void {
  const sb = f.bodyAcrossFlats
  roundedBox(b, { size: [sb, sb, 0.9 * sb], radius: lod <= 1 ? 0.18 * sb : 0, lod })
  fittingPort(b, f, Y_TO_NEG_X, sb / 2, lod)
  fittingPort(b, f, IDENTITY, sb / 2, lod)
}

/** Тройник: порты вдоль ±X и +Y, начало — в точке пересечения осей. */
export function tubeTee(b: MeshBuilder, f: TubeFittingDims, lod: Lod = 0): void {
  const sb = f.bodyAcrossFlats
  roundedBox(b, { size: [sb, sb, 0.9 * sb], radius: lod <= 1 ? 0.18 * sb : 0, lod })
  fittingPort(b, f, Y_TO_NEG_X, sb / 2, lod)
  fittingPort(b, f, Y_TO_X, sb / 2, lod)
  fittingPort(b, f, IDENTITY, sb / 2, lod)
}

/** Параметры tubeBulkhead(): проходной штуцер на панели. */
export interface BulkheadFittingOptions {
  /** Порт заглушён глухой гайкой (трубка не подходит). */
  capped?: boolean
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
  lod?: Lod
}

/** Проходной штуцер на панели (ось +Y): контргайка на панели, открытая резьба, накидная или глухая гайка. */
export function tubeBulkhead(b: MeshBuilder, f: TubeFittingDims, o: BulkheadFittingOptions = {}): void {
  const lod = o.lod ?? 0
  hexBodyY(b, f.bodyAcrossFlats, 0, f.jamHeight, lod, true, false)
  fittingPort(b, f, IDENTITY, f.jamHeight, lod, o.capped ?? false, f.gap)
}

// ---------------------------------------------------------------------------------------------
// Хомуты, стяжки, бандажи
// ---------------------------------------------------------------------------------------------

/** Наружные диаметры труб и жгутов под хомуты, мм. */
export const CLAMP_SIZES = [6, 8, 10, 12, 16, 20, 25] as const
/** Типоразмер хомута — элемент CLAMP_SIZES. */
export type ClampSize = (typeof CLAMP_SIZES)[number]

/**
 * Хомут, м. Лента ширины width и толщины thickness; подкладка толщины cushion (0 — без подкладки);
 * ось трубы — вдоль X на высоте axisHeight над поверхностью, над началом координат; винт (винты)
 * крепления — на z = ±screwOffset, лапки до z = ±tabEnd; bendRadius — радиус гибов ленты по средней линии.
 */
export interface ClampDims {
  /** Наружный диаметр трубы или жгута. */
  tube: number
  /** Ширина ленты. */
  width: number
  /** Толщина ленты. */
  thickness: number
  /** Толщина подкладки (0 — без подкладки). */
  cushion: number
  /** Высота оси трубы над поверхностью. */
  axisHeight: number
  /** Радиус гибов ленты по средней линии. */
  bendRadius: number
  /** Винты крепления — на z = ±screwOffset. */
  screwOffset: number
  /** Лапки — до z = ±tabEnd. */
  tabEnd: number
  /** Типоразмер винтов крепления. */
  screw: MetricSize
}

function clampDims(tube: ClampSize, saddle: boolean): ClampDims {
  if (!CLAMP_SIZES.includes(tube)) throw new Error(`Нет хомута под трубу ${tube} мм`)
  const small = tube <= 12
  const t = mm(saddle ? (small ? 1.0 : 1.2) : small ? 0.8 : 1.0)
  const c = saddle ? 0 : mm(small ? 1.0 : 1.5)
  const screw: MetricSize = small || saddle ? 'M4' : 'M5'
  const head = METRIC[screw].pan.dk / 2
  const rb = mm(tube) / 2 + c + t / 2
  const rr = mm(1.5)
  const screwOffset = rb + rr + head + mm(0.6)
  return {
    tube: mm(tube),
    width: mm(saddle ? (small ? 10 : 14) : small ? 9.5 : 12.7),
    thickness: t,
    cushion: c,
    axisHeight: mm(tube) / 2 + c + (saddle ? 0 : t),
    bendRadius: rr,
    screwOffset,
    tabEnd: screwOffset + head + mm(1.5),
    screw,
  }
}

/** Хомут с подкладкой («P-образный», как Adel): петля вокруг трубы и двойная лапка с винтом на +Z. */
export function pClampDims(tube: ClampSize): ClampDims {
  return clampDims(tube, false)
}

/** Скоба: лента Ω-образно прижимает трубу к поверхности, две лапки с винтами по обе стороны. */
export function saddleClampDims(tube: ClampSize): ClampDims {
  return clampDims(tube, true)
}

/** Точка средней линии ленты в плоскости YZ. */
function yz(z: number, y: number): Vector3 {
  return new Vector3(0, y, z)
}

/** Лента хомута по средней линии path (в плоскости YZ), ширина вдоль X. */
function band(b: MeshBuilder, path: Vector3[], width: number, thickness: number, lod: Lod): void {
  sweep(b, path, rectProfile(width, thickness, lod === 0 ? 0.3 * thickness : 0, lod), {
    capStart: true,
    capEnd: true,
    up: new Vector3(0, 1, 0),
  })
}

/**
 * Хомут с подкладкой (металлическая лента и винт): нижний слой лапки идёт по поверхности под трубу,
 * лента обходит трубу, спускается по стороне +Z и ложится вторым слоем на лапку; винт — на лапке.
 * Подкладка — отдельный прототип (pClampCushion).
 */
export function pClamp(b: MeshBuilder, c: ClampDims, lod: Lod = 0): void {
  const t = c.thickness
  const rb = c.tube / 2 + c.cushion + t / 2
  const H = c.axisHeight
  const rr = c.bendRadius
  if (!(H - rb > 0.4 * t && H > 1.45 * t + rr)) throw new Error('Хомут: петля не помещается над лапкой')
  const pts: Vector3[] = [yz(c.tabEnd, t / 2), yz(0, t / 2)]
  const n = Math.max(6, arcSegments(rb, 1.5 * Math.PI, lod, 6))
  for (let k = 1; k <= n; k++) {
    const a = -HALF_PI - (k / n) * 1.5 * Math.PI
    pts.push(yz(rb * Math.cos(a), H + rb * Math.sin(a)))
  }
  pts.push(yz(rb, 1.45 * t + rr))
  const m = Math.max(2, arcSegments(rr, HALF_PI, lod, 2))
  for (let k = 1; k <= m; k++) {
    const a = Math.PI + (k / m) * HALF_PI
    pts.push(yz(rb + rr + rr * Math.cos(a), 1.45 * t + rr + rr * Math.sin(a)))
  }
  pts.push(yz(c.tabEnd, 1.45 * t))
  band(b, pts, c.width, t, lod)
  panScrewAt(b, c.screw, 0, 1.95 * t - mm(0.05), c.screwOffset, lod)
}

/** Подкладка хомута (резина): кольцо вокруг трубы, на 0,6 мм шире ленты с каждой стороны. */
export function pClampCushion(b: MeshBuilder, c: ClampDims, lod: Lod = 0): void {
  positive(c.cushion, 'Толщина подкладки хомута')
  const r0 = c.tube / 2
  const r1 = r0 + c.cushion
  const w = c.width / 2 + mm(0.6)
  const f = lod === 0 ? 0.35 * c.cushion : undefined
  const profile = closedContour(
    [
      { x: -w, y: r0 },
      { x: w, y: r0 },
      { x: w, y: r1, fillet: f },
      { x: -w, y: r1, fillet: f },
    ],
    lod,
  )
  b.withTransform(placed(null, 0, c.axisHeight, 0), () => lathe(b, profile, { segments: roundSegments(r1, lod) }))
}

/** Скоба (металлическая лента и два винта): Ω-образная лента прижимает трубу к поверхности. */
export function saddleClamp(b: MeshBuilder, c: ClampDims, lod: Lod = 0): void {
  const t = c.thickness
  const rb = c.tube / 2 + c.cushion + t / 2
  const H = c.axisHeight
  const rr = c.bendRadius
  if (!(H > t / 2 + rr)) throw new Error('Скоба: труба слишком тонкая для гибов ленты')
  const m = Math.max(2, arcSegments(rr, HALF_PI, lod, 2))
  const pts: Vector3[] = [yz(-c.tabEnd, t / 2), yz(-(rb + rr), t / 2)]
  for (let k = 1; k <= m; k++) {
    const a = -HALF_PI + (k / m) * HALF_PI
    pts.push(yz(-(rb + rr) + rr * Math.cos(a), t / 2 + rr + rr * Math.sin(a)))
  }
  pts.push(yz(-rb, H))
  const n = Math.max(4, arcSegments(rb, Math.PI, lod, 4))
  for (let k = 1; k <= n; k++) {
    const a = Math.PI - (k / n) * Math.PI
    pts.push(yz(rb * Math.cos(a), H + rb * Math.sin(a)))
  }
  pts.push(yz(rb, t / 2 + rr))
  for (let k = 1; k <= m; k++) {
    const a = Math.PI + (k / m) * HALF_PI
    pts.push(yz(rb + rr + rr * Math.cos(a), t / 2 + rr + rr * Math.sin(a)))
  }
  pts.push(yz(c.tabEnd, t / 2))
  band(b, pts, c.width, t, lod)
  for (const s of [-1, 1]) panScrewAt(b, c.screw, 0, t - mm(0.05), s * c.screwOffset, lod)
}

/** Диаметры жгутов под стяжки и бандажи, мм. */
export const BUNDLE_SIZES = [6, 10, 16, 25, 40] as const
/** Типоразмер жгута под стяжки и бандажи — элемент BUNDLE_SIZES. */
export type BundleSize = (typeof BUNDLE_SIZES)[number]

/** Стяжка, м: лента width × thickness вокруг жгута диаметра bundle; замок head [по X, по Y, по Z]; обрезок хвоста tail. */
export interface CableTieDims {
  /** Диаметр жгута. */
  bundle: number
  /** Ширина ленты. */
  width: number
  /** Толщина ленты. */
  thickness: number
  /** Замок: размеры по X, Y и Z. */
  head: readonly [number, number, number]
  /** Длина обрезка хвоста. */
  tail: number
}

/** Размеры нейлоновой стяжки под жгут bundle, мм. */
export function cableTieDims(bundle: BundleSize): CableTieDims {
  if (!BUNDLE_SIZES.includes(bundle)) throw new Error(`Нет стяжки под жгут ${bundle} мм`)
  const w = bundle <= 10 ? 2.5 : bundle <= 25 ? 3.6 : 4.8
  const t = bundle <= 10 ? 1.0 : bundle <= 25 ? 1.1 : 1.3
  return {
    bundle: mm(bundle),
    width: mm(w),
    thickness: mm(t),
    head: [mm(w + 1.6), mm(r01(1.3 * w + 1)), mm(r01(1.4 * w + 1.5))],
    tail: mm(2),
  }
}

/** Стяжка на жгуте вдоль оси X через начало координат: кольцо ленты и замок сверху (+Y), обрезок хвоста к +Z. */
export function cableTie(b: MeshBuilder, t: CableTieDims, lod: Lod = 0): void {
  const r0 = t.bundle / 2
  const r1 = r0 + t.thickness
  const w = t.width / 2
  const f = lod === 0 ? 0.3 * t.thickness : undefined
  const profile = closedContour(
    [
      { x: -w, y: r0 },
      { x: w, y: r0 },
      { x: w, y: r1, fillet: f },
      { x: -w, y: r1, fillet: f },
    ],
    lod,
  )
  lathe(b, profile, { segments: roundSegments(r1, lod) })
  if (lod >= 3) return
  const [hx, hy, hz] = t.head
  const yh = r0 + 0.3 * t.thickness + hy / 2
  b.withTransform(placed(null, 0, yh, 0), () => roundedBox(b, { size: [hx, hy, hz], radius: lod <= 1 ? 0.15 * Math.min(hx, hy) : 0, lod }))
  if (lod <= 1) {
    b.withTransform(placed(null, 0, yh + 0.15 * hy, hz / 2 + t.tail / 2 - mm(0.3)), () =>
      roundedBox(b, { size: [t.width, t.thickness, t.tail + mm(0.3)], radius: 0.25 * t.thickness, lod }),
    )
  }
}

/** Бандаж из вощёной нити: cord — диаметр нити, turns — число витков вокруг жгута диаметра bundle. */
export interface LacingDims {
  /** Диаметр жгута. */
  bundle: number
  /** Диаметр нити. */
  cord: number
  /** Число витков вокруг жгута. */
  turns: number
}

/** Размеры бандажа из нити на жгуте диаметра bundle, м. */
export function lacingDims(bundle: BundleSize): LacingDims {
  if (!BUNDLE_SIZES.includes(bundle)) throw new Error(`Нет бандажа под жгут ${bundle} мм`)
  return { bundle: mm(bundle), cord: mm(bundle <= 10 ? 0.8 : 1.0), turns: bundle <= 16 ? 2 : 3 }
}

/** Бандаж на жгуте вдоль оси X через начало координат: витки нити рядом и узел сверху (+Y). */
export function lacingTie(b: MeshBuilder, o: LacingDims, lod: Lod = 0): void {
  positive(o.bundle, 'Диаметр жгута')
  positive(o.cord, 'Диаметр нити')
  const turns = Math.max(1, Math.floor(o.turns))
  const rc = o.cord / 2
  const R = o.bundle / 2 + rc
  // Сечение витка — окружность по часовой стрелке в плоскости (x, r), как у torus из primitives.ts,
  // но число сегментов по кругу кратно четырём (габарит витка точно равен его диаметру).
  const q = Math.max(lod >= 2 ? 4 : 6, circleSegments(rc, lod, 6))
  const section: OutlineVertex[] = []
  for (let i = 0; i < q; i++) {
    const a = (-i / q) * TAU
    section.push({ x: rc * Math.cos(a), y: R + rc * Math.sin(a), smooth: true })
  }
  const ring = outline(section, { closed: true, lod })
  for (let i = 0; i < turns; i++) {
    b.withTransform(placed(null, (i - (turns - 1) / 2) * 2.3 * rc, 0, 0), () => lathe(b, ring, { segments: roundSegments(R + rc, lod) }))
  }
  if (lod <= 1) {
    const knot = new Matrix4().makeTranslation(0, R + 0.5 * rc, 0).multiply(new Matrix4().makeScale(1.6, 0.9, 1.2))
    b.withTransform(knot, () => sphere(b, 1.6 * rc, lod))
  }
}

// ---------------------------------------------------------------------------------------------
// Петли
// ---------------------------------------------------------------------------------------------

/** Параметры hinge(): петля, раскрытая на 180°. */
export interface HingeOptions {
  /** Длина вдоль оси шарнира (X), м. */
  length: number
  /** Ширина одной створки от оси, м. */
  leafWidth: number
  /** Толщина створки, м. */
  thickness: number
  /** Наружный диаметр втулок шарнира, м. */
  knuckleDiameter: number
  /** Число втулок. По умолчанию — нечётное, с шагом около 6,35 мм, как у рояльной петли. */
  knuckles?: number
  /** Головки оси на торцах шарнира. По умолчанию нет. */
  pinHeads?: boolean
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
  lod?: Lod
}

/**
 * Петля, раскрытая на 180°: створки лежат на поверхности по обе стороны от оси (к −Z и +Z), ось
 * шарнира — вдоль X над началом координат на высоте радиуса втулок. На крупном плане между
 * втулками видны прорези, на торцах — головки оси.
 */
export function hinge(b: MeshBuilder, o: HingeOptions): void {
  const lod = o.lod ?? 0
  positive(o.length, 'Длина петли')
  positive(o.leafWidth, 'Ширина створки')
  positive(o.thickness, 'Толщина створки')
  positive(o.knuckleDiameter, 'Диаметр втулок петли')
  const L = o.length
  const t = o.thickness
  const rk = o.knuckleDiameter / 2
  if (!(t < rk)) throw new Error('Петля: створка толще радиуса втулок')
  const inner = 0.3 * rk
  if (!(o.leafWidth > inner + 2 * t)) throw new Error('Петля: створка уже втулки')
  const w = o.leafWidth - inner
  for (const side of [-1, 1]) {
    b.withTransform(placed(null, 0, 0, side * (inner + w / 2)), () =>
      flatSlab(b, roundedRectOutline(L, w, Math.min(mm(1.5), 0.2 * w), lod), t, lod === 0 ? 0.25 * t : 0),
    )
  }
  const n = Math.max(1, Math.floor(o.knuckles ?? 2 * Math.floor(L / mm(6.35) / 2) + 1))
  const verts: OutlineVertex[] = [
    { x: -L / 2, y: 0 },
    { x: -L / 2, y: rk },
  ]
  if (lod === 0 && n > 1) {
    const g = Math.min(mm(0.4), (0.1 * L) / n)
    for (let i = 1; i < n; i++) {
      const xc = -L / 2 + (i * L) / n
      verts.push({ x: xc - g, y: rk }, { x: xc, y: 0.75 * rk }, { x: xc + g, y: rk })
    }
  }
  verts.push({ x: L / 2, y: rk }, { x: L / 2, y: 0 })
  b.withTransform(placed(null, 0, rk, 0), () => {
    lathe(b, outline(verts, { lod }), { segments: roundSegments(rk, lod) })
    if (o.pinHeads && lod <= 1) {
      const dome = outline(
        [
          { x: -mm(0.2), y: 0 },
          { x: -mm(0.2), y: 0.6 * rk, bulge: -Math.tan(Math.PI / 8) },
          { x: 0.6 * rk - mm(0.2), y: 0 },
        ],
        { lod },
      )
      for (const side of [-1, 1]) {
        const m = side > 0 ? placed(null, L / 2, 0, 0) : placed(new Matrix4().makeRotationY(Math.PI), -L / 2, 0, 0)
        b.withTransform(m, () => lathe(b, dome, { segments: roundSegments(0.6 * rk, lod) }))
      }
    }
  })
}

// ---------------------------------------------------------------------------------------------
// Замки
// ---------------------------------------------------------------------------------------------

/** Параметры drawLatch(): рычажный натяжной замок. */
export interface DrawLatchOptions {
  /** Длина от пятки основания до ответной части, м (вдоль +X). */
  length: number
  /** Ширина, м (по Z). */
  width: number
  /** Высота рычага над поверхностью, м. */
  height: number
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
  lod?: Lod
}

/** Смещение ответной части рычажного замка от его начала вдоль +X, м. */
export function drawLatchKeeperOffset(o: DrawLatchOptions): number {
  return 0.6 * o.length
}

function checkLatch(o: DrawLatchOptions): void {
  positive(o.length, 'Длина замка')
  positive(o.width, 'Ширина замка')
  positive(o.height, 'Высота замка')
  if (!(o.length > 2 * o.width) || !(o.width > o.height)) throw new Error('Замок: нужны длина больше двух ширин и ширина больше высоты')
}

/**
 * Рычажный (натяжной) замок в закрытом положении (сталь): основание с начала координат, стойка оси,
 * рычаг вдоль +X и проволочная скоба, заведённая за крюк ответной части (latchKeeper, отдельный
 * прототип в точке drawLatchKeeperOffset на соседней панели).
 */
export function drawLatch(b: MeshBuilder, o: DrawLatchOptions): void {
  const lod = o.lod ?? 0
  checkLatch(o)
  const L = o.length
  const W = o.width
  const H = o.height
  const tp = Math.min(mm(1.2), 0.12 * H)
  flatSlab(b, roundedRectOutline(0.5 * L, W, Math.min(mm(2), 0.2 * W), lod), tp, lod === 0 ? 0.3 * tp : 0)
  const r = lod <= 1 ? Math.min(mm(1), 0.08 * H) : 0
  b.withTransform(placed(null, 0.16 * L, (0.62 * H + tp) / 2, 0), () =>
    roundedBox(b, { size: [0.14 * L, 0.62 * H + tp, 0.9 * W], radius: r, lod }),
  )
  const lever = placed(null, 0, 0.72 * H, 0).multiply(new Matrix4().makeRotationZ(-4 * DEG))
  b.withTransform(lever, () => roundedBox(b, { size: [0.55 * L, 0.24 * H, 0.8 * W], radius: r, lod }))
  // Скоба: от рычага к крюку ответной части и вокруг него.
  const rw = Math.max(mm(0.6), 0.05 * W)
  const zb = 0.36 * W
  const xk = drawLatchKeeperOffset(o) + 0.06 * L
  const yk = 0.38 * H
  const y0 = 0.68 * H
  const pts = [new Vector3(0.2 * L, y0, -zb), new Vector3(xk, yk, -zb), new Vector3(xk, yk, zb), new Vector3(0.2 * L, y0, zb)]
  rod(b, pts, rw, lod, Math.min(0.6 * zb, mm(3)))
}

/** Ответная часть рычажного замка (сталь): пластина и низкий крюк поперёк, за который заходит скоба. */
export function latchKeeper(b: MeshBuilder, o: DrawLatchOptions): void {
  const lod = o.lod ?? 0
  checkLatch(o)
  const L = o.length
  const W = o.width
  const H = o.height
  const tp = Math.min(mm(1.2), 0.12 * H)
  flatSlab(b, roundedRectOutline(0.2 * L, 0.8 * W, Math.min(mm(2), 0.15 * W), lod), tp, lod === 0 ? 0.3 * tp : 0)
  const hl = 0.18 * H
  b.withTransform(placed(null, 0, (hl + tp) / 2, 0), () =>
    roundedBox(b, { size: [0.04 * L, hl + tp, 0.85 * W], radius: lod <= 1 ? Math.min(0.015 * L, 0.3 * hl) : 0, lod }),
  )
}

// ---------------------------------------------------------------------------------------------
// Ручки
// ---------------------------------------------------------------------------------------------

/** Параметры uHandle(): скоба-ручка на двух опорах. */
export interface UHandleOptions {
  /** Расстояние между осями опор, м (вдоль X). */
  span: number
  /** Высота над поверхностью до верха прутка, м. */
  height: number
  /** Диаметр прутка, м. */
  diameter: number
  /** Диаметр опор, м (по умолчанию 2 диаметра прутка). */
  footDiameter?: number
  /** Высота опор, м (по умолчанию 0,22 высоты ручки). */
  footHeight?: number
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
  lod?: Lod
}

function uHandleGeometry(o: UHandleOptions): { fd: number; fh: number; ya: number; bend: number } {
  positive(o.span, 'Пролёт ручки')
  positive(o.height, 'Высота ручки')
  positive(o.diameter, 'Диаметр прутка ручки')
  const fd = o.footDiameter ?? 2 * o.diameter
  const fh = o.footHeight ?? 0.22 * o.height
  positive(fd, 'Диаметр опоры ручки')
  positive(fh, 'Высота опоры ручки')
  const ya = o.height - o.diameter / 2
  const bend = Math.min(0.45 * (ya - fh), 0.3 * o.span, 2.5 * o.diameter)
  if (!(bend > 0.75 * o.diameter)) throw new Error('Ручка слишком низкая или короткая для прутка такой толщины')
  return { fd, fh, ya, bend }
}

/** Скоба-ручка (металл): пруток с двумя гибами на круглых опорах; пролёт вдоль X, начало между опорами. */
export function uHandle(b: MeshBuilder, o: UHandleOptions): void {
  const lod = o.lod ?? 0
  const { fd, fh, ya, bend } = uHandleGeometry(o)
  const S = o.span / 2
  for (const sx of [-1, 1]) {
    b.withTransform(placed(null, sx * S, 0, 0), () => cylinderY(b, fd / 2, 0, fh, lod, lod <= 1 ? 0.2 * fd : 0))
  }
  rod(b, [new Vector3(-S, 0.5 * fh, 0), new Vector3(-S, ya, 0), new Vector3(S, ya, 0), new Vector3(S, 0.5 * fh, 0)], o.diameter / 2, lod, bend)
}

/** Прямой участок ручки, за который берутся рукой, в системе ручки. */
export function uHandleGrip(o: UHandleOptions): { a: readonly [number, number, number]; b: readonly [number, number, number]; radius: number } {
  const { ya, bend } = uHandleGeometry(o)
  const x = o.span / 2 - bend
  return { a: [-x, ya, 0], b: [x, ya, 0], radius: o.diameter / 2 }
}

// ---------------------------------------------------------------------------------------------
// Органы управления на панелях
// ---------------------------------------------------------------------------------------------

/** Параметры controlKnob(): ручка поворотного переключателя. */
export interface KnobOptions {
  /** Диаметр рифлёной части, м. */
  diameter: number
  /** Высота ручки над панелью, м. */
  height: number
  /** Юбка у основания (диаметр больше diameter), м; 0 — без юбки. */
  skirtDiameter?: number
  /** Высота юбки, м. По умолчанию 0,2 высоты ручки. */
  skirtHeight?: number
  /** Указатель: риска-выступ на торце к +X (и на юбке, если она есть). По умолчанию есть. */
  pointer?: boolean
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
  lod?: Lod
}

/** Ручка поворотного переключателя (пластмасса): рифлёный цилиндр с фаской, риска-указатель к +X, необязательная юбка. */
export function controlKnob(b: MeshBuilder, o: KnobOptions): void {
  const lod = o.lod ?? 0
  positive(o.diameter, 'Диаметр ручки')
  positive(o.height, 'Высота ручки')
  const R = o.diameter / 2
  const H = o.height
  const skirtD = o.skirtDiameter ?? 0
  nonNegative(skirtD, 'Диаметр юбки')
  const skirt = skirtD > 0
  if (skirt && !(skirtD > o.diameter * 1.1)) throw new Error('Юбка ручки должна быть шире рифлёной части')
  const sh = skirt ? (o.skirtHeight ?? 0.2 * H) : 0
  if (skirt) {
    positive(sh, 'Высота юбки')
    lessThan(sh, 0.6 * H, 'Высота юбки')
    const Rs = skirtD / 2
    revolveY(
      b,
      outline(
        [
          { x: 0, y: 0 },
          { x: 0, y: Rs },
          { x: 0.6 * sh, y: Rs, fillet: lod <= 1 ? 0.3 * sh : undefined },
          { x: sh, y: R + 0.4 * (Rs - R), fillet: lod <= 1 ? 0.3 * sh : undefined },
          { x: sh, y: 0 },
        ],
        { lod },
      ),
      roundSegments(Rs, lod),
    )
  }
  gripCylinder(b, R, skirt ? 0.5 * sh : 0, H, lod, 'fluted')
  if ((o.pointer ?? true) && lod <= 1) {
    // Риска на торце: от центра почти до фаски, наполовину утоплена.
    b.withTransform(placed(null, 0.42 * R, H, 0), () =>
      roundedBox(b, { size: [0.72 * R, mm(0.8), Math.max(mm(0.8), 0.1 * R)], radius: mm(0.2), lod }),
    )
    if (skirt) {
      const Rs = skirtD / 2
      b.withTransform(placed(null, R + 0.45 * (Rs - R), sh, 0), () =>
        roundedBox(b, { size: [0.6 * (Rs - R), mm(0.7), mm(0.8)], radius: mm(0.2), lod }),
      )
    }
  }
}

/** Параметры тумблера. */
export interface ToggleSwitchOptions {
  /** Наклон рычажка от нормали к +X, рад. По умолчанию 15° (включено); отрицательный — к −X. */
  leverAngle?: number
  /** Уровень детализации 0–3 (по умолчанию 0), см. описание уровней в начале модуля. */
  lod?: Lod
}

/** Размеры тумблера, м (пропорции малогабаритных тумблеров ТВ1, ТП1). */
export const TOGGLE_SWITCH = Object.freeze({
  nutAcrossFlats: mm(14),
  nutHeight: mm(2.4),
  bushingDiameter: mm(12),
  bushingHeight: mm(9),
  leverLength: mm(16),
  leverBase: mm(3.2),
  leverTip: mm(2.6),
  guardSpacing: mm(13),
  guardHeight: mm(22),
})

/**
 * Тумблер (сталь): гайка на панели, резьбовая втулка, рычажок с утолщением, наклонённый к +X.
 * Начало — на панели, ось втулки — +Y.
 */
export function toggleSwitch(b: MeshBuilder, o: ToggleSwitchOptions = {}): void {
  const lod = o.lod ?? 0
  const T = TOGGLE_SWITCH
  const angle = o.leverAngle ?? 15 * DEG
  if (!(Math.abs(angle) < 40 * DEG)) throw new Error('Наклон рычажка тумблера — не больше 40°')
  const Rb = T.bushingDiameter / 2
  const yb = T.bushingHeight
  // Втулка с намёком на резьбу.
  const verts: OutlineVertex[] = [
    { x: 0, y: 0 },
    { x: 0, y: 0.98 * Rb },
  ]
  if (lod === 0) verts.push(...grooves(T.nutHeight + mm(0.5), yb - mm(0.8), 0.98 * Rb, mm(0.75), 5))
  verts.push({ x: yb - mm(0.4), y: 0.98 * Rb }, { x: yb, y: 0.98 * Rb - mm(0.4) }, { x: yb, y: 0 })
  revolveY(b, outline(verts, { lod }), roundSegments(Rb, lod))
  hexNut(b, { acrossFlats: T.nutAcrossFlats, height: T.nutHeight, lod })
  // Колпачок втулки и рычажок.
  const rc = 0.55 * Rb
  cylinderY(b, rc, yb - mm(0.3), yb + mm(1.2), lod, lod <= 1 ? mm(0.4) : 0)
  const r0 = T.leverBase / 2
  const r1 = T.leverTip / 2
  const Ll = T.leverLength
  const lever = outline(
    [
      { x: 0, y: 0 },
      { x: 0, y: r0 },
      { x: Ll - 1.6 * r1, y: 0.8 * r1 },
      { x: Ll - 1.2 * r1, y: r1, bulge: lod <= 2 ? -Math.tan(Math.PI / 8) : undefined },
      { x: Ll, y: 0 },
    ],
    { lod },
  )
  const m = placed(new Matrix4().makeRotationZ(-angle), 0, yb + mm(0.6), 0)
  b.withTransform(m, () => revolveY(b, lever, roundSegments(r0, lod)))
}

/** Защитная скоба тумблера (сталь): пластина под гайкой и две проволочные дуги по бокам рычажка (z = ±guardSpacing/2). */
export function toggleGuard(b: MeshBuilder, lod: Lod = 0): void {
  const T = TOGGLE_SWITCH
  const zs = T.guardSpacing / 2
  const tp = mm(0.8)
  flatSlab(b, roundedRectOutline(mm(14), 2 * zs + mm(5), mm(3), lod), tp, lod === 0 ? mm(0.2) : 0)
  const rw = mm(1)
  const x = mm(5)
  for (const s of [-1, 1]) {
    rod(
      b,
      [new Vector3(-x, 0.5 * tp, s * zs), new Vector3(-x, T.guardHeight - rw, s * zs), new Vector3(x, T.guardHeight - rw, s * zs), new Vector3(x, 0.5 * tp, s * zs)],
      rw,
      lod,
      mm(3),
    )
  }
}

/** Кнопка: металлический ободок (pushButtonBezel) и пластмассовый толкатель (pushButtonCap), м. */
export const PUSH_BUTTON = Object.freeze({
  bezelDiameter: mm(15),
  bezelHeight: mm(3.2),
  bezelBore: mm(10),
  capDiameter: mm(9.4),
  capHeight: mm(5),
})

/** Ободок кнопки (металл): кольцо со скруглённой кромкой на панели. */
export function pushButtonBezel(b: MeshBuilder, lod: Lod = 0): void {
  const P = PUSH_BUTTON
  const R = P.bezelDiameter / 2
  const ri = P.bezelBore / 2
  const h = P.bezelHeight
  const f = lod <= 1 ? 0.35 * h : undefined
  revolveY(
    b,
    outline(
      [
        { x: 0, y: ri },
        { x: 0, y: R },
        { x: 0.5 * h, y: R, fillet: f },
        { x: h, y: R - 0.25 * (R - ri), fillet: f },
        { x: h, y: ri, fillet: lod === 0 ? 0.2 * h : undefined },
      ],
      { closed: true, lod },
    ),
    roundSegments(R, lod),
  )
}

/** Толкатель кнопки (пластмасса): цилиндр со скруглённой кромкой и чуть вогнутым торцом. */
export function pushButtonCap(b: MeshBuilder, lod: Lod = 0): void {
  const P = PUSH_BUTTON
  const R = P.capDiameter / 2
  const h = P.capHeight
  const verts: OutlineVertex[] = [
    { x: 0, y: 0 },
    { x: 0, y: R },
    { x: h, y: R, fillet: lod <= 1 ? mm(0.8) : undefined },
  ]
  if (lod === 0) verts.push({ x: h - mm(0.35), y: 0.5 * R, smooth: true })
  verts.push({ x: lod === 0 ? h - mm(0.45) : h, y: 0 })
  revolveY(b, outline(verts, { lod }), roundSegments(R, lod))
}

/** Сигнальная лампа: металлический корпус с гайкой (lampBezel) и выпуклая линза (lampLens), м. */
export const INDICATOR_LAMP = Object.freeze({
  nutAcrossFlats: mm(14),
  nutHeight: mm(2.5),
  bezelDiameter: mm(12),
  bezelHeight: mm(7),
  window: mm(8.4),
  lensDiameter: mm(8.8),
  lensTop: mm(8.4),
})

/** Корпус сигнальной лампы (металл): гайка на панели и стакан с окном под линзу. */
export function lampBezel(b: MeshBuilder, lod: Lod = 0): void {
  const P = INDICATOR_LAMP
  hexNut(b, { acrossFlats: P.nutAcrossFlats, height: P.nutHeight, lod })
  const R = P.bezelDiameter / 2
  const rw = P.window / 2
  const h = P.bezelHeight
  const f = lod <= 1 ? mm(0.6) : undefined
  revolveY(
    b,
    outline(
      [
        { x: 0.5 * P.nutHeight, y: 0 },
        { x: 0.5 * P.nutHeight, y: R },
        { x: h, y: R, fillet: f },
        { x: h, y: rw, fillet: lod === 0 ? mm(0.3) : undefined },
        { x: h - mm(1.5), y: rw },
        { x: h - mm(1.5), y: 0 },
      ],
      { lod },
    ),
    roundSegments(R, lod),
  )
}

/** Линза сигнальной лампы: сферический сегмент над окном корпуса, основание спрятано в корпусе. */
export function lampLens(b: MeshBuilder, lod: Lod = 0): void {
  const P = INDICATOR_LAMP
  const R = P.lensDiameter / 2
  const y0 = P.bezelHeight - mm(1.8)
  const ye = P.bezelHeight - mm(0.4)
  const base = strip([
    [y0, 0, -1, 0],
    [y0, R, -1, 0],
  ])
  const side = strip([
    [y0, R, 0, 1],
    [ye, R, 0, 1],
  ])
  revolveY(b, profileOf([base, side, strip(domeRows(R, P.lensTop - ye, ye, lod))]), roundSegments(R, lod))
}

/** Держатель предохранителя: пластмассовый накатанный колпачок со шлицем (fuseCap) на гайке панели (panelNut). */
export const FUSE_HOLDER = Object.freeze({
  nutAcrossFlats: mm(15),
  nutHeight: mm(2.5),
  capDiameter: mm(12),
  capHeight: mm(14),
  slotWidth: mm(1.6),
  slotDepth: mm(1.2),
})

/** Колпачок держателя предохранителя (пластмасса): накатанный цилиндр над гайкой, торец со шлицем. */
export function fuseCap(b: MeshBuilder, lod: Lod = 0): void {
  const P = FUSE_HOLDER
  const R = P.capDiameter / 2
  const y0 = P.nutHeight + mm(0.3)
  const y1 = y0 + P.capHeight
  cylinderY(b, 0.7 * R, P.nutHeight - mm(0.5), y0 + mm(0.5), Math.min(lod, 2) as Lod)
  gripCylinder(b, R, y0, y1 - mm(1.5), lod, 'knurled')
  const rc = 0.82 * R
  const k = mm(1.5) + mm(0.3)
  const profile = outline(
    [
      { x: 0, y: rc },
      { x: k, y: rc, fillet: lod <= 1 ? mm(0.5) : undefined },
      { x: k, y: 0 },
    ],
    { lod },
  )
  b.withTransform(placed(null, 0, y1 - k, 0), () =>
    slottedHead(b, profile, lod <= 1 ? { width: P.slotWidth, depth: P.slotDepth } : null, roundSegments(rc, lod)),
  )
}

/** Гайка панели (сталь) под резьбовую втулку органа управления: тонкий шестигранник с фасками. */
export function panelNut(b: MeshBuilder, lod: Lod = 0): void {
  hexNut(b, { acrossFlats: FUSE_HOLDER.nutAcrossFlats, height: FUSE_HOLDER.nutHeight, lod })
}
