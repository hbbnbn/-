/**
 * Круглое сечение вдоль пути: стержни, трубы, кабели, жгуты, витые шнуры, поручни.
 * Здесь же — построение самих путей: сплайн Катмулла — Рома, провисший кабель, винтовая линия,
 * равномерная разбивка пути и системы координат вдоль него (для хомутов, стоек, перекладин, бандажей).
 *
 * Трубу строит собственный генератор круглого сечения, а не общий sweep(): ему нужны полое сечение
 * с видимым каналом на открытых концах, скругление кромок торцов и замыкание кольцевого пути без
 * перекрута. Правила те же, что в sweep():
 *  - сечение переносится вдоль пути параллельно (без закручивания вокруг оси);
 *  - в изломе кольцо сечения лежит в биссекторной плоскости, поэтому толщина на прямых участках точная;
 *  - на замкнутом пути остаточный поворот сечения (голономия параллельного переноса) распределяется
 *    равномерно по длине, так что шов не перекручен;
 *  - изломы скругляются дугами, как в filletPath() из sweep.ts, но дуга разбивается так, чтобы
 *    внутренняя сторона изгиба не выворачивалась и при радиусе изгиба, близком к радиусу трубы;
 *  - если путь изогнут круче радиуса сечения (кольца соседних точек сходятся внутри сечения),
 *    генератор не строит вывернутую сетку, а сообщает об ошибке.
 *
 * Развёртка в метрах: u — по окружности сечения (угол × радиус), v — вдоль оси пути;
 * на плоских торцах — координаты в плоскости торца.
 */
import { Matrix4, Quaternion, Vector3 } from 'three'
import type { GrabSegment } from '../craft/part'
import type { MeshBuilder } from './mesh'
import { type Lod, arcSegments, chordTolerance, circleSegments } from './tess'

const EPS = 1e-9
const HALF_PI = Math.PI / 2
const TWO_PI = Math.PI * 2

// Временные объекты: во внутренних циклах память не выделяется.
const _a = new Vector3()
const _b = new Vector3()
const _t = new Vector3()
const _q = new Quaternion()

// ---------------------------------------------------------------------------------------------
// Пути
// ---------------------------------------------------------------------------------------------

/** Копия пути без совпадающих соседних точек; у замкнутого пути повтор первой точки в конце снимается. */
function cleanPath(points: readonly Vector3[], closed: boolean): Vector3[] {
  const out: Vector3[] = []
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
      throw new Error('Точка пути содержит нечисловую координату')
    }
    const last = out[out.length - 1]
    if (last === undefined || last.distanceToSquared(p) > EPS * EPS) out.push(p.clone())
  }
  if (closed) while (out.length > 2 && out[0]!.distanceToSquared(out[out.length - 1]!) <= EPS * EPS) out.pop()
  return out
}

/** Ось мира, наименее параллельная направлению, ортогонализованная к нему. */
function perpendicularTo(d: Vector3, out = new Vector3()): Vector3 {
  const ax = Math.abs(d.x)
  const ay = Math.abs(d.y)
  const az = Math.abs(d.z)
  if (ay <= ax && ay <= az) out.set(0, 1, 0)
  else if (az <= ax && az <= ay) out.set(0, 0, 1)
  else out.set(1, 0, 0)
  return out.addScaledVector(d, -out.dot(d)).normalize()
}

/** Длина ломаной, м. Для замкнутого пути учитывается отрезок от последней точки к первой. */
export function pathLength(points: readonly Vector3[], closed = false): number {
  let s = 0
  for (let i = 1; i < points.length; i++) s += points[i]!.distanceTo(points[i - 1]!)
  if (closed && points.length > 2) s += points[0]!.distanceTo(points[points.length - 1]!)
  return s
}

/** Параллельно перенесённые вдоль ломаной орты сечения. */
interface PathFrames {
  pts: Vector3[]
  closed: boolean
  /** Единичные направления отрезков; у замкнутого пути их столько же, сколько точек. */
  dirs: Vector3[]
  /** Орты сечения на каждом отрезке: U × V = направление отрезка. */
  us: Vector3[]
  vs: Vector3[]
  /** Длина пути от начала до точки i; для замкнутого пути s[n] — полная длина. */
  s: Float64Array
  length: number
}

function transportFrames(pts: Vector3[], closed: boolean, up: Vector3 | undefined): PathFrames {
  const n = pts.length
  const segCount = closed ? n : n - 1
  const dirs: Vector3[] = []
  const s = new Float64Array(n + 1)
  for (let i = 0; i < segCount; i++) {
    const d = new Vector3().subVectors(pts[(i + 1) % n]!, pts[i]!)
    const len = d.length()
    dirs.push(d.divideScalar(len))
    s[i + 1] = s[i]! + len
  }
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    if (dirs[(i - 1 + segCount) % segCount]!.dot(dirs[i % segCount]!) < -1 + 1e-9) {
      throw new Error(`Путь разворачивается на 180° в точке ${i}`)
    }
  }

  const us: Vector3[] = []
  const vs: Vector3[] = []
  const d0 = dirs[0]!
  const v0 = up !== undefined ? up.clone() : perpendicularTo(d0)
  v0.addScaledVector(d0, -v0.dot(d0))
  if (v0.lengthSq() < 1e-12) perpendicularTo(d0, v0)
  v0.normalize()
  vs.push(v0)
  us.push(new Vector3().crossVectors(v0, d0).normalize())
  for (let i = 1; i < segCount; i++) {
    const d = dirs[i]!
    _q.setFromUnitVectors(dirs[i - 1]!, d)
    const v = vs[i - 1]!.clone().applyQuaternion(_q)
    // Повторная ортогонализация: на тысячах отрезков ошибки округления иначе накапливаются.
    v.addScaledVector(d, -v.dot(d)).normalize()
    vs.push(v)
    us.push(new Vector3().crossVectors(v, d))
  }

  const total = s[segCount]!
  if (closed) {
    // Голономия: перенесённый по кругу орт не совпадает с исходным; разность распределяется по длине.
    _q.setFromUnitVectors(dirs[segCount - 1]!, d0)
    const uEnd = us[segCount - 1]!.clone().applyQuaternion(_q)
    const alpha = Math.atan2(d0.dot(_a.crossVectors(us[0]!, uEnd)), us[0]!.dot(uEnd))
    if (Math.abs(alpha) > 1e-12) {
      for (let i = 0; i < segCount; i++) {
        _q.setFromAxisAngle(dirs[i]!, (-alpha * s[i + 1]!) / total)
        us[i]!.applyQuaternion(_q)
        vs[i]!.applyQuaternion(_q)
      }
    }
  }
  return { pts, closed, dirs, us, vs, s, length: total }
}

/** Номера входящего и исходящего отрезков в точке i. */
function inSegment(f: PathFrames, i: number): number {
  const n = f.pts.length
  return f.closed ? (i - 1 + n) % n : Math.max(0, i - 1)
}

function outSegment(f: PathFrames, i: number): number {
  const n = f.pts.length
  return f.closed ? i % n : Math.min(i, n - 2)
}

/**
 * Орты в точке пути: касательная — биссектриса соседних отрезков, U и V — входящие орты,
 * довёрнутые на половину излома. Пишет в t, u, v.
 */
function vertexFrame(f: PathFrames, i: number, t: Vector3, u: Vector3, v: Vector3): void {
  const si = inSegment(f, i)
  const so = outSegment(f, i)
  t.addVectors(f.dirs[si]!, f.dirs[so]!).normalize()
  _q.setFromUnitVectors(f.dirs[si]!, t)
  u.copy(f.us[si]!).applyQuaternion(_q)
  v.copy(f.vs[si]!).applyQuaternion(_q)
}

/** Укоротить путь на a с начала и на b с конца (по длине дуги). */
function trimPath(pts: Vector3[], a: number, b: number): Vector3[] {
  let out = pts
  if (a > 0) out = trimFront(out, a)
  if (b > 0) out = trimFront(out.slice().reverse(), b).reverse()
  return out
}

function trimFront(pts: Vector3[], d: number): Vector3[] {
  let remaining = d
  for (let i = 0; i < pts.length - 1; i++) {
    if (remaining <= 1e-7) return pts.slice(i)
    const len = pts[i]!.distanceTo(pts[i + 1]!)
    if (len - remaining > 1e-7) return [pts[i]!.clone().lerp(pts[i + 1]!, remaining / len), ...pts.slice(i + 1)]
    remaining -= len
  }
  throw new Error('Путь слишком короток для скругления кромок торцов')
}

/** Число отрезков дуги при заданном допуске прогиба (как arcSegments, но допуск явный). */
function segmentsForTolerance(radius: number, angle: number, tolerance: number, min: number, max: number): number {
  const r = Math.abs(radius)
  const a = Math.abs(angle)
  if (a === 0 || r <= tolerance) return min
  const step = 2 * Math.acos(1 - tolerance / r)
  return Math.max(min, Math.min(max, Math.ceil(a / step)))
}

/** Разбить отрезки длиннее maxStep на равные части (точки исходного пути сохраняются). */
function densify(pts: readonly Vector3[], maxStep: number, closed: boolean): Vector3[] {
  const out: Vector3[] = []
  const n = pts.length
  const count = closed ? n : n - 1
  for (let i = 0; i < count; i++) {
    const a = pts[i]!
    const b = pts[(i + 1) % n]!
    out.push(a.clone())
    const parts = Math.ceil(a.distanceTo(b) / maxStep)
    for (let k = 1; k < parts; k++) out.push(a.clone().lerp(b, k / parts))
  }
  if (!closed) out.push(pts[n - 1]!.clone())
  return out
}

/**
 * Запас по сходу колец сечения радиуса radius на отрезках ломаной. Кольцо в точке пути лежит
 * в биссекторной плоскости излома, и его точка в направлении o (поперёк отрезка) смещена вдоль
 * отрезка на −R·(o·a), где a = t/(d·t), t — биссектриса излома, d — направление отрезка. Поэтому на
 * отрезке длины l кольца сходятся не ближе l − R·|a₁ − a₀|. Возвращает наименьшее отношение
 * l / (R·|a₁ − a₀|) (меньше единицы — стенка с внутренней стороны изгиба вывернется, треугольники
 * перевернутся), наименьший зазор l − R·|a₁ − a₀|, м, и номера этих отрезков.
 * Совпадающих соседних точек в пути быть не должно.
 */
function bendClearance(pts: readonly Vector3[], closed: boolean, radius: number): { ratio: number; segment: number; gap: number; gapSegment: number } {
  const n = pts.length
  const segs = closed ? n : n - 1
  const d = new Float64Array(3 * segs)
  const len = new Float64Array(segs)
  for (let i = 0; i < segs; i++) {
    const a = pts[i]!
    const b = pts[(i + 1) % n]!
    const l = a.distanceTo(b)
    len[i] = l
    d[3 * i] = (b.x - a.x) / l
    d[3 * i + 1] = (b.y - a.y) / l
    d[3 * i + 2] = (b.z - a.z) / l
  }
  const a0 = [0, 0, 0]
  const a1 = [0, 0, 0]
  /** Биссектриса в точке k, делённая на её проекцию на отрезок i; false — излом на 180°. */
  const scaled = (k: number, i: number, out: number[]): boolean => {
    const si = closed ? (k - 1 + segs) % segs : Math.max(0, k - 1)
    const so = closed ? k % segs : Math.min(k, segs - 1)
    const tx = d[3 * si]! + d[3 * so]!
    const ty = d[3 * si + 1]! + d[3 * so + 1]!
    const tz = d[3 * si + 2]! + d[3 * so + 2]!
    const dot = tx * d[3 * i]! + ty * d[3 * i + 1]! + tz * d[3 * i + 2]!
    if (!(dot > 1e-12)) return false
    out[0] = tx / dot
    out[1] = ty / dot
    out[2] = tz / dot
    return true
  }
  let ratio = Infinity
  let segment = -1
  let gap = Infinity
  let gapSegment = -1
  for (let i = 0; i < segs; i++) {
    if (!scaled(i, i, a0) || !scaled((i + 1) % n, i, a1)) return { ratio: 0, segment: i, gap: -Infinity, gapSegment: i }
    const shift = radius * Math.hypot(a1[0]! - a0[0]!, a1[1]! - a0[1]!, a1[2]! - a0[2]!)
    if (!(shift > 0)) continue
    const r = len[i]! / shift
    if (r < ratio) {
      ratio = r
      segment = i
    }
    if (len[i]! - shift < gap) {
      gap = len[i]! - shift
      gapSegment = i
    }
  }
  return { ratio, segment, gap, gapSegment }
}

/**
 * Сплайн через точки с допуском уровня детализации. Если грубая ломаная сплайна изломится круче
 * радиуса сечения radius (кольца соседних точек сойдутся), допуск уменьшается, пока излом не станет
 * допустимым; если не помогает и это (круче радиуса изогнута сама кривая), ошибку выдаст sweepRound().
 */
function smoothPath(points: readonly Vector3[], closed: boolean, alpha: number | undefined, lod: Lod, radius: number): Vector3[] {
  let tolerance = chordTolerance(lod)
  let path = catmullRom(points, { closed, alpha, tolerance })
  while (tolerance > 1e-5 && bendClearance(cleanPath(path, closed), closed, radius).ratio <= 1.01) {
    tolerance /= 4
    path = catmullRom(points, { closed, alpha, tolerance })
  }
  return path
}

/**
 * Скругление изломов дугами радиуса radiusAt(i), как в filletPath() из sweep.ts. Радиус меньше
 * 1,05 minRadius (радиуса сечения) увеличивается до этого значения; радиус уменьшается, если касательные
 * не помещаются в половины соседних отрезков, и если тогда он меньше 1,05 minRadius — ошибка. Дуга
 * разбивается так, чтобы ломаная не подходила к центру изгиба ближе (r + minRadius)/2: внутренняя
 * сторона трубы на изгибе не сжимается в складку и не выворачивается.
 */
function roundCorners(pts: Vector3[], radiusAt: (i: number) => number, closed: boolean, lod: Lod, minRadius: number): Vector3[] {
  const n = pts.length
  if (n < 3) return pts
  const out: Vector3[] = []
  if (!closed) out.push(pts[0]!)
  const d1 = new Vector3()
  const d2 = new Vector3()
  const axis = new Vector3()
  const center = new Vector3()
  const radial = new Vector3()
  const q = new Quaternion()
  const rMin = minRadius * 1.05
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    const prev = pts[(i - 1 + n) % n]!
    const p = pts[i]!
    const next = pts[(i + 1) % n]!
    const r = radiusAt(i)
    d1.subVectors(p, prev)
    d2.subVectors(next, p)
    const l1 = d1.length()
    const l2 = d2.length()
    d1.divideScalar(l1)
    d2.divideScalar(l2)
    const turn = Math.acos(Math.max(-1, Math.min(1, d1.dot(d2))))
    if (r <= 0 || turn < 1e-6) {
      out.push(p)
      continue
    }
    const fit = (Math.min(l1, l2) * 0.5) / Math.tan(turn / 2)
    const rr = Math.min(Math.max(r, rMin), fit)
    if (rr < rMin * (1 - 1e-12)) {
      throw new Error(
        `Излом в точке ${i}: отрезки слишком коротки для изгиба радиусом ${r} м (помещается ${fit.toPrecision(3)} м, нужно не меньше ${rMin.toPrecision(3)} м)`,
      )
    }
    // Шаг дуги — по допуску прогиба и так, чтобы апофема ломаной была не меньше (rr + minRadius)/2.
    const maxStep = 2 * Math.acos(Math.min(1, (rr + minRadius) / (2 * rr)))
    const steps = Math.max(arcSegments(rr, turn, lod, 2), Math.ceil(turn / maxStep - 1e-9))
    const start = p.clone().addScaledVector(d1, -rr * Math.tan(turn / 2))
    axis.crossVectors(d1, d2).normalize()
    center.crossVectors(axis, d1).normalize().multiplyScalar(rr).add(start)
    radial.subVectors(start, center)
    for (let k = 0; k <= steps; k++) {
      q.setFromAxisAngle(axis, (turn * k) / steps)
      out.push(radial.clone().applyQuaternion(q).add(center))
    }
  }
  if (!closed) out.push(pts[n - 1]!)
  return out
}

/** Обход пути с возрастающей длиной дуги: положение и касательная (направление отрезка). */
class PathWalker {
  private seg = 0
  private readonly lens: Float64Array
  private readonly starts: Float64Array
  readonly length: number
  private readonly count: number

  constructor(
    private readonly pts: readonly Vector3[],
    private readonly closed: boolean,
  ) {
    const n = pts.length
    this.count = closed ? n : n - 1
    this.lens = new Float64Array(this.count)
    this.starts = new Float64Array(this.count + 1)
    for (let i = 0; i < this.count; i++) {
      this.lens[i] = pts[i]!.distanceTo(pts[(i + 1) % n]!)
      this.starts[i + 1] = this.starts[i]! + this.lens[i]!
    }
    this.length = this.starts[this.count]!
  }

  /** Номер отрезка, на котором лежит точка s, после последнего вызова at(). */
  get segment(): number {
    return this.seg
  }

  /** Точка на расстоянии s от начала (s не должно убывать между вызовами). */
  at(s: number, pos: Vector3, tangent?: Vector3): void {
    const n = this.pts.length
    while (this.seg < this.count - 1 && this.starts[this.seg + 1]! < s) this.seg++
    const len = this.lens[this.seg]!
    const k = len > 0 ? Math.max(0, Math.min(1, (s - this.starts[this.seg]!) / len)) : 0
    const a = this.pts[this.seg]!
    const b = this.pts[(this.seg + 1) % n]!
    pos.copy(a).lerp(b, k)
    if (tangent) tangent.subVectors(b, a).normalize()
  }
}

/**
 * Равномерная разбивка пути: точки через равные промежутки по длине дуги. Шаг подгоняется так,
 * чтобы на длине укладывалось целое число шагов (не меньше одного). Концы открытого пути сохраняются;
 * у замкнутого пути повтор первой точки в конце не ставится.
 */
export function resample(points: readonly Vector3[], spacing: number, closed = false): Vector3[] {
  if (!(spacing > 0)) throw new Error('Шаг разбивки пути должен быть положительным')
  const pts = cleanPath(points, closed)
  if (pts.length < (closed ? 3 : 2)) throw new Error('Для разбивки нужен путь хотя бы из двух различных точек')
  const walker = new PathWalker(pts, closed)
  const count = Math.max(1, Math.round(walker.length / spacing))
  const out: Vector3[] = []
  for (let k = 0; k <= (closed ? count - 1 : count); k++) {
    const p = new Vector3()
    walker.at((walker.length * k) / count, p)
    out.push(p)
  }
  if (!closed) out[out.length - 1]!.copy(pts[pts.length - 1]!)
  return out
}

/** Параметры framesAlong(). */
export interface FramesAlongOptions {
  /**
   * Желаемое направление оси Y кадров (например, нормаль к поверхности, на которой стоят стойки);
   * ортогонализуется к касательной. Без него ось Y переносится вдоль пути параллельно, начиная
   * с оси мира, наименее параллельной первому отрезку.
   */
  up?: Vector3
  /** Отступ первого и последнего кадра от концов открытого пути, м (по умолчанию 0). */
  margin?: number
  /** Путь замкнут. */
  closed?: boolean
}

/**
 * Системы координат вдоль пути — для хомутов, стоек, перекладин, бандажей, табличек.
 * Ось +X — по касательной, +Y — по up (или перенесённая нормаль), +Z = X × Y. Кадры стоят через
 * равные промежутки; шаг подгоняется к длине (на открытом пути — между отступами margin,
 * оба крайних кадра включены). Если между отступами не остаётся места, возвращается один кадр в середине.
 */
export function framesAlong(points: readonly Vector3[], spacing: number, options: FramesAlongOptions = {}): Matrix4[] {
  if (!(spacing > 0)) throw new Error('Шаг кадров вдоль пути должен быть положительным')
  const closed = options.closed ?? false
  const margin = options.margin ?? 0
  if (!(margin >= 0)) throw new Error('Отступ кадров от концов пути не может быть отрицательным')
  const pts = cleanPath(points, closed)
  if (pts.length < (closed ? 3 : 2)) throw new Error('Для кадров нужен путь хотя бы из двух различных точек')
  const f = transportFrames(pts, closed, options.up)
  const walker = new PathWalker(pts, closed)
  const L = walker.length
  const stations: number[] = []
  if (closed) {
    const count = Math.max(1, Math.round(L / spacing))
    for (let k = 0; k < count; k++) stations.push((L * k) / count)
  } else {
    const span = L - 2 * margin
    if (span <= EPS) stations.push(L / 2)
    else {
      const count = Math.max(1, Math.round(span / spacing))
      for (let k = 0; k <= count; k++) stations.push(margin + (span * k) / count)
    }
  }
  const out: Matrix4[] = []
  const pos = new Vector3()
  const x = new Vector3()
  const y = new Vector3()
  const z = new Vector3()
  for (const s of stations) {
    walker.at(s, pos, x)
    const seg = walker.segment
    if (options.up) {
      y.copy(options.up).addScaledVector(x, -options.up.dot(x))
      if (y.lengthSq() < 1e-12) y.copy(f.vs[seg]!)
    } else {
      y.copy(f.vs[seg]!)
    }
    y.addScaledVector(x, -y.dot(x)).normalize()
    z.crossVectors(x, y)
    out.push(new Matrix4().makeBasis(x, y, z).setPosition(pos))
  }
  return out
}

/** Параметры catmullRom(): сплайн Катмулла — Рома через опорные точки. */
export interface CatmullRomOptions {
  /** Кривая замкнута: последняя точка соединяется с первой. */
  closed?: boolean
  /**
   * Показатель параметризации: 0 — равномерная, 0,5 — центростремительная (по умолчанию: без петель
   * и заострений при неравных расстояниях между точками), 1 — хордовая.
   */
  alpha?: number
  /** Допустимое отклонение ломаной от кривой, м; по умолчанию — допуск прогиба уровня детализации. */
  tolerance?: number
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
}

/**
 * Сплайн Катмулла — Рома через точки, разбитый на отрезки адаптивно по допуску прогиба.
 * Кривая проходит через все заданные точки (они входят в результат точно). Касательные на концах
 * открытой кривой — по отражённым соседним точкам. Для замкнутой кривой повтор первой точки в конце не ставится.
 */
export function catmullRom(points: readonly Vector3[], options: CatmullRomOptions = {}): Vector3[] {
  const closed = options.closed ?? false
  const alpha = options.alpha ?? 0.5
  if (!(alpha >= 0 && alpha <= 1)) throw new Error('Показатель alpha сплайна должен лежать в пределах 0…1')
  const tol = options.tolerance ?? chordTolerance(options.lod ?? 0)
  if (!(tol > 0)) throw new Error('Допуск разбиения сплайна должен быть положительным')
  const pts = cleanPath(points, closed)
  if (pts.length < (closed ? 3 : 2)) throw new Error(closed ? 'Замкнутому сплайну нужны хотя бы три различные точки' : 'Сплайну нужны хотя бы две различные точки')
  const n = pts.length
  if (!closed && n === 2) return [pts[0]!.clone(), pts[1]!.clone()]

  const out: Vector3[] = [pts[0]!.clone()]
  const p0 = new Vector3()
  const p3 = new Vector3()
  const segs = closed ? n : n - 1
  for (let i = 0; i < segs; i++) {
    const p1 = pts[i]!
    const p2 = pts[(i + 1) % n]!
    if (closed) p0.copy(pts[(i - 1 + n) % n]!)
    else if (i > 0) p0.copy(pts[i - 1]!)
    else p0.copy(p1).multiplyScalar(2).sub(p2)
    if (closed) p3.copy(pts[(i + 2) % n]!)
    else if (i + 2 < n) p3.copy(pts[i + 2]!)
    else p3.copy(p2).multiplyScalar(2).sub(p1)
    const t0 = 0
    const t1 = t0 + Math.pow(p0.distanceTo(p1), alpha)
    const t2 = t1 + Math.pow(p1.distanceTo(p2), alpha)
    const t3 = t2 + Math.pow(p2.distanceTo(p3), alpha)
    const knots = [t0, t1, t2, t3] as const
    subdivideCatmullRom(p0, p1, p2, p3, knots, t1, t2, p1, p2, tol, 0, out)
    // Точка p2 входит точно (без ошибки округления формулы).
    out[out.length - 1]!.copy(p2)
  }
  if (closed) out.pop()
  return out
}

/** Одна координата точки сплайна (схема Барри — Голдмана). */
function crComponent(x0: number, x1: number, x2: number, x3: number, a1: number, a2: number, a3: number, b1: number, b2: number, c: number): number {
  const A1 = a1 * x0 + (1 - a1) * x1
  const A2 = a2 * x1 + (1 - a2) * x2
  const A3 = a3 * x2 + (1 - a3) * x3
  const B1 = b1 * A1 + (1 - b1) * A2
  const B2 = b2 * A2 + (1 - b2) * A3
  return c * B1 + (1 - c) * B2
}

/** Точка сплайна для параметра t (узлы k: t0…t3, участок между t1 и t2). */
function evalCatmullRom(
  p0: Vector3,
  p1: Vector3,
  p2: Vector3,
  p3: Vector3,
  k: readonly [number, number, number, number],
  t: number,
  out: Vector3,
): Vector3 {
  const [t0, t1, t2, t3] = k
  const a1 = (t1 - t) / (t1 - t0)
  const a2 = (t2 - t) / (t2 - t1)
  const a3 = (t3 - t) / (t3 - t2)
  const b1 = (t2 - t) / (t2 - t0)
  const b2 = (t3 - t) / (t3 - t1)
  const c = (t2 - t) / (t2 - t1)
  return out.set(
    crComponent(p0.x, p1.x, p2.x, p3.x, a1, a2, a3, b1, b2, c),
    crComponent(p0.y, p1.y, p2.y, p3.y, a1, a2, a3, b1, b2, c),
    crComponent(p0.z, p1.z, p2.z, p3.z, a1, a2, a3, b1, b2, c),
  )
}

function distanceToSegment(p: Vector3, a: Vector3, b: Vector3): number {
  _a.subVectors(b, a)
  const len2 = _a.lengthSq()
  const k = len2 > 0 ? Math.max(0, Math.min(1, _b.subVectors(p, a).dot(_a) / len2)) : 0
  return _b.copy(a).addScaledVector(_a, k).distanceTo(p)
}

const _c1 = new Vector3()
const _c3 = new Vector3()

function subdivideCatmullRom(
  p0: Vector3,
  p1: Vector3,
  p2: Vector3,
  p3: Vector3,
  k: readonly [number, number, number, number],
  ta: number,
  tb: number,
  pa: Vector3,
  pb: Vector3,
  tol: number,
  depth: number,
  out: Vector3[],
): void {
  const tm = (ta + tb) / 2
  const mid = evalCatmullRom(p0, p1, p2, p3, k, tm, new Vector3())
  let err = distanceToSegment(mid, pa, pb)
  if (err <= tol) {
    // На кубическом участке возможен перегиб: проверяем ещё четверти.
    err = Math.max(
      distanceToSegment(evalCatmullRom(p0, p1, p2, p3, k, (ta + tm) / 2, _c1), pa, pb),
      distanceToSegment(evalCatmullRom(p0, p1, p2, p3, k, (tm + tb) / 2, _c3), pa, pb),
    )
  }
  if (err <= tol || depth >= 16) {
    out.push(pb.clone())
    return
  }
  subdivideCatmullRom(p0, p1, p2, p3, k, ta, tm, pa, mid, tol, depth + 1, out)
  subdivideCatmullRom(p0, p1, p2, p3, k, tm, tb, mid, pb, tol, depth + 1, out)
}

/** Параметры sagged(): провисший кабель между двумя точками. */
export interface SaggedOptions {
  /** Запас длины относительно прямого пролёта: 0,05 — кабель на 5 % длиннее (по умолчанию). Ноль — натянут. */
  slack?: number
  /**
   * Куда прогибается кабель. На орбите веса нет, и форму задаёт упругость и укладка, но провисший
   * кабель выглядит так же: цепная линия в плоскости пролёта и этого направления. По умолчанию −Y;
   * ортогонализуется к пролёту.
   */
  direction?: Vector3
  /** Допустимое отклонение ломаной от кривой, м; по умолчанию — из уровня детализации. */
  tolerance?: number
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
}

/**
 * Провисший кабель между двумя точками: цепная линия, длина которой на slack больше пролёта.
 * Возвращает ломаную (концы точно в a и b); трубу по ней строит tube() или cable().
 */
export function sagged(a: Vector3, b: Vector3, options: SaggedOptions = {}): Vector3[] {
  const span = new Vector3().subVectors(b, a)
  const L = span.length()
  if (!(L > EPS)) throw new Error('Концы провисающего кабеля совпадают')
  const slack = options.slack ?? 0.05
  if (!(slack >= 0) || slack > 1000) throw new Error('Запас длины провисающего кабеля должен лежать в пределах 0…1000')
  if (slack < 1e-9) return [a.clone(), b.clone()]
  const ex = span.divideScalar(L)
  const ey = options.direction ? options.direction.clone() : new Vector3(0, -1, 0)
  ey.addScaledVector(ex, -ey.dot(ex))
  if (ey.lengthSq() < 1e-12) perpendicularTo(ex, ey)
  ey.normalize()
  // Длина цепной линии с параметром c на пролёте L: 2c·sh(L/2c). Решаем sh(u)/u = 1 + slack, u = L/2c.
  const k = 1 + slack
  let lo = 0
  let hi = 1
  while (Math.sinh(hi) / hi < k) hi *= 2
  for (let it = 0; it < 200; it++) {
    const mid = (lo + hi) / 2
    if (mid <= 0 || Math.sinh(mid) / mid < k) lo = mid
    else hi = mid
  }
  const u = (lo + hi) / 2
  const c = L / (2 * u)
  const tol = options.tolerance ?? chordTolerance(options.lod ?? 0)
  // Поворот касательной на единицу пролёта не больше 1/c: число отрезков по наименьшему радиусу кривизны c.
  const segs = segmentsForTolerance(c, L / c, tol, 4, 4096)
  const out: Vector3[] = [a.clone()]
  const top = Math.cosh(u)
  for (let i = 1; i < segs; i++) {
    const x = (L * i) / segs
    const y = c * (top - Math.cosh((x - L / 2) / c))
    out.push(a.clone().addScaledVector(ex, x).addScaledVector(ey, y))
  }
  out.push(b.clone())
  return out
}

/** Параметры helix(): винтовая линия. */
export interface HelixOptions {
  /** Радиус винтовой линии, м. */
  radius: number
  /** Шаг — смещение вдоль оси X за один оборот, м. Отрицательный шаг — левая винтовая линия. */
  pitch: number
  /** Число оборотов (может быть дробным). */
  turns: number
  /** Начальный азимут, рад; отсчитывается от +Y к +Z, как в телах вращения. */
  phase?: number
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
}

/** Винтовая линия вокруг оси X, от x = 0: точка на азимуте φ — (шаг·φ/2π, r·cos φ, r·sin φ). */
export function helix(o: HelixOptions): Vector3[] {
  if (!(o.radius > 0)) throw new Error('Радиус винтовой линии должен быть положительным')
  if (!(o.turns > 0) || !Number.isFinite(o.turns)) throw new Error('Число оборотов винтовой линии должно быть положительным')
  if (!Number.isFinite(o.pitch)) throw new Error('Шаг винтовой линии должен быть числом')
  const phase = o.phase ?? 0
  const angle = TWO_PI * o.turns
  const segs = arcSegments(o.radius, angle, o.lod ?? 0, 3, 1 << 20)
  const out: Vector3[] = []
  for (let k = 0; k <= segs; k++) {
    const phi = (angle * k) / segs
    out.push(new Vector3((o.pitch * phi) / TWO_PI, o.radius * Math.cos(phi + phase), o.radius * Math.sin(phi + phase)))
  }
  return out
}

/** Упрощение ломаной (Дуглас — Пейкер): отклонение от исходной не больше tolerance. */
function simplifyPolyline(pts: readonly Vector3[], tolerance: number): Vector3[] {
  const n = pts.length
  if (n <= 2) return pts.map((p) => p.clone())
  const keep = new Uint8Array(n)
  keep[0] = 1
  keep[n - 1] = 1
  const stack: [number, number][] = [[0, n - 1]]
  while (stack.length > 0) {
    const [i0, i1] = stack.pop()!
    let worst = -1
    let worstDist = tolerance
    for (let i = i0 + 1; i < i1; i++) {
      const d = distanceToSegment(pts[i]!, pts[i0]!, pts[i1]!)
      if (d > worstDist) {
        worstDist = d
        worst = i
      }
    }
    if (worst >= 0) {
      keep[worst] = 1
      stack.push([i0, worst], [worst, i1])
    }
  }
  const out: Vector3[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]!.clone())
  return out
}

// ---------------------------------------------------------------------------------------------
// Генератор круглого сечения
// ---------------------------------------------------------------------------------------------

interface RoundSpec {
  radius: number
  /** 0 — сплошное сечение. */
  innerRadius: number
  segments: number
  closed: boolean
  capStart: boolean
  capEnd: boolean
  bevel: number
  /** Изломы круче этого угла получают раздельные нормали. */
  creaseAngle: number
  up: Vector3 | undefined
}

const NORMAL_SMOOTH = 0
const NORMAL_IN = 1
const NORMAL_OUT = 2

const trigCache = new Map<number, { cos: Float64Array; sin: Float64Array }>()

/** Косинусы и синусы углов 2πj/N, j = 0…N; последний угол точно совпадает с первым. */
function ringTrig(N: number): { cos: Float64Array; sin: Float64Array } {
  let t = trigCache.get(N)
  if (!t) {
    const cos = new Float64Array(N + 1)
    const sin = new Float64Array(N + 1)
    for (let j = 0; j < N; j++) {
      cos[j] = Math.cos((TWO_PI * j) / N)
      sin[j] = Math.sin((TWO_PI * j) / N)
    }
    cos[N] = cos[0]!
    sin[N] = sin[0]!
    t = { cos, sin }
    trigCache.set(N, t)
  }
  return t
}

/**
 * Круглая труба (сплошная или полая) вдоль ломаной.
 *
 * Поверхность — последовательность колец; соседние кольца соединяются четырёхугольниками в одном
 * и том же порядке обхода: наружная поверхность идёт от начала к концу, торец, канал — обратно,
 * второй торец. Нормаль при таком обходе смотрит наружу из материала на всех участках.
 */
function sweepRound(builder: MeshBuilder, path: readonly Vector3[], spec: RoundSpec, lod: Lod): void {
  const closed = spec.closed
  let pts = cleanPath(path, closed)
  if (pts.length < (closed ? 3 : 2)) {
    throw new Error(closed ? 'Замкнутый путь должен содержать не меньше трёх различных точек' : 'Путь должен содержать не меньше двух различных точек')
  }
  const R = spec.radius
  const Ri = spec.innerRadius
  const hollow = Ri > 0
  const N = Math.max(3, Math.round(spec.segments))
  const { cos, sin } = ringTrig(N)

  // Скругление кромок торцов: путь укорачивается на его величину, торец встаёт на прежний конец.
  let b = 0
  if (!closed && spec.bevel > 0 && (spec.capStart || spec.capEnd)) {
    const limit = hollow ? 0.45 * (R - Ri) : R
    b = Math.min(spec.bevel, limit, 0.25 * pathLength(pts))
    if (b > 1e-7) pts = trimPath(pts, spec.capStart ? b : 0, spec.capEnd ? b : 0)
    else b = 0
  }
  const f = transportFrames(pts, closed, spec.up)
  const n = pts.length
  // Кольца соседних точек должны расходиться и в худшем месте не ближе нескольких микрометров:
  // иначе внутренняя стенка изгиба вывернется или сожмётся в складку из вырожденных треугольников.
  const clearance = bendClearance(pts, closed, R)
  if (clearance.ratio <= 1 + 1e-4 || clearance.gap < 5e-6) {
    const k = clearance.ratio <= 1 + 1e-4 ? clearance.segment : clearance.gapSegment
    const a = pts[k]!
    const c = pts[(k + 1) % n]!
    const at = [(a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2].map((x) => x.toFixed(3)).join('; ')
    throw new Error(`Путь изогнут круче радиуса сечения ${R} м около точки (${at}): стенка с внутренней стороны изгиба вывернется`)
  }
  const segCount = closed ? n : n - 1
  const bStart = spec.capStart ? b : 0
  const bEnd = spec.capEnd ? b : 0
  const K = b > 0 ? arcSegments(b, HALF_PI, lod, 1) : 0
  const creaseCos = Math.cos(spec.creaseAngle)

  const sharp = new Uint8Array(n)
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    if (f.dirs[inSegment(f, i)]!.dot(f.dirs[outSegment(f, i)]!) < creaseCos) sharp[i] = 1
  }

  /** Кольцо в точке пути i: радиус rho, sign = +1 наружу, −1 к оси (канал). */
  const bodyRing = (i: number, rho: number, sign: number, mode: number, v: number): number => {
    const si = inSegment(f, i)
    const so = outSegment(f, i)
    const dIn = f.dirs[si]!
    const dOut = f.dirs[so]!
    _t.addVectors(dIn, dOut).normalize()
    const tx = _t.x
    const ty = _t.y
    const tz = _t.z
    const denom = dIn.x * tx + dIn.y * ty + dIn.z * tz
    const U = f.us[si]!
    const V = f.vs[si]!
    const Uo = f.us[so]!
    const Vo = f.vs[so]!
    const p = f.pts[i % n]!
    const base = builder.vertexCount
    for (let j = 0; j <= N; j++) {
      const c = cos[j]!
      const s = sin[j]!
      const ox = U.x * c + V.x * s
      const oy = U.y * c + V.y * s
      const oz = U.z * c + V.z * s
      const ot = ox * tx + oy * ty + oz * tz
      // Проекция вдоль входящего отрезка на биссекторную плоскость.
      const shift = (rho * ot) / denom
      let nx: number
      let ny: number
      let nz: number
      if (mode === NORMAL_SMOOTH) {
        nx = ox - tx * ot
        ny = oy - ty * ot
        nz = oz - tz * ot
        const len = Math.hypot(nx, ny, nz)
        nx /= len
        ny /= len
        nz /= len
      } else if (mode === NORMAL_IN) {
        nx = ox
        ny = oy
        nz = oz
      } else {
        nx = Uo.x * c + Vo.x * s
        ny = Uo.y * c + Vo.y * s
        nz = Uo.z * c + Vo.z * s
      }
      builder.vertex(
        p.x + rho * ox - dIn.x * shift,
        p.y + rho * oy - dIn.y * shift,
        p.z + rho * oz - dIn.z * shift,
        sign * nx,
        sign * ny,
        sign * nz,
        ((TWO_PI * j) / N) * rho,
        v,
      )
    }
    return base
  }

  /**
   * Кольцо у торца: смещение a вдоль пути от концевой точки, радиус rho, нормаль nA·T + nR·радиус.
   * planar — развёртка в плоскости торца (для плоских торцов).
   */
  const endRing = (atEnd: boolean, a: number, rho: number, nA: number, nR: number, planar: boolean, v: number, uRadius: number): number => {
    const k = atEnd ? segCount - 1 : 0
    const T = f.dirs[k]!
    const U = f.us[k]!
    const V = f.vs[k]!
    const P = f.pts[atEnd ? n - 1 : 0]!
    const base = builder.vertexCount
    for (let j = 0; j <= N; j++) {
      const c = cos[j]!
      const s = sin[j]!
      const ox = U.x * c + V.x * s
      const oy = U.y * c + V.y * s
      const oz = U.z * c + V.z * s
      builder.vertex(
        P.x + T.x * a + ox * rho,
        P.y + T.y * a + oy * rho,
        P.z + T.z * a + oz * rho,
        T.x * nA + ox * nR,
        T.y * nA + oy * nR,
        T.z * nA + oz * nR,
        planar ? rho * c : ((TWO_PI * j) / N) * uRadius,
        planar ? rho * s : v,
      )
    }
    return base
  }

  const endCenter = (atEnd: boolean, a: number, nA: number): number => {
    const k = atEnd ? segCount - 1 : 0
    const T = f.dirs[k]!
    const P = f.pts[atEnd ? n - 1 : 0]!
    return builder.vertex(P.x + T.x * a, P.y + T.y * a, P.z + T.z * a, T.x * nA, T.y * nA, T.z * nA, 0, 0)
  }

  /** Соединить кольца (ra раньше rb в порядке обхода). Кольцо нулевого радиуса даёт только треугольники. */
  const connect = (ra: number, rb: number, aPoint = false, bPoint = false): void => {
    for (let j = 0; j < N; j++) {
      if (!aPoint) builder.tri(ra + j, ra + j + 1, rb + j + 1)
      if (!bPoint) builder.tri(ra + j, rb + j + 1, rb + j)
    }
  }

  const fan = (center: number, ring: number, centerFirst: boolean): void => {
    for (let j = 0; j < N; j++) {
      if (centerFirst) builder.tri(center, ring + j + 1, ring + j)
      else builder.tri(ring + j, ring + j + 1, center)
    }
  }

  // Наружная поверхность (и канал) вдоль пути.
  const emitBody = (rho: number, sign: number): { inRing: Int32Array; outRing: Int32Array } => {
    const inRing = new Int32Array(n + 1)
    const outRing = new Int32Array(n + 1)
    for (let i = 0; i < n; i++) {
      const v = bStart + f.s[i]!
      if (sharp[i]) {
        if (!(closed && i === 0)) inRing[i] = bodyRing(i, rho, sign, NORMAL_IN, v)
        outRing[i] = bodyRing(i, rho, sign, NORMAL_OUT, v)
      } else {
        inRing[i] = outRing[i] = bodyRing(i, rho, sign, NORMAL_SMOOTH, v)
      }
    }
    if (closed) inRing[n] = bodyRing(0, rho, sign, sharp[0] ? NORMAL_IN : NORMAL_SMOOTH, f.length)
    return { inRing, outRing }
  }

  const outer = emitBody(R, 1)
  const last = closed ? n : n - 1
  for (let i = 0; i < last; i++) connect(outer.outRing[i]!, outer.inRing[i + 1]!)
  let bore: { inRing: Int32Array; outRing: Int32Array } | null = null
  if (hollow) {
    bore = emitBody(Ri, -1)
    for (let i = 0; i < last; i++) connect(bore.inRing[i + 1]!, bore.outRing[i]!)
  }
  if (closed) return

  const vEnd = bStart + f.length
  // Начальный торец.
  if (spec.capStart) {
    if (!hollow) {
      if (bStart > 0) {
        if (R - bStart > 1e-9) fan(endCenter(false, -bStart, -1), endRing(false, -bStart, R - bStart, -1, 0, true, 0, 0), true)
        let prev = -1
        let prevPoint = false
        for (let k = K; k >= 1; k--) {
          const psi = (HALF_PI * k) / K
          const rho = R - bStart + bStart * Math.cos(psi)
          const isPoint = rho < 1e-9
          const ring = endRing(false, -bStart * Math.sin(psi), rho, -Math.sin(psi), Math.cos(psi), false, bStart - bStart * psi, R)
          if (prev >= 0) connect(prev, ring, prevPoint, isPoint)
          prev = ring
          prevPoint = isPoint
        }
        connect(prev, outer.outRing[0]!, prevPoint, false)
      } else {
        fan(endCenter(false, 0, -1), endRing(false, 0, R, -1, 0, true, 0, 0), true)
      }
    } else {
      const boreStart = bore!.outRing[0]!
      if (bStart > 0) {
        let prev = boreStart
        for (let k = K - 1; k >= 0; k--) {
          const psi = (HALF_PI * k) / K
          const ring = endRing(false, -bStart * Math.cos(psi), Ri + bStart - bStart * Math.sin(psi), -Math.cos(psi), -Math.sin(psi), false, bStart - bStart * (HALF_PI - psi), Ri)
          connect(prev, ring)
          prev = ring
        }
        connect(endRing(false, -bStart, Ri + bStart, -1, 0, true, 0, 0), endRing(false, -bStart, R - bStart, -1, 0, true, 0, 0))
        prev = -1
        for (let k = K; k >= 1; k--) {
          const psi = (HALF_PI * k) / K
          const ring = endRing(false, -bStart * Math.sin(psi), R - bStart + bStart * Math.cos(psi), -Math.sin(psi), Math.cos(psi), false, bStart - bStart * psi, R)
          if (prev >= 0) connect(prev, ring)
          prev = ring
        }
        connect(prev, outer.outRing[0]!)
      } else {
        connect(endRing(false, 0, Ri, -1, 0, true, 0, 0), endRing(false, 0, R, -1, 0, true, 0, 0))
      }
    }
  }
  // Конечный торец.
  if (spec.capEnd) {
    const lastOuter = outer.inRing[n - 1]!
    if (!hollow) {
      if (bEnd > 0) {
        let prev = lastOuter
        let prevPoint = false
        for (let k = 1; k <= K; k++) {
          const psi = (HALF_PI * k) / K
          const rho = R - bEnd + bEnd * Math.cos(psi)
          const isPoint = rho < 1e-9
          const ring = endRing(true, bEnd * Math.sin(psi), rho, Math.sin(psi), Math.cos(psi), false, vEnd + bEnd * psi, R)
          connect(prev, ring, prevPoint, isPoint)
          prev = ring
          prevPoint = isPoint
        }
        if (R - bEnd > 1e-9) fan(endCenter(true, bEnd, 1), endRing(true, bEnd, R - bEnd, 1, 0, true, 0, 0), false)
      } else {
        fan(endCenter(true, 0, 1), endRing(true, 0, R, 1, 0, true, 0, 0), false)
      }
    } else {
      const boreEnd = bore!.inRing[n - 1]!
      if (bEnd > 0) {
        let prev = lastOuter
        for (let k = 1; k <= K; k++) {
          const psi = (HALF_PI * k) / K
          const ring = endRing(true, bEnd * Math.sin(psi), R - bEnd + bEnd * Math.cos(psi), Math.sin(psi), Math.cos(psi), false, vEnd + bEnd * psi, R)
          connect(prev, ring)
          prev = ring
        }
        connect(endRing(true, bEnd, R - bEnd, 1, 0, true, 0, 0), endRing(true, bEnd, Ri + bEnd, 1, 0, true, 0, 0))
        prev = -1
        for (let k = 0; k < K; k++) {
          const psi = (HALF_PI * k) / K
          const ring = endRing(true, bEnd * Math.cos(psi), Ri + bEnd - bEnd * Math.sin(psi), Math.cos(psi), -Math.sin(psi), false, vEnd + bEnd * (HALF_PI + psi), Ri)
          if (prev >= 0) connect(prev, ring)
          prev = ring
        }
        connect(prev, boreEnd)
      } else {
        connect(endRing(true, 0, R, 1, 0, true, 0, 0), endRing(true, 0, Ri, 1, 0, true, 0, 0))
      }
    }
  }
}

function checkRadius(radius: number, what = 'Радиус'): void {
  if (!(radius > 0) || !Number.isFinite(radius)) throw new Error(`${what}: нужно положительное число, получено ${radius}`)
}

// ---------------------------------------------------------------------------------------------
// Стержни и трубы
// ---------------------------------------------------------------------------------------------

/** Параметры strut(): прямой стержень или труба между двумя точками. */
export interface StrutOptions {
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
  /** Закрыть торец у точки a (по умолчанию да). */
  capStart?: boolean
  /** Закрыть торец у точки b (по умолчанию да). */
  capEnd?: boolean
  /** Радиус скругления кромок торцов, м (по умолчанию 0). Равный радиусу стержня даёт полусферический конец. */
  bevel?: number
  /** Число сегментов по окружности; по умолчанию выводится из радиуса и уровня детализации. */
  segments?: number
  /** Направление начала отсчёта угла сечения (положение шва развёртки). */
  up?: Vector3
}

/** Сплошной круглый стержень между точками a и b. */
export function strut(builder: MeshBuilder, a: Vector3, b: Vector3, radius: number, options: StrutOptions = {}): void {
  checkRadius(radius, 'Радиус стержня')
  if (a.distanceTo(b) <= EPS) throw new Error('Концы стержня совпадают')
  const lod = options.lod ?? 0
  const bevel = options.bevel ?? 0
  if (!(bevel >= 0)) throw new Error('Скругление кромок стержня не может быть отрицательным')
  sweepRound(
    builder,
    [a, b],
    {
      radius,
      innerRadius: 0,
      segments: options.segments ?? circleSegments(radius, lod),
      closed: false,
      capStart: options.capStart ?? true,
      capEnd: options.capEnd ?? true,
      bevel,
      creaseAngle: Math.PI,
      up: options.up,
    },
    lod,
  )
}

/** Параметры tube(): труба по ломаной со скруглёнными гибами. */
export interface PathTubeOptions {
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
  /**
   * Радиус изгиба по оси трубы в изломах пути, м. Ноль (по умолчанию) — излом срезан «на ус», как
   * у сварного угла. Не может быть меньше радиуса трубы; радиус меньше 1,05 радиуса трубы
   * увеличивается до этого значения (иначе внутренняя сторона изгиба сжимается в складку). Если
   * касательные изгиба не помещаются в половины соседних отрезков, радиус в этом изломе уменьшается
   * до помещающегося; если и он меньше 1,05 радиуса трубы — ошибка. Излом «на ус» на отрезке, короче
   * которого кольца соседних изломов сходятся внутри сечения, тоже даёт ошибку.
   */
  bendRadius?: number
  /** Радиус канала, м. Если задан, труба полая: канал виден с открытых концов, торец — кольцо. */
  innerRadius?: number
  /** Закрыть начальный торец (по умолчанию да). У полой трубы торец — кольцо, канал остаётся открытым. */
  capStart?: boolean
  /** Закрыть конечный торец (по умолчанию да). */
  capEnd?: boolean
  /** Путь замкнут в кольцо: последняя точка соединяется с первой, торцов нет. */
  closed?: boolean
  /**
   * Радиус скругления кромок торцов, м (по умолчанию 0,5 мм). Уменьшается, если не помещается:
   * у полой трубы — до 0,45 толщины стенки, у сплошной — до радиуса (полусферический конец).
   */
  bevel?: number
  /**
   * Изломы пути круче этого угла (рад) получают жёсткую кромку с раздельными нормалями.
   * По умолчанию 20° для пути без скруглений и π (все изломы гладкие), если задан bendRadius.
   */
  creaseAngle?: number
  /** Число сегментов по окружности; по умолчанию выводится из радиуса и уровня детализации. */
  segments?: number
  /** Направление начала отсчёта угла сечения в начале пути (положение шва развёртки). */
  up?: Vector3
}

/**
 * Труба круглого сечения вдоль ломаной: трубопровод, поручень, кабелепровод.
 * Изломы скругляются радиусом bendRadius, сечение переносится без закручивания.
 */
export function tube(builder: MeshBuilder, points: readonly Vector3[], radius: number, options: PathTubeOptions = {}): void {
  checkRadius(radius, 'Радиус трубы')
  const lod = options.lod ?? 0
  const inner = options.innerRadius ?? 0
  if (!(inner >= 0) || inner >= radius) throw new Error('Радиус канала должен быть неотрицательным и меньше наружного радиуса трубы')
  const bend = options.bendRadius ?? 0
  if (!(bend >= 0) || !Number.isFinite(bend)) throw new Error('Радиус изгиба трубы не может быть отрицательным')
  if (bend > 0 && bend < radius) {
    throw new Error(`Радиус изгиба ${bend} м меньше радиуса трубы ${radius} м: внутренняя сторона изгиба вывернется`)
  }
  const bevel = options.bevel ?? 0.0005
  if (!(bevel >= 0)) throw new Error('Скругление кромок торцов не может быть отрицательным')
  const closed = options.closed ?? false
  let path = cleanPath(points, closed)
  if (path.length < (closed ? 3 : 2)) {
    throw new Error(closed ? 'Замкнутая труба требует не меньше трёх различных точек' : 'Труба требует не меньше двух различных точек')
  }
  if (bend > 0) path = roundCorners(path, () => bend, closed, lod, radius)
  sweepRound(
    builder,
    path,
    {
      radius,
      innerRadius: inner,
      segments: options.segments ?? circleSegments(radius, lod),
      closed,
      capStart: options.capStart ?? true,
      capEnd: options.capEnd ?? true,
      bevel,
      creaseAngle: options.creaseAngle ?? (bend > 0 ? Math.PI : (20 * Math.PI) / 180),
      up: options.up,
    },
    lod,
  )
}

// ---------------------------------------------------------------------------------------------
// Кабели
// ---------------------------------------------------------------------------------------------

/** Параметры cable(): кабель по сплайну через опорные точки. */
export interface CableOptions {
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
  /** Кабель замкнут в кольцо. */
  closed?: boolean
  /** Показатель параметризации сплайна (по умолчанию 0,5 — центростремительный). */
  alpha?: number
  /** Закрыть торец в начале (по умолчанию да). */
  capStart?: boolean
  /** Закрыть торец в конце (по умолчанию да). */
  capEnd?: boolean
  /** Скругление кромок торцов, м (по умолчанию 0,3 мм). */
  bevel?: number
  /** Число сегментов по окружности; по умолчанию из допуска стрелки. */
  segments?: number
  /** Направление, задающее поворот сечения в начале (по умолчанию выбирается само). */
  up?: Vector3
}

/**
 * Кабель: гладкий сплайн Катмулла — Рома через опорные точки и круглая оболочка вдоль него.
 * Если на грубом уровне детализации ломаная сплайна изламывается круче радиуса кабеля, сплайн
 * разбивается мельче; если круче радиуса изогнута сама кривая (резкий поворот у близких точек), — ошибка.
 * Для уже готовой плотной ломаной (например, из sagged()) дешевле вызвать tube() с creaseAngle = π.
 */
export function cable(builder: MeshBuilder, points: readonly Vector3[], radius: number, options: CableOptions = {}): void {
  checkRadius(radius, 'Радиус кабеля')
  const lod = options.lod ?? 0
  const closed = options.closed ?? false
  const path = smoothPath(points, closed, options.alpha, lod, radius)
  sweepRound(
    builder,
    path,
    {
      radius,
      innerRadius: 0,
      segments: options.segments ?? circleSegments(radius, lod),
      closed,
      capStart: options.capStart ?? true,
      capEnd: options.capEnd ?? true,
      bevel: options.bevel ?? 0.0003,
      creaseAngle: Math.PI,
      up: options.up,
    },
    lod,
  )
}

/**
 * Плотная укладка кругов: каждый следующий (от большего к меньшему) касается двух уже уложенных
 * и стоит как можно ближе к центру. Результат центрирован по габаритам.
 */
function packCircles(radii: readonly number[], gap: number): [number, number][] {
  const n = radii.length
  const order = radii.map((r, i) => ({ r, i })).sort((p, q) => q.r - p.r || p.i - q.i)
  const pos: [number, number][] = new Array(n)
  const placed: number[] = []
  const rr = (i: number) => radii[i]! + gap / 2
  for (const { i } of order) {
    const r = rr(i)
    if (placed.length === 0) {
      pos[i] = [0, 0]
    } else if (placed.length === 1) {
      const j = placed[0]!
      pos[i] = [pos[j]![0] + rr(j) + r, pos[j]![1]]
    } else {
      let best: [number, number] | null = null
      let bestScore = Infinity
      for (let pj = 0; pj < placed.length; pj++) {
        for (let pk = pj + 1; pk < placed.length; pk++) {
          const j = placed[pj]!
          const k = placed[pk]!
          const [xj, yj] = pos[j]!
          const [xk, yk] = pos[k]!
          const dj = rr(j) + r
          const dk = rr(k) + r
          const dx = xk - xj
          const dy = yk - yj
          const d = Math.hypot(dx, dy)
          if (d > dj + dk || d < Math.abs(dj - dk) || d < 1e-12) continue
          const along = (dj * dj - dk * dk + d * d) / (2 * d)
          const h = Math.sqrt(Math.max(0, dj * dj - along * along))
          const mx = xj + (dx * along) / d
          const my = yj + (dy * along) / d
          for (const sgn of [1, -1]) {
            const cx = mx - (dy * h * sgn) / d
            const cy = my + (dx * h * sgn) / d
            let ok = true
            for (const m of placed) {
              if (Math.hypot(cx - pos[m]![0], cy - pos[m]![1]) < rr(m) + r - 1e-9) {
                ok = false
                break
              }
            }
            if (!ok) continue
            const score = Math.hypot(cx, cy) + r
            if (score < bestScore - 1e-12) {
              bestScore = score
              best = [cx, cy]
            }
          }
        }
      }
      if (best === null) {
        // Не нашлось места между парами (бывает при очень разных радиусах): ставим снаружи справа.
        let maxX = -Infinity
        for (const m of placed) maxX = Math.max(maxX, pos[m]![0] + rr(m))
        best = [maxX + r, 0]
      }
      pos[i] = best
    }
    placed.push(i)
  }
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, pos[i]![0] - radii[i]!)
    maxX = Math.max(maxX, pos[i]![0] + radii[i]!)
    minY = Math.min(minY, pos[i]![1] - radii[i]!)
    maxY = Math.max(maxY, pos[i]![1] + radii[i]!)
  }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  return pos.map(([x, y]) => [x - cx, y - cy] as [number, number])
}

/** Стяжки (бандажи) на жгуте. */
export interface CableTiesOptions {
  /** Шаг бандажей вдоль жгута, м. */
  spacing: number
  /** Ширина бандажа вдоль жгута, м (по умолчанию 8 мм). */
  width?: number
  /** Толщина бандажа, м (по умолчанию 1 мм). */
  thickness?: number
  /** Отступ крайних бандажей от концов жгута, м (по умолчанию — половина шага). */
  margin?: number
  /** Куда писать бандажи (другой материал); по умолчанию — тот же построитель, что и жилы. */
  builder?: MeshBuilder
}

/** Параметры cableBundle(): жгут из параллельных или свитых жил со стяжками. */
export interface CableBundleOptions {
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
  /** Жгут замкнут в кольцо. */
  closed?: boolean
  /** Показатель параметризации сплайна оси (по умолчанию 0,5). */
  alpha?: number
  /**
   * Повив: число полных оборотов жил вокруг оси жгута на метр длины (по умолчанию 0 — жилы параллельны).
   * У замкнутого жгута округляется до целого числа оборотов на всю длину.
   */
  twist?: number
  /** Зазор между соседними жилами, м (по умолчанию 0). */
  gap?: number
  /** Закрыть торцы жил в начале (по умолчанию да). */
  capStart?: boolean
  /** Закрыть торцы жил в конце (по умолчанию да). */
  capEnd?: boolean
  /** Скругление кромок торцов жил, м (по умолчанию 0,3 мм). */
  bevel?: number
  /** Направление, задающее ориентацию укладки жил в начале жгута. */
  up?: Vector3
  /** Бандажи поверх жгута. */
  ties?: CableTiesOptions
}

/** Результат cableBundle(): радиус и ось жгута, смещения жил — для хомутов и бандажей. */
export interface CableBundleResult {
  /** Радиус описанной окружности жгута (по жилам, без бандажей), м. */
  radius: number
  /** Центры жил в сечении относительно оси жгута, м: x — по оси U, y — по оси V начального сечения. */
  offsets: [number, number][]
  /** Ось жгута (сглаженная ломаная), м. */
  axis: Vector3[]
}

/**
 * Жгут из нескольких жил разного радиуса, плотно уложенных в сечении и, по желанию, свитых.
 * Ось жгута — сплайн через опорные точки; изгибы оси должны быть заметно положе радиуса жгута,
 * иначе внутренние жилы перегнутся.
 */
export function cableBundle(builder: MeshBuilder, points: readonly Vector3[], radii: readonly number[], options: CableBundleOptions = {}): CableBundleResult {
  if (radii.length === 0) throw new Error('В жгуте должна быть хотя бы одна жила')
  for (const r of radii) checkRadius(r, 'Радиус жилы')
  const lod = options.lod ?? 0
  const closed = options.closed ?? false
  const gap = options.gap ?? 0
  if (!(gap >= 0)) throw new Error('Зазор между жилами не может быть отрицательным')
  let twist = options.twist ?? 0
  if (!Number.isFinite(twist)) throw new Error('Повив жгута должен быть числом')
  const offsets = packCircles(radii, gap)
  let envelope = 0
  let maxOffset = 0
  for (let i = 0; i < radii.length; i++) {
    const d = Math.hypot(offsets[i]![0], offsets[i]![1])
    envelope = Math.max(envelope, d + radii[i]!)
    maxOffset = Math.max(maxOffset, d)
  }
  let axis = smoothPath(points, closed, options.alpha, lod, envelope)
  const axisLength = pathLength(axis, closed)
  if (closed && twist !== 0) twist = Math.round(twist * axisLength) / axisLength
  if (twist !== 0 && maxOffset > 0) {
    const perTurn = Math.max(8, circleSegments(maxOffset, lod))
    axis = densify(axis, 1 / (Math.abs(twist) * perTurn), closed)
  }
  const f = transportFrames(axis, closed, options.up)
  const t = new Vector3()
  const u = new Vector3()
  const v = new Vector3()
  const n = axis.length
  const frames: { t: Vector3; u: Vector3; v: Vector3 }[] = []
  for (let i = 0; i < n; i++) {
    vertexFrame(f, i, t, u, v)
    frames.push({ t: t.clone(), u: u.clone(), v: v.clone() })
  }
  for (let k = 0; k < radii.length; k++) {
    const [ox, oy] = offsets[k]!
    const rho = Math.hypot(ox, oy)
    const phi0 = Math.atan2(oy, ox)
    const strand: Vector3[] = []
    for (let i = 0; i < n; i++) {
      const fr = frames[i]!
      const phi = phi0 + TWO_PI * twist * f.s[i]!
      strand.push(
        axis[i]!.clone()
          .addScaledVector(fr.u, rho * Math.cos(phi))
          .addScaledVector(fr.v, rho * Math.sin(phi)),
      )
    }
    const r = radii[k]!
    sweepRound(
      builder,
      strand,
      {
        radius: r,
        innerRadius: 0,
        segments: circleSegments(r, lod),
        closed,
        capStart: options.capStart ?? true,
        capEnd: options.capEnd ?? true,
        bevel: options.bevel ?? 0.0003,
        creaseAngle: Math.PI,
        up: undefined,
      },
      lod,
    )
  }
  if (options.ties) {
    const ties = options.ties
    if (!(ties.spacing > 0)) throw new Error('Шаг бандажей должен быть положительным')
    const width = ties.width ?? 0.008
    const thickness = ties.thickness ?? 0.001
    if (!(width > 0) || !(thickness > 0)) throw new Error('Ширина и толщина бандажа должны быть положительными')
    const target = ties.builder ?? builder
    const inner = envelope + Math.min(0.0002, thickness * 0.2)
    const frames2 = framesAlong(axis, ties.spacing, { closed, margin: ties.margin ?? ties.spacing / 2 })
    const p = new Vector3()
    const x = new Vector3()
    for (const m of frames2) {
      p.setFromMatrixPosition(m)
      x.setFromMatrixColumn(m, 0)
      sweepRound(
        target,
        [p.clone().addScaledVector(x, -width / 2), p.clone().addScaledVector(x, width / 2)],
        {
          radius: inner + thickness,
          innerRadius: inner,
          segments: circleSegments(inner + thickness, lod),
          closed: false,
          capStart: true,
          capEnd: true,
          bevel: Math.min(thickness * 0.4, 0.0004),
          creaseAngle: Math.PI,
          up: undefined,
        },
        lod,
      )
    }
  }
  return { radius: envelope, offsets, axis }
}

/** Параметры coiledCable(): витой шнур. */
export interface CoiledCableOptions {
  /** Радиус витков по оси провода, м. */
  coilRadius: number
  /** Шаг витков вдоль оси, м; должен быть больше диаметра провода. */
  pitch: number
  /** Радиус провода, м. */
  wireRadius: number
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
  /** Показатель параметризации сплайна оси (по умолчанию 0,5). */
  alpha?: number
  /** Направление, задающее азимут начала спирали. */
  up?: Vector3
  /** Скругление кромок торцов провода, м (по умолчанию 0,3 мм). */
  bevel?: number
}

/** Витой шнур (как у телефонной трубки): провод, навитый спиралью вокруг оси — сплайна через точки. */
export function coiledCable(builder: MeshBuilder, points: readonly Vector3[], o: CoiledCableOptions): void {
  checkRadius(o.coilRadius, 'Радиус витков')
  checkRadius(o.wireRadius, 'Радиус провода')
  if (!(o.pitch > 2 * o.wireRadius)) throw new Error('Шаг витков должен быть больше диаметра провода, иначе витки пересекутся')
  if (!(o.coilRadius > o.wireRadius)) throw new Error('Радиус витков должен быть больше радиуса провода')
  const lod = o.lod ?? 0
  const axis0 = smoothPath(points, false, o.alpha, lod, o.coilRadius + o.wireRadius)
  // Виток — винтовая линия с радиусом кривизны rc = (r² + (шаг/2π)²)/r. Точек на виток столько, чтобы
  // ломаная не подходила к центру кривизны ближе середины между rc и радиусом провода.
  const c = o.pitch / TWO_PI
  const rc = (o.coilRadius * o.coilRadius + c * c) / o.coilRadius
  const perTurn = Math.max(6, circleSegments(o.coilRadius, lod), Math.ceil(Math.PI / Math.acos((rc + o.wireRadius) / (2 * rc)) - 1e-9))
  const axis = densify(axis0, o.pitch / perTurn, false)
  const f = transportFrames(axis, false, o.up)
  const t = new Vector3()
  const u = new Vector3()
  const v = new Vector3()
  const wire: Vector3[] = []
  for (let i = 0; i < axis.length; i++) {
    vertexFrame(f, i, t, u, v)
    const phi = (TWO_PI * f.s[i]!) / o.pitch
    wire.push(
      axis[i]!.clone()
        .addScaledVector(u, o.coilRadius * Math.cos(phi))
        .addScaledVector(v, o.coilRadius * Math.sin(phi)),
    )
  }
  sweepRound(
    builder,
    wire,
    {
      radius: o.wireRadius,
      innerRadius: 0,
      segments: circleSegments(o.wireRadius, lod),
      closed: false,
      capStart: true,
      capEnd: true,
      bevel: o.bevel ?? 0.0003,
      creaseAngle: Math.PI,
      up: undefined,
    },
    lod,
  )
}

// ---------------------------------------------------------------------------------------------
// Поручни и лестницы
// ---------------------------------------------------------------------------------------------

/** Параметры handrail(): поручень на стойках. */
export interface HandrailOptions {
  /** Трасса поручня: точки на поверхности крепления, над которыми идёт ось трубы, м. */
  points: readonly Vector3[]
  /** Радиус трубы, м (по умолчанию 0,014 — труба Ø28 мм, как у поручней для выхода). */
  radius?: number
  /** Радиус изгиба трубы в изломах трассы, м (по умолчанию 0,06). */
  bendRadius?: number
  /** Высота оси трубы над поверхностью крепления, м (по умолчанию 0,07). */
  standoffHeight?: number
  /** Наибольшее расстояние между опорами вдоль трубы, м (по умолчанию 0,5). */
  standoffSpacing?: number
  /** Радиус стойки, м (по умолчанию 0,006); меньше радиуса трубы. */
  standoffRadius?: number
  /** Радиус круглой пятки опоры, м (по умолчанию 0,016). */
  footRadius?: number
  /** Толщина пятки, м (по умолчанию 0,004). */
  footThickness?: number
  /**
   * Концы открытой трассы: 'bent' (по умолчанию) — труба загнута к поверхности и опирается на пятку,
   * как скоба; 'posts' — концы на стойках, торцы трубы скруглены.
   */
  ends?: 'bent' | 'posts'
  /** Радиус загиба концевых ножек, м (по умолчанию половина высоты стойки). */
  endBendRadius?: number
  /** Направление от поверхности крепления (по умолчанию +Y). */
  up?: Vector3
  /** Замкнутая трасса (кольцевой поручень, например вокруг люка): только стойки, концов нет. */
  closed?: boolean
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
}

/** Результат handrail(): отрезки захвата, пятки стоек и длина поручня. */
export interface HandrailResult {
  /** Отрезки оси трубы, за которые можно взяться, в той же системе координат, что и points. */
  grab: GrabSegment[]
  /** Центры пяток на поверхности крепления (для крепежа и столкновений). */
  feet: Vector3[]
  /** Длина захватываемой части поручня по оси, м. */
  length: number
}

/**
 * Поручень для выхода в открытый космос: белая труба Ø25–30 мм на высоте 60–80 мм над обшивкой,
 * на стойках с круглыми пятками. Возвращает отрезки для захвата руками (системе выхода).
 * Текущее преобразование построителя к возвращаемым координатам не применяется.
 */
export function handrail(builder: MeshBuilder, o: HandrailOptions): HandrailResult {
  const lod = o.lod ?? 0
  const R = o.radius ?? 0.014
  const bend = o.bendRadius ?? 0.06
  const h = o.standoffHeight ?? 0.07
  const spacing = o.standoffSpacing ?? 0.5
  const postR = o.standoffRadius ?? 0.006
  const footR = o.footRadius ?? 0.016
  const footT = o.footThickness ?? 0.004
  const closed = o.closed ?? false
  const ends = o.ends ?? 'bent'
  checkRadius(R, 'Радиус трубы поручня')
  checkRadius(postR, 'Радиус стойки')
  checkRadius(footR, 'Радиус пятки')
  checkRadius(footT, 'Толщина пятки')
  if (!(spacing > 0)) throw new Error('Шаг стоек поручня должен быть положительным')
  if (postR >= R) throw new Error('Стойка поручня должна быть тоньше трубы')
  if (footR < postR) throw new Error('Пятка не может быть меньше стойки')
  if (!(h - R > footT)) throw new Error('Высота поручня слишком мала: труба должна проходить над пяткой')
  if (bend > 0 && bend < R) throw new Error('Радиус изгиба поручня меньше радиуса трубы')
  const up = (o.up ?? new Vector3(0, 1, 0)).clone().normalize()
  const footprint = cleanPath(o.points, closed)
  if (footprint.length < (closed ? 3 : 2)) throw new Error('Трасса поручня должна содержать не меньше двух различных точек')
  const raised = footprint.map((p) => p.clone().addScaledVector(up, h))
  const rail = bend > 0 ? roundCorners(raised, () => bend, closed, lod, R) : raised
  const railLength = pathLength(rail, closed)
  const segments = circleSegments(R, lod)

  let grabFrom = 0
  let grabTo = railLength
  const supports: number[] = []
  if (closed) {
    sweepRound(builder, rail, { radius: R, innerRadius: 0, segments, closed: true, capStart: false, capEnd: false, bevel: 0, creaseAngle: Math.PI, up }, lod)
    const count = Math.max(3, Math.ceil(railLength / spacing - 1e-9))
    for (let k = 0; k < count; k++) supports.push((railLength * k) / count)
  } else if (ends === 'bent') {
    const legLength = h - footT / 2
    const rEnd = o.endBendRadius ?? legLength / 2
    if (rEnd < R) throw new Error('Радиус загиба ножек поручня меньше радиуса трубы')
    const full = [footprint[0]!.clone().addScaledVector(up, footT / 2), ...raised, footprint[footprint.length - 1]!.clone().addScaledVector(up, footT / 2)]
    const last = full.length - 2
    const path = roundCorners(full, (i) => (i === 1 || i === last ? rEnd : bend), false, lod, R)
    sweepRound(builder, path, { radius: R, innerRadius: 0, segments, closed: false, capStart: true, capEnd: true, bevel: 0, creaseAngle: Math.PI, up: undefined }, lod)
    // Захват — без загибов ножек: на длину касательной загиба от углов.
    const tangentAt = (corner: Vector3, legEnd: Vector3, next: Vector3): number => {
      _a.subVectors(corner, legEnd).normalize()
      _b.subVectors(next, corner).normalize()
      const turn = Math.acos(Math.max(-1, Math.min(1, _a.dot(_b))))
      const l1 = corner.distanceTo(legEnd)
      const l2 = corner.distanceTo(next)
      const r = Math.min(rEnd, (Math.min(l1, l2) * 0.5) / Math.tan(Math.max(turn, 1e-6) / 2))
      return r * Math.tan(turn / 2)
    }
    grabFrom = tangentAt(raised[0]!, full[0]!, raised[1] ?? full[full.length - 1]!)
    grabTo = railLength - tangentAt(raised[raised.length - 1]!, full[full.length - 1]!, raised[raised.length - 2] ?? full[0]!)
    const spans = Math.max(1, Math.ceil(railLength / spacing - 1e-9))
    for (let k = 1; k < spans; k++) supports.push((railLength * k) / spans)
  } else {
    const capBevel = R * 0.6
    sweepRound(builder, rail, { radius: R, innerRadius: 0, segments, closed: false, capStart: true, capEnd: true, bevel: capBevel, creaseAngle: Math.PI, up: undefined }, lod)
    const inset = Math.min(Math.max(1.5 * R, footR), railLength / 4)
    const span = railLength - 2 * inset
    const spans = Math.max(1, Math.ceil(span / spacing - 1e-9))
    for (let k = 0; k <= spans; k++) supports.push(inset + (span * k) / spans)
  }

  const feet: Vector3[] = []
  if (!closed && ends === 'bent') feet.push(footprint[0]!.clone(), footprint[footprint.length - 1]!.clone())
  const walker = new PathWalker(rail, closed)
  const top = new Vector3()
  for (const s of supports) {
    walker.at(s, top)
    const base = top.clone().addScaledVector(up, -h)
    feet.push(base)
    strut(builder, base.clone().addScaledVector(up, footT / 2), top, postR, { lod, capStart: true, capEnd: true })
  }
  const footBevel = Math.min(footT * 0.45, 0.0012)
  for (const base of feet) {
    sweepRound(
      builder,
      [base, base.clone().addScaledVector(up, footT)],
      { radius: footR, innerRadius: 0, segments: circleSegments(footR, lod), closed: false, capStart: true, capEnd: true, bevel: footBevel, creaseAngle: Math.PI, up: undefined },
      lod,
    )
  }

  // Отрезки для захвата: ось трубы без загибов ножек, упрощённая с допуском в четверть радиуса.
  const grabPath = closed ? [...rail, rail[0]!.clone()] : sliceByLength(rail, grabFrom, grabTo)
  const simple = simplifyPolyline(grabPath, R * 0.25)
  const grab: GrabSegment[] = []
  for (let i = 1; i < simple.length; i++) {
    const a = simple[i - 1]!
    const b = simple[i]!
    grab.push({ a: [a.x, a.y, a.z], b: [b.x, b.y, b.z], radius: R })
  }
  return { grab, feet, length: Math.max(0, grabTo - grabFrom) }
}

/** Участок открытой ломаной между длинами дуги s0 и s1. */
function sliceByLength(pts: readonly Vector3[], s0: number, s1: number): Vector3[] {
  const out: Vector3[] = []
  let s = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!
    const b = pts[i + 1]!
    const len = a.distanceTo(b)
    const e = s + len
    if (e >= s0 && s <= s1 && len > 0) {
      if (out.length === 0) out.push(a.clone().lerp(b, Math.max(0, (s0 - s) / len)))
      if (e <= s1) out.push(b.clone())
      else {
        out.push(a.clone().lerp(b, (s1 - s) / len))
        break
      }
    }
    s = e
  }
  return out
}

/** Параметры ladder(): лестница из двух тетив с перекладинами. */
export interface LadderOptions {
  /** Трасса средней линии лестницы на поверхности крепления, м. */
  points: readonly Vector3[]
  /** Расстояние между осями тетив, м (по умолчанию 0,3). */
  width?: number
  /** Шаг перекладин, м (по умолчанию 0,3). */
  rungSpacing?: number
  /** Радиус трубы тетив, м (по умолчанию 0,012). */
  railRadius?: number
  /** Радиус перекладин, м (по умолчанию 0,01). */
  rungRadius?: number
  /** Высота оси тетив над поверхностью, м (по умолчанию 0,07). */
  standoffHeight?: number
  /** Наибольшее расстояние между опорами тетив, м (по умолчанию 0,6). */
  standoffSpacing?: number
  /** Направление от поверхности (по умолчанию +Y). */
  up?: Vector3
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
}

/**
 * Лестница из двух поручней-тетив с перекладинами между ними. Трасса должна быть прямой или слабо
 * изогнутой (тетивы — сдвиг трассы в стороны). Возвращает отрезки захвата тетив и перекладин.
 */
export function ladder(builder: MeshBuilder, o: LadderOptions): HandrailResult {
  const lod = o.lod ?? 0
  const width = o.width ?? 0.3
  const spacing = o.rungSpacing ?? 0.3
  const railR = o.railRadius ?? 0.012
  const rungR = o.rungRadius ?? 0.01
  const h = o.standoffHeight ?? 0.07
  if (!(width > 4 * railR)) throw new Error('Ширина лестницы слишком мала для её тетив')
  if (!(spacing > 2 * rungR)) throw new Error('Шаг перекладин слишком мал')
  if (rungR > railR) throw new Error('Перекладина не может быть толще тетивы')
  const up = (o.up ?? new Vector3(0, 1, 0)).clone().normalize()
  const mid = cleanPath(o.points, false)
  if (mid.length < 2) throw new Error('Трасса лестницы должна содержать не меньше двух различных точек')
  const f = transportFrames(mid, false, up)
  const side = new Vector3()
  const t = new Vector3()
  const u = new Vector3()
  const v = new Vector3()
  const left: Vector3[] = []
  const right: Vector3[] = []
  for (let i = 0; i < mid.length; i++) {
    vertexFrame(f, i, t, u, v)
    side.crossVectors(t, up)
    if (side.lengthSq() < 1e-12) throw new Error('Трасса лестницы не может идти вдоль направления up')
    side.normalize()
    // Сдвиг в биссекторной плоскости, чтобы ширина на прямых участках была точной.
    const k = 1 / Math.max(0.2, Math.sqrt(1 - Math.pow(f.dirs[inSegment(f, i)]!.dot(side), 2)))
    left.push(mid[i]!.clone().addScaledVector(side, (width / 2) * k))
    right.push(mid[i]!.clone().addScaledVector(side, (-width / 2) * k))
  }
  const common = { radius: railR, bendRadius: railR * 4, standoffHeight: h, standoffSpacing: o.standoffSpacing ?? 0.6, up, lod }
  const a = handrail(builder, { ...common, points: left })
  const b = handrail(builder, { ...common, points: right })
  const grab = [...a.grab, ...b.grab]
  const leftRaised = left.map((p) => p.clone().addScaledVector(up, h))
  const rightRaised = right.map((p) => p.clone().addScaledVector(up, h))
  const wl = new PathWalker(leftRaised, false)
  const wr = new PathWalker(rightRaised, false)
  const margin = Math.max(spacing / 2, h)
  const span = Math.min(wl.length, wr.length) - 2 * margin
  const count = span > 0 ? Math.max(1, Math.round(span / spacing)) : 0
  const pa = new Vector3()
  const pb = new Vector3()
  for (let k = 0; k <= count; k++) {
    const frac = count === 0 ? 0.5 : (margin + (span * k) / count) / (span + 2 * margin)
    wl.at(wl.length * frac, pa)
    wr.at(wr.length * frac, pb)
    // Концы перекладины — на осях тетив: торцы спрятаны внутри труб (перекладина не толще тетивы).
    strut(builder, pa, pb, rungR, { lod })
    grab.push({ a: [pa.x, pa.y, pa.z], b: [pb.x, pb.y, pb.z], radius: rungR })
  }
  return { grab, feet: [...a.feet, ...b.feet], length: a.length + b.length }
}
