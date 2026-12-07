/**
 * Плоские детали и профили: контуры, плиты с отверстиями, карманами и скруглёнными кромками,
 * фланцы, перфорированные полосы, гофрированные листы, вафельные и изосеточные панели, гнутые
 * листовые детали (уголок-кронштейн), сечения прессованных и гнутых профилей и их вытягивание.
 *
 * Плоские детали лежат «на столе»: в плоскости XZ, толщина вдоль +Y (y от 0 до толщины) — так их
 * ставит на обшивку surfaceFrame() из src/craft/place.ts (местная ось Y — наружу). Точка контура
 * (x, y) переходит в (x, ·, −y): при взгляде сверху (с +Y) контур выглядит так же, как на бумаге,
 * и обход против часовой стрелки остаётся обходом против часовой стрелки.
 *
 * Контур — массив точек [x, y] без повтора первой точки в конце. Направление обхода может быть любым:
 * генераторы приводят наружный контур, отверстия и карманы к нужному обходу сами.
 *
 * Кромки скругляются четвертью окружности радиуса bevel (на крупном плане это фаска с плавно
 * повёрнутыми нормалями: она ловит блик, но не добавляет жёсткой линии). Скругление строится
 * смещёнными контурами (эквидистантами со срезом углов «на ус»); если смещение контура вырождается
 * или задевает соседний контур, у этого контура кромки остаются острыми.
 *
 * Сечения профилей (angleProfile и др.) — обычные Profile из profile.ts: замкнутый контур по часовой
 * стрелке, материал справа. Их вытягивает extrude() (вдоль X, с торцами) или sweep() (вдоль пути).
 */
import { Matrix4, ShapeUtils, Vector2, Vector3 } from 'three'
import { MeshBuilder } from './mesh'
import { type OutlineVertex, type Profile, type ProfilePoint, outline } from './profile'
import { type Lod, arcSegments, chordTolerance, circleSegments } from './tess'

const HALF_PI = Math.PI / 2
const TWO_PI = Math.PI * 2
/** Допуск совпадения точек контура, м. */
const TOUCH = 1e-9

// ---------------------------------------------------------------------------------------------
// Контуры
// ---------------------------------------------------------------------------------------------

/** Точка контура [x, y], м. */
export type ContourPoint = [number, number]
/** Замкнутый контур: точки без повтора первой в конце. */
export type Contour = ContourPoint[]
/** Контур только для чтения — так его принимают все генераторы. */
export type ContourLike = readonly (readonly [number, number])[]

function positive(value: number, what: string): void {
  if (!(value > 0) || !Number.isFinite(value)) throw new Error(`${what}: нужно положительное число, получено ${value}`)
}

/** Убрать совпадающие соседние точки и повтор первой точки в конце. */
function dedupe(c: Contour): Contour {
  const out: Contour = []
  for (const p of c) {
    const last = out[out.length - 1]
    if (!last || Math.abs(last[0] - p[0]) > 1e-12 || Math.abs(last[1] - p[1]) > 1e-12) out.push(p)
  }
  while (out.length > 1 && Math.abs(out[0]![0] - out[out.length - 1]![0]) <= 1e-12 && Math.abs(out[0]![1] - out[out.length - 1]![1]) <= 1e-12) out.pop()
  return out
}

/** Прямоугольник с центром в начале координат (обход против часовой стрелки). */
export function rectContour(width: number, height: number): Contour {
  positive(width, 'Ширина прямоугольника')
  positive(height, 'Высота прямоугольника')
  const w = width / 2
  const h = height / 2
  return [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ]
}

/** Прямоугольник со скруглёнными углами; радиус уменьшается до половины меньшей стороны. */
export function roundedRectContour(width: number, height: number, radius: number, lod: Lod = 0): Contour {
  positive(width, 'Ширина прямоугольника')
  positive(height, 'Высота прямоугольника')
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  if (r <= 0) return rectContour(width, height)
  const k = arcSegments(r, HALF_PI, lod, 1)
  const hw = width / 2 - r
  const hh = height / 2 - r
  const centers: ContourPoint[] = [
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
    [-hw, -hh],
  ]
  const out: Contour = []
  for (let c = 0; c < 4; c++) {
    const [cx, cy] = centers[c]!
    const a0 = -HALF_PI + c * HALF_PI
    for (let j = 0; j <= k; j++) {
      const a = a0 + (HALF_PI * j) / k
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
    }
  }
  return dedupe(out)
}

/** Окружность с центром в начале координат; число отрезков — из допуска прогиба, если не задано. */
export function circleContour(radius: number, lod: Lod = 0, segments?: number): Contour {
  positive(radius, 'Радиус окружности')
  const n = Math.max(3, Math.round(segments ?? circleSegments(radius, lod)))
  const out: Contour = []
  for (let i = 0; i < n; i++) {
    const a = (TWO_PI * i) / n
    out.push([radius * Math.cos(a), radius * Math.sin(a)])
  }
  return out
}

/** Паз (продолговатое отверстие) вдоль X: полная длина length, ширина width, концы — полуокружности. */
export function slotContour(length: number, width: number, lod: Lod = 0): Contour {
  positive(width, 'Ширина паза')
  if (!(length >= width)) throw new Error('Длина паза не может быть меньше его ширины')
  const r = width / 2
  const c = (length - width) / 2
  const k = Math.max(2, Math.ceil(circleSegments(r, lod) / 2))
  const out: Contour = []
  for (let j = 0; j <= k; j++) {
    const a = -HALF_PI + (Math.PI * j) / k
    out.push([c + r * Math.cos(a), r * Math.sin(a)])
  }
  for (let j = 0; j <= k; j++) {
    const a = HALF_PI + (Math.PI * j) / k
    out.push([-c + r * Math.cos(a), r * Math.sin(a)])
  }
  return dedupe(out)
}

/** Правильный многоугольник: радиус описанной окружности, первая вершина на угле phase (рад). */
export function ngonContour(sides: number, radius: number, phase = 0): Contour {
  if (!Number.isInteger(sides) || sides < 3) throw new Error('У многоугольника должно быть целое число сторон, не меньше трёх')
  positive(radius, 'Радиус многоугольника')
  const out: Contour = []
  for (let i = 0; i < sides; i++) {
    const a = phase + (TWO_PI * i) / sides
    out.push([radius * Math.cos(a), radius * Math.sin(a)])
  }
  return out
}

export interface ArcContourOptions {
  /** Внутренний радиус, м (0 — сектор круга). */
  innerRadius: number
  /** Наружный радиус, м. */
  outerRadius: number
  /** Начальный угол, рад (от +X к +Y). */
  startAngle: number
  /** Конечный угол, рад; больше начального не более чем на 2π. */
  endAngle: number
  /** Скруглить концы полуокружностями (дуговой паз); иначе концы — по радиусам (кольцевой сектор). */
  roundEnds?: boolean
  lod?: Lod
}

/** Кольцевой сектор или дуговой паз: облегчающие вырезы шпангоутов, регулировочные пазы. */
export function arcContour(o: ArcContourOptions): Contour {
  const lod = o.lod ?? 0
  positive(o.outerRadius, 'Наружный радиус дуги')
  if (!(o.innerRadius >= 0) || o.innerRadius >= o.outerRadius) throw new Error('Внутренний радиус дуги должен быть неотрицательным и меньше наружного')
  const span = o.endAngle - o.startAngle
  if (!(span > 0) || span >= TWO_PI) throw new Error('Конечный угол дуги должен быть больше начального менее чем на 2π')
  const round = o.roundEnds ?? false
  if (round && o.innerRadius <= 0) throw new Error('Дуговой паз со скруглёнными концами требует ненулевого внутреннего радиуса')
  const out: Contour = []
  const ko = arcSegments(o.outerRadius, span, lod, 1)
  for (let j = 0; j <= ko; j++) {
    const a = o.startAngle + (span * j) / ko
    out.push([o.outerRadius * Math.cos(a), o.outerRadius * Math.sin(a)])
  }
  const rm = (o.outerRadius + o.innerRadius) / 2
  const rr = (o.outerRadius - o.innerRadius) / 2
  const cap = (theta: number, from: number) => {
    const k = Math.max(2, Math.ceil(circleSegments(rr, lod) / 2))
    const mx = rm * Math.cos(theta)
    const my = rm * Math.sin(theta)
    for (let j = 1; j < k; j++) {
      const b = from + (Math.PI * j) / k
      out.push([mx + rr * Math.cos(b), my + rr * Math.sin(b)])
    }
  }
  if (round) cap(o.endAngle, o.endAngle)
  if (o.innerRadius > 0) {
    const ki = arcSegments(o.innerRadius, span, lod, 1)
    for (let j = 0; j <= ki; j++) {
      const a = o.endAngle - (span * j) / ki
      out.push([o.innerRadius * Math.cos(a), o.innerRadius * Math.sin(a)])
    }
  } else {
    out.push([0, 0])
  }
  if (round) cap(o.startAngle, o.startAngle + Math.PI)
  return dedupe(out)
}

/**
 * Скруглить все углы многоугольника радиусом radius (и выпуклые, и вогнутые). Радиус у каждого угла
 * уменьшается, если касательные не помещаются в половины соседних сторон.
 */
export function filletContour(contour: ContourLike, radius: number, lod: Lod = 0): Contour {
  if (!(radius >= 0)) throw new Error('Радиус скругления контура не может быть отрицательным')
  const p = toLoop(contour, 'Скругляемый контур')
  const n = p.length / 2
  const out: Contour = []
  for (let i = 0; i < n; i++) {
    const i0 = (i - 1 + n) % n
    const i2 = (i + 1) % n
    const x = p[2 * i]!
    const y = p[2 * i + 1]!
    let e1x = x - p[2 * i0]!
    let e1y = y - p[2 * i0 + 1]!
    let e2x = p[2 * i2]! - x
    let e2y = p[2 * i2 + 1]! - y
    const l1 = Math.hypot(e1x, e1y)
    const l2 = Math.hypot(e2x, e2y)
    e1x /= l1
    e1y /= l1
    e2x /= l2
    e2y /= l2
    const turn = Math.atan2(e1x * e2y - e1y * e2x, e1x * e2x + e1y * e2y)
    const r = Math.min(radius, (0.5 * Math.min(l1, l2)) / Math.tan(Math.abs(turn) / 2))
    if (Math.abs(turn) < 1e-9 || !(r > 1e-12) || Math.abs(turn) > Math.PI - 1e-6) {
      out.push([x, y])
      continue
    }
    const tl = r * Math.tan(Math.abs(turn) / 2)
    const sx = x - e1x * tl
    const sy = y - e1y * tl
    const side = turn > 0 ? 1 : -1
    const cx = sx - e1y * r * side
    const cy = sy + e1x * r * side
    const a0 = Math.atan2(sy - cy, sx - cx)
    const k = arcSegments(r, Math.abs(turn), lod, 1)
    for (let j = 0; j <= k; j++) {
      const a = a0 + (turn * j) / k
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
    }
  }
  return dedupe(out)
}

/** Сдвинуть контур. */
export function translateContour(contour: ContourLike, dx: number, dy: number): Contour {
  return contour.map((p) => [p[0] + dx, p[1] + dy] as ContourPoint)
}

/** Повернуть контур вокруг начала координат на угол angle (рад, от +X к +Y). */
export function rotateContour(contour: ContourLike, angle: number): Contour {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return contour.map((p) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c] as ContourPoint)
}

/** Площадь контура со знаком: положительна при обходе против часовой стрелки, м². */
export function contourArea(contour: ContourLike): number {
  let a = 0
  const n = contour.length
  for (let i = 0; i < n; i++) {
    const p = contour[i]!
    const q = contour[(i + 1) % n]!
    a += p[0] * q[1] - q[0] * p[1]
  }
  return a / 2
}

/**
 * Эквидистанта контура: каждая сторона сдвигается на distance наружу (отрицательное — внутрь),
 * углы срезаются «на ус». Возвращает null, если контур при этом вырождается (сторона меняет
 * направление, площадь меняет знак, «шпилька» в 180°). Надёжна для выпуклых и умеренно вогнутых контуров.
 */
export function offsetContour(contour: ContourLike, distance: number): Contour | null {
  if (!Number.isFinite(distance)) throw new Error('Смещение контура должно быть числом')
  const p = toLoop(contour, 'Смещаемый контур')
  const area = loopArea(p)
  const res = offsetLoopLeft(p, area > 0 ? -distance : distance)
  if (!res) return null
  const out: Contour = []
  for (let i = 0; i < res.length; i += 2) out.push([res[i]!, res[i + 1]!])
  return out
}

/** Точки на окружности: count отверстий под крепёж, первое — на угле phase (рад). */
export function boltCircle(count: number, radius: number, phase = 0): ContourPoint[] {
  if (!Number.isInteger(count) || count < 1) throw new Error('Число отверстий на окружности должно быть целым и положительным')
  positive(radius, 'Радиус окружности отверстий')
  const out: ContourPoint[] = []
  for (let i = 0; i < count; i++) {
    const a = phase + (TWO_PI * i) / count
    out.push([radius * Math.cos(a), radius * Math.sin(a)])
  }
  return out
}

/** Прямоугольная сетка nx × ny точек с шагами dx, dy, центрированная в начале координат (x меняется быстрее). */
export function gridPoints(nx: number, ny: number, dx: number, dy: number): ContourPoint[] {
  if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 1 || ny < 1) throw new Error('Размеры сетки должны быть целыми положительными числами')
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new Error('Шаги сетки должны быть числами')
  const out: ContourPoint[] = []
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out.push([(i - (nx - 1) / 2) * dx, (j - (ny - 1) / 2) * dy])
  return out
}

// ---------------------------------------------------------------------------------------------
// Внутренняя геометрия контуров (плоские массивы x0, y0, x1, y1, …)
// ---------------------------------------------------------------------------------------------

function toLoop(contour: ContourLike, what: string): Float64Array {
  const tmp: number[] = []
  for (const pt of contour) {
    const x = pt[0]
    const y = pt[1]
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`${what}: нечисловая координата`)
    const k = tmp.length
    if (k >= 2 && Math.abs(tmp[k - 2]! - x) <= 1e-12 && Math.abs(tmp[k - 1]! - y) <= 1e-12) continue
    tmp.push(x, y)
  }
  while (tmp.length >= 4 && Math.abs(tmp[0]! - tmp[tmp.length - 2]!) <= 1e-12 && Math.abs(tmp[1]! - tmp[tmp.length - 1]!) <= 1e-12) tmp.length -= 2
  if (tmp.length < 6) throw new Error(`${what}: нужно не меньше трёх различных точек`)
  return Float64Array.from(tmp)
}

function loopArea(p: Float64Array): number {
  let a = 0
  const n = p.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    a += p[2 * i]! * p[2 * j + 1]! - p[2 * j]! * p[2 * i + 1]!
  }
  return a / 2
}

function reverseLoop(p: Float64Array): Float64Array {
  const n = p.length / 2
  const out = new Float64Array(p.length)
  for (let i = 0; i < n; i++) {
    out[2 * i] = p[2 * (n - 1 - i)]!
    out[2 * i + 1] = p[2 * (n - 1 - i) + 1]!
  }
  return out
}

/** Обход против часовой стрелки (ccw = true) или по часовой. */
function oriented(p: Float64Array, ccw: boolean): Float64Array {
  return loopArea(p) > 0 === ccw ? p : reverseLoop(p)
}

/**
 * Сдвинуть каждую сторону влево (по ходу обхода) на d, углы — «на ус». null — контур выродился.
 * У контура, где материал слева (наружный против часовой, отверстие по часовой), d > 0 — в материал.
 */
function offsetLoopLeft(p: Float64Array, d: number): Float64Array | null {
  const n = p.length / 2
  if (d === 0) return p
  const out = new Float64Array(p.length)
  for (let i = 0; i < n; i++) {
    const i0 = (i - 1 + n) % n
    const i2 = (i + 1) % n
    const x = p[2 * i]!
    const y = p[2 * i + 1]!
    let e1x = x - p[2 * i0]!
    let e1y = y - p[2 * i0 + 1]!
    let e2x = p[2 * i2]! - x
    let e2y = p[2 * i2 + 1]! - y
    const l1 = Math.hypot(e1x, e1y)
    const l2 = Math.hypot(e2x, e2y)
    e1x /= l1
    e1y /= l1
    e2x /= l2
    e2y /= l2
    // Левые нормали сторон и вектор угла «на ус»: m·n1 = m·n2 = 1.
    const n1x = -e1y
    const n1y = e1x
    const n2x = -e2y
    const n2y = e2x
    const denom = 1 + n1x * n2x + n1y * n2y
    if (denom < 1e-6) return null
    out[2 * i] = x + (d * (n1x + n2x)) / denom
    out[2 * i + 1] = y + (d * (n1y + n2y)) / denom
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const ox = p[2 * j]! - p[2 * i]!
    const oy = p[2 * j + 1]! - p[2 * i + 1]!
    const nx = out[2 * j]! - out[2 * i]!
    const ny = out[2 * j + 1]! - out[2 * i + 1]!
    if (ox * nx + oy * ny <= 0) return null
  }
  const a0 = loopArea(p)
  const a1 = loopArea(out)
  if (a0 > 0 !== a1 > 0 || Math.abs(a1) < 1e-14) return null
  return out
}

/** Чётно-нечётное правило. */
function pointInLoop(x: number, y: number, p: Float64Array): boolean {
  const n = p.length / 2
  let inside = false
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[2 * i]!
    const yi = p[2 * i + 1]!
    const xj = p[2 * j]!
    const yj = p[2 * j + 1]!
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

function loopBox(p: Float64Array): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (let i = 0; i < p.length; i += 2) {
    b.x0 = Math.min(b.x0, p[i]!)
    b.x1 = Math.max(b.x1, p[i]!)
    b.y0 = Math.min(b.y0, p[i + 1]!)
    b.y1 = Math.max(b.y1, p[i + 1]!)
  }
  return b
}

function boxesOverlap(a: Box, b: Box, pad: number): boolean {
  return a.x0 <= b.x1 + pad && b.x0 <= a.x1 + pad && a.y0 <= b.y1 + pad && b.y0 <= a.y1 + pad
}

function pointSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const k = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
  return Math.hypot(px - ax - k * dx, py - ay - k * dy)
}

/** Отрезки пересекаются или сближаются ближе допуска. */
function segmentsTouch(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number, tol: number): boolean {
  if (Math.max(ax, bx) < Math.min(cx, dx) - tol || Math.max(cx, dx) < Math.min(ax, bx) - tol) return false
  if (Math.max(ay, by) < Math.min(cy, dy) - tol || Math.max(cy, dy) < Math.min(ay, by) - tol) return false
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx)
  const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx)
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true
  return (
    Math.min(
      pointSegmentDistance(ax, ay, cx, cy, dx, dy),
      pointSegmentDistance(bx, by, cx, cy, dx, dy),
      pointSegmentDistance(cx, cy, ax, ay, bx, by),
      pointSegmentDistance(dx, dy, ax, ay, bx, by),
    ) < tol
  )
}

/** Контуры пересекаются или касаются. */
function loopsTouch(a: Float64Array, b: Float64Array, ba: Box, bb: Box): boolean {
  if (!boxesOverlap(ba, bb, TOUCH)) return false
  const na = a.length / 2
  const nb = b.length / 2
  for (let i = 0; i < na; i++) {
    const i2 = (i + 1) % na
    const ax = a[2 * i]!
    const ay = a[2 * i + 1]!
    const bx = a[2 * i2]!
    const by = a[2 * i2 + 1]!
    if (Math.max(ax, bx) < bb.x0 - TOUCH || Math.min(ax, bx) > bb.x1 + TOUCH || Math.max(ay, by) < bb.y0 - TOUCH || Math.min(ay, by) > bb.y1 + TOUCH) continue
    for (let j = 0; j < nb; j++) {
      const j2 = (j + 1) % nb
      if (segmentsTouch(ax, ay, bx, by, b[2 * j]!, b[2 * j + 1]!, b[2 * j2]!, b[2 * j2 + 1]!, TOUCH)) return true
    }
  }
  return false
}

/** Контур пересекает сам себя (несмежные стороны сходятся ближе допуска). */
function loopSelfIntersects(p: Float64Array): boolean {
  const n = p.length / 2
  for (let i = 0; i < n; i++) {
    const i2 = (i + 1) % n
    const ax = p[2 * i]!
    const ay = p[2 * i + 1]!
    const bx = p[2 * i2]!
    const by = p[2 * i2 + 1]!
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const j2 = (j + 1) % n
      if (segmentsTouch(ax, ay, bx, by, p[2 * j]!, p[2 * j + 1]!, p[2 * j2]!, p[2 * j2 + 1]!, TOUCH)) return true
    }
  }
  return false
}

interface Triangulation {
  /** Координаты всех контуров подряд (наружный, затем отверстия): x0, y0, x1, y1, … */
  xy: Float64Array
  /** Тройки индексов вершин; все треугольники обходятся против часовой стрелки. */
  tris: number[]
}

/** Удвоенная площадь треугольника со знаком (положительна при обходе против часовой стрелки). */
function cross2(xy: Float64Array, a: number, b: number, c: number): number {
  const ax = xy[2 * a]!
  const ay = xy[2 * a + 1]!
  return (xy[2 * b]! - ax) * (xy[2 * c + 1]! - ay) - (xy[2 * b + 1]! - ay) * (xy[2 * c]! - ax)
}

/**
 * Триангуляция многоугольника с отверстиями (earcut из three.js) с двумя поправками.
 *  - Earcut выбрасывает точки, лежащие точно на прямой между соседями; такие точки возвращаются
 *    веером, иначе грань и стенка разошлись бы T-образным стыком и сетка перестала бы быть замкнутой.
 *  - Если три вершины разных контуров лежат на одной прямой (симметричные отверстия, совпавшие
 *    координаты), earcut может выдать треугольник нулевой площади. Он убирается: соседний треугольник
 *    за длинной стороной делится в средней вершине — сетка остаётся замкнутой.
 */
function triangulate(outer: Float64Array, holes: readonly Float64Array[]): Triangulation {
  const toV2 = (p: Float64Array) => {
    const out: Vector2[] = []
    for (let i = 0; i < p.length; i += 2) out.push(new Vector2(p[i]!, p[i + 1]!))
    return out
  }
  const faces = ShapeUtils.triangulateShape(toV2(outer), holes.map(toV2))
  const tris: number[] = []
  for (const f of faces) tris.push(f[0]!, f[1]!, f[2]!)
  const rings = [outer, ...holes]
  let total = 0
  for (const r of rings) total += r.length / 2
  const used = new Uint8Array(total)
  for (const t of tris) used[t] = 1
  let offset = 0
  for (const ring of rings) {
    const m = ring.length / 2
    for (let i = 0; i < m; i++) {
      const a = offset + i
      if (!used[a] || used[offset + ((i + 1) % m)]) continue
      const run: number[] = []
      let j = (i + 1) % m
      while (!used[offset + j] && run.length < m) {
        run.push(offset + j)
        j = (j + 1) % m
      }
      const b = offset + j
      for (let t = 0; t < tris.length; t += 3) {
        const v = [tris[t]!, tris[t + 1]!, tris[t + 2]!]
        for (let e = 0; e < 3; e++) {
          const p = v[e]!
          const q = v[(e + 1) % 3]!
          const c = v[(e + 2) % 3]!
          if ((p === a && q === b) || (p === b && q === a)) {
            const chain = p === a ? [a, ...run, b] : [b, ...run.slice().reverse(), a]
            const fan: number[] = []
            for (let k = 0; k < chain.length - 1; k++) fan.push(chain[k]!, chain[k + 1]!, c)
            tris.splice(t, 3, ...fan)
            for (const r of run) used[r] = 1
            t = tris.length
            break
          }
        }
      }
    }
    offset += m
  }
  const xy = new Float64Array(2 * total)
  offset = 0
  for (const ring of rings) {
    xy.set(ring, offset)
    offset += ring.length
  }
  // Earcut выдаёт треугольники одного обхода; приводим их к обходу против часовой стрелки.
  let sum = 0
  for (let t = 0; t < tris.length; t += 3) sum += cross2(xy, tris[t]!, tris[t + 1]!, tris[t + 2]!)
  if (sum < 0) {
    for (let t = 0; t < tris.length; t += 3) {
      const b = tris[t + 1]!
      tris[t + 1] = tris[t + 2]!
      tris[t + 2] = b
    }
  }
  repairSlivers(tris, xy)
  repairTJunctions(tris, xy)
  return { xy, tris }
}

/**
 * Убрать T-образные стыки: если на стороне треугольника лежит чужая вершина (у отверстий, стороны
 * которых лежат на одной прямой, earcut иногда проводит одну длинную сторону поверх нескольких
 * коротких), треугольник делится веером в этих вершинах.
 */
function repairTJunctions(tris: number[], xy: Float64Array): void {
  const n = xy.length / 2
  const box = loopBox(xy)
  const size = Math.max(box.x1 - box.x0, box.y1 - box.y0, 1e-9)
  const tol = 1e-9 * Math.max(1, size)
  // Равномерная сетка вершин.
  const cells = Math.max(1, Math.min(1024, Math.ceil(Math.sqrt(n) / 2)))
  const cellSize = size / cells
  const grid = new Map<number, number[]>()
  const cellOf = (x: number, y: number): [number, number] => [
    Math.min(cells - 1, Math.max(0, Math.floor((x - box.x0) / cellSize))),
    Math.min(cells - 1, Math.max(0, Math.floor((y - box.y0) / cellSize))),
  ]
  for (let i = 0; i < n; i++) {
    const [cx, cy] = cellOf(xy[2 * i]!, xy[2 * i + 1]!)
    const key = cx + cy * cells
    const list = grid.get(key)
    if (list) list.push(i)
    else grid.set(key, [i])
  }
  const found: { v: number; s: number }[] = []
  for (let t = 0; t < tris.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = tris[t + e]!
      const b = tris[t + ((e + 1) % 3)]!
      const c = tris[t + ((e + 2) % 3)]!
      const ax = xy[2 * a]!
      const ay = xy[2 * a + 1]!
      const dx = xy[2 * b]! - ax
      const dy = xy[2 * b + 1]! - ay
      const len2 = dx * dx + dy * dy
      if (len2 === 0) continue
      const len = Math.sqrt(len2)
      const [c0x, c0y] = cellOf(Math.min(ax, ax + dx) - tol, Math.min(ay, ay + dy) - tol)
      const [c1x, c1y] = cellOf(Math.max(ax, ax + dx) + tol, Math.max(ay, ay + dy) + tol)
      found.length = 0
      for (let gy = c0y; gy <= c1y; gy++) {
        for (let gx = c0x; gx <= c1x; gx++) {
          const list = grid.get(gx + gy * cells)
          if (!list) continue
          for (const v of list) {
            if (v === a || v === b || v === c) continue
            const px = xy[2 * v]! - ax
            const py = xy[2 * v + 1]! - ay
            const along = (px * dx + py * dy) / len
            if (along <= tol || along >= len - tol) continue
            if (Math.abs(px * dy - py * dx) / len > tol) continue
            found.push({ v, s: along })
          }
        }
      }
      if (found.length === 0) continue
      found.sort((p, q) => p.s - q.s)
      const chain = [a, ...found.map((f) => f.v), b]
      tris[t] = chain[0]!
      tris[t + 1] = chain[1]!
      tris[t + 2] = c
      for (let k = 1; k < chain.length - 1; k++) tris.push(chain[k]!, chain[k + 1]!, c)
      // Треугольник заменён: проверяем его заново с первой стороны.
      e = -1
    }
  }
}

/** Убрать треугольники нулевой высоты делением соседа за их длинной стороной. */
function repairSlivers(tris: number[], xy: Float64Array): void {
  const box = loopBox(xy)
  const minHeight = 1e-7 * Math.max(box.x1 - box.x0, box.y1 - box.y0, 1)
  for (let pass = 0; pass < 8; pass++) {
    let changed = false
    for (let t = 0; t < tris.length; t += 3) {
      const v0 = tris[t]!
      const v1 = tris[t + 1]!
      const v2 = tris[t + 2]!
      const l0 = (xy[2 * v1]! - xy[2 * v0]!) ** 2 + (xy[2 * v1 + 1]! - xy[2 * v0 + 1]!) ** 2
      const l1 = (xy[2 * v2]! - xy[2 * v1]!) ** 2 + (xy[2 * v2 + 1]! - xy[2 * v1 + 1]!) ** 2
      const l2 = (xy[2 * v0]! - xy[2 * v2]!) ** 2 + (xy[2 * v0 + 1]! - xy[2 * v2 + 1]!) ** 2
      const longest = Math.max(l0, l1, l2)
      const area2 = cross2(xy, v0, v1, v2)
      if (longest === 0 || area2 * area2 > minHeight * minHeight * longest) continue
      // Длинная сторона p→q, средняя вершина r.
      const k = longest === l0 ? 0 : longest === l1 ? 1 : 2
      const p = tris[t + k]!
      const q = tris[t + ((k + 1) % 3)]!
      const r = tris[t + ((k + 2) % 3)]!
      for (let u = 0; u < tris.length; u += 3) {
        if (u === t) continue
        let s = -1
        for (let e = 0; e < 3; e++) {
          if (tris[u + e] === q && tris[u + ((e + 1) % 3)] === p) s = tris[u + ((e + 2) % 3)]!
        }
        if (s < 0) continue
        tris[t] = q
        tris[t + 1] = r
        tris[t + 2] = s
        tris[u] = r
        tris[u + 1] = p
        tris[u + 2] = s
        changed = true
        break
      }
    }
    if (!changed) break
  }
}

// ---------------------------------------------------------------------------------------------
// Плита: стенки, скругления кромок, грани
// ---------------------------------------------------------------------------------------------

const LOOP_OUTER = 0
const LOOP_HOLE = 1
const LOOP_POCKET = 2

interface SlabLoop {
  /** Контур; материал слева по ходу обхода. */
  pts: Float64Array
  kind: number
  /** Скругление верхней и нижней кромок, м (0 — острые). */
  bevel: number
  /** Глубина кармана, м. */
  depth: number
  /** Скругление между стенкой и дном кармана, м. */
  floor: number
}

interface Row {
  /** Смещение контура в материал, м. */
  d: number
  h: number
  /** Нормаль: горизонтальная составляющая (вдоль наружной нормали стенки) и вертикальная. */
  nh: number
  nv: number
}

function edgeRows(L: SlabLoop, t: number, lod: Lod): Row[] {
  const rows: Row[] = []
  const b = L.bevel
  const K = b > 0 ? arcSegments(b, HALF_PI, lod, 1) : 0
  if (L.kind === LOOP_POCKET) {
    const f = L.floor
    const bottom = t - L.depth
    if (f > 0) {
      const Kf = arcSegments(f, HALF_PI, lod, 1)
      for (let k = 0; k <= Kf; k++) {
        const psi = (HALF_PI * k) / Kf
        rows.push({ d: -f + f * Math.sin(psi), h: bottom + f - f * Math.cos(psi), nh: Math.sin(psi), nv: Math.cos(psi) })
      }
    } else {
      rows.push({ d: 0, h: bottom, nh: 1, nv: 0 })
    }
  } else if (b > 0) {
    for (let k = 0; k <= K; k++) {
      const psi = (HALF_PI * k) / K
      rows.push({ d: b - b * Math.sin(psi), h: b - b * Math.cos(psi), nh: Math.sin(psi), nv: -Math.cos(psi) })
    }
  } else {
    rows.push({ d: 0, h: 0, nh: 1, nv: 0 })
  }
  if (b > 0) {
    for (let k = 0; k <= K; k++) {
      const psi = (HALF_PI * k) / K
      rows.push({ d: b - b * Math.cos(psi), h: t - b + b * Math.sin(psi), nh: Math.cos(psi), nv: Math.sin(psi) })
    }
  } else {
    rows.push({ d: 0, h: t, nh: 1, nv: 0 })
  }
  return rows
}

/**
 * Многоугольник грани, разрезанный вертикальными линиями x = cuts[j] (для гнутых деталей: грань
 * в зоне гиба должна состоять из полос). Линии разреза проходят через вершины контура.
 */
function splitAtCuts(loop: Float64Array, holes: readonly Float64Array[], cuts: readonly number[]): { outer: Float64Array; holes: Float64Array[] }[] {
  const n = loop.length / 2
  const regions: { outer: Float64Array; holes: Float64Array[] }[] = []
  const eps = 1e-9
  const holeBoxes = holes.map(loopBox)
  const assigned = new Uint8Array(holes.length)
  for (let j = 0; j <= cuts.length; j++) {
    const lo = j === 0 ? -Infinity : cuts[j - 1]!
    const hi = j === cuts.length ? Infinity : cuts[j]!
    const inside = (i: number) => loop[2 * i]! >= lo - eps && loop[2 * i]! <= hi + eps
    let start = -1
    for (let i = 0; i < n; i++) {
      if (inside(i) && !inside((i - 1 + n) % n)) {
        start = i
        break
      }
    }
    const pts: number[] = []
    if (start < 0) {
      if (!inside(0)) continue
      start = 0
    }
    for (let k = 0; k < n; k++) {
      const i = (start + k) % n
      if (inside(i)) pts.push(loop[2 * i]!, loop[2 * i + 1]!)
    }
    if (pts.length < 6) continue
    const regionHoles: Float64Array[] = []
    for (let h = 0; h < holes.length; h++) {
      const bx = holeBoxes[h]!
      if (bx.x0 >= lo && bx.x1 <= hi) {
        regionHoles.push(holes[h]!)
        assigned[h] = 1
      }
    }
    regions.push({ outer: Float64Array.from(pts), holes: regionHoles })
  }
  for (let h = 0; h < holes.length; h++) if (!assigned[h]) throw new Error('Отверстие заходит на зону гиба')
  return regions
}

function emitFace(builder: MeshBuilder, outer: Float64Array, holes: readonly Float64Array[], h: number, up: boolean, cuts: readonly number[] | null): void {
  const regions = cuts && cuts.length > 0 ? splitAtCuts(outer, holes, cuts) : [{ outer, holes: [...holes] }]
  const ny = up ? 1 : -1
  for (const reg of regions) {
    const { xy, tris } = triangulate(reg.outer, reg.holes)
    const base = builder.vertexCount
    for (let i = 0; i < xy.length; i += 2) builder.vertex(xy[i]!, h, -xy[i + 1]!, 0, ny, 0, xy[i]!, xy[i + 1]!)
    emitTris(builder, base, tris, up)
  }
}

/** Треугольники триангуляции (против часовой стрелки в плане) — как есть или с обратным обходом. */
function emitTris(builder: MeshBuilder, base: number, tris: readonly number[], ccw: boolean): void {
  for (let k = 0; k < tris.length; k += 3) {
    if (ccw) builder.tri(base + tris[k]!, base + tris[k + 1]!, base + tris[k + 2]!)
    else builder.tri(base + tris[k]!, base + tris[k + 2]!, base + tris[k + 1]!)
  }
}

/**
 * Плита из контуров: стенки, скругления кромок, верхняя и нижняя грани, карманы с дном.
 * loops[0] — наружный контур. Все контуры уже проверены: не пересекаются, отверстия внутри.
 */
function buildSlab(builder: MeshBuilder, loops: SlabLoop[], t: number, lod: Lod, smoothAngle: number, cuts: readonly number[] | null): void {
  // 1. Контуры граней (смещённые на скругление); при вырождении — острые кромки.
  const face: Float64Array[] = []
  const floor: Float64Array[] = []
  for (const L of loops) {
    let f = L.bevel > 0 ? offsetLoopLeft(L.pts, L.bevel) : L.pts
    if (f === null || (f !== L.pts && loopSelfIntersects(f))) {
      L.bevel = 0
      f = L.pts
    }
    face.push(f)
    let fl = L.pts
    if (L.kind === LOOP_POCKET && L.floor > 0) {
      const g = offsetLoopLeft(L.pts, -L.floor)
      if (g === null || loopSelfIntersects(g)) L.floor = 0
      else fl = g
    }
    floor.push(fl)
  }
  // 2. Смещённые контуры не должны задевать друг друга; конфликтующие остаются острыми.
  const boxes = face.map(loopBox)
  for (let iter = 0; iter <= loops.length; iter++) {
    let changed = false
    for (let i = 0; i < loops.length; i++) {
      for (let j = i + 1; j < loops.length; j++) {
        if (loops[i]!.bevel === 0 && loops[j]!.bevel === 0) continue
        if (!loopsTouch(face[i]!, face[j]!, boxes[i]!, boxes[j]!)) continue
        for (const k of [i, j]) {
          loops[k]!.bevel = 0
          face[k] = loops[k]!.pts
          boxes[k] = loopBox(face[k]!)
        }
        changed = true
      }
    }
    if (!changed) break
  }

  // 3. Стенки и скругления кромок.
  const cosSmooth = Math.cos(smoothAngle)
  for (const L of loops) {
    const rows = edgeRows(L, t, lod)
    const offs: Float64Array[] = []
    for (const row of rows) offs.push(row.d === 0 ? L.pts : (offsetLoopLeft(L.pts, row.d) ?? L.pts))
    const p = L.pts
    const n = p.length / 2
    // Наружные нормали сторон (справа по ходу обхода) и длины.
    const enx = new Float64Array(n)
    const eny = new Float64Array(n)
    const elen = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const dx = p[2 * j]! - p[2 * i]!
      const dy = p[2 * j + 1]! - p[2 * i + 1]!
      const len = Math.hypot(dx, dy)
      elen[i] = len
      enx[i] = dy / len
      eny[i] = -dx / len
    }
    const sharpAt = (i: number) => {
      const k = (i - 1 + n) % n
      return enx[k]! * enx[i]! + eny[k]! * eny[i]! < cosSmooth
    }
    const column = (i: number, nx: number, ny: number, u: number): number => {
      const base = builder.vertexCount
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r]!
        const o = offs[r]!
        builder.vertex(o[2 * i]!, row.h, -o[2 * i + 1]!, row.nh * nx, row.nv, -row.nh * ny, u, row.h)
      }
      return base
    }
    const avg = (i: number): [number, number] => {
      const k = (i - 1 + n) % n
      const x = enx[k]! + enx[i]!
      const y = eny[k]! + eny[i]!
      const len = Math.hypot(x, y)
      return [x / len, y / len]
    }
    const link = (a: number, b: number) => {
      for (let r = 0; r < rows.length - 1; r++) builder.quad(a + r, b + r, b + r + 1, a + r + 1)
    }
    const sharp0 = sharpAt(0)
    const n0 = sharp0 ? ([enx[0]!, eny[0]!] as [number, number]) : avg(0)
    let prev = column(0, n0[0], n0[1], 0)
    let u = 0
    for (let i = 1; i < n; i++) {
      u += elen[i - 1]!
      if (sharpAt(i)) {
        link(prev, column(i, enx[i - 1]!, eny[i - 1]!, u))
        prev = column(i, enx[i]!, eny[i]!, u)
      } else {
        const [ax, ay] = avg(i)
        const c = column(i, ax, ay, u)
        link(prev, c)
        prev = c
      }
    }
    u += elen[n - 1]!
    const nClose = sharp0 ? ([enx[n - 1]!, eny[n - 1]!] as [number, number]) : n0
    link(prev, column(0, nClose[0], nClose[1], u))
  }

  // 4. Грани: верхняя (с отверстиями и карманами), нижняя (с отверстиями), днища карманов.
  const topHoles: Float64Array[] = []
  const bottomHoles: Float64Array[] = []
  for (let i = 1; i < loops.length; i++) {
    topHoles.push(face[i]!)
    if (loops[i]!.kind === LOOP_HOLE) bottomHoles.push(face[i]!)
  }
  emitFace(builder, face[0]!, topHoles, t, true, cuts)
  emitFace(builder, face[0]!, bottomHoles, 0, false, cuts)
  for (let i = 1; i < loops.length; i++) {
    const L = loops[i]!
    if (L.kind !== LOOP_POCKET) continue
    emitFace(builder, reverseLoop(floor[i]!), [], t - L.depth, true, null)
  }
}

/** Проверка набора контуров плиты; возвращает их в нужном обходе (материал слева). */
function prepareLoops(outer: ContourLike, holes: readonly ContourLike[], pockets: readonly ContourLike[]): { outer: Float64Array; holes: Float64Array[]; pockets: Float64Array[] } {
  const o = oriented(toLoop(outer, 'Наружный контур'), true)
  if (Math.abs(loopArea(o)) < 1e-14) throw new Error('Наружный контур вырожден (нулевая площадь)')
  if (loopSelfIntersects(o)) throw new Error('Наружный контур пересекает сам себя')
  const inner: { p: Float64Array; what: string }[] = []
  holes.forEach((h, i) => inner.push({ p: oriented(toLoop(h, `Отверстие ${i}`), false), what: `Отверстие ${i}` }))
  pockets.forEach((h, i) => inner.push({ p: oriented(toLoop(h, `Карман ${i}`), false), what: `Карман ${i}` }))
  const ob = loopBox(o)
  const boxes = inner.map((x) => loopBox(x.p))
  for (let i = 0; i < inner.length; i++) {
    const { p, what } = inner[i]!
    if (Math.abs(loopArea(p)) < 1e-14) throw new Error(`${what}: вырожденный контур`)
    if (loopSelfIntersects(p)) throw new Error(`${what}: контур пересекает сам себя`)
    if (!pointInLoop(p[0]!, p[1]!, o) || loopsTouch(o, p, ob, boxes[i]!)) throw new Error(`${what} выходит за наружный контур или касается его`)
  }
  for (let i = 0; i < inner.length; i++) {
    for (let j = i + 1; j < inner.length; j++) {
      const a = inner[i]!
      const b = inner[j]!
      if (!boxesOverlap(boxes[i]!, boxes[j]!, TOUCH)) continue
      if (loopsTouch(a.p, b.p, boxes[i]!, boxes[j]!) || pointInLoop(a.p[0]!, a.p[1]!, b.p) || pointInLoop(b.p[0]!, b.p[1]!, a.p)) {
        throw new Error(`${a.what} и ${b.what.toLowerCase()} пересекаются или вложены друг в друга`)
      }
    }
  }
  return {
    outer: o,
    holes: inner.slice(0, holes.length).map((x) => x.p),
    pockets: inner.slice(holes.length).map((x) => x.p),
  }
}

const DEFAULT_SMOOTH_ANGLE = (50 * Math.PI) / 180

function defaultBevel(thickness: number): number {
  return Math.min(0.0005, 0.2 * thickness)
}

export interface PlatePocket {
  /** Контур кармана в плане (любой обход). */
  contour: ContourLike
  /** Глубина от верхней грани, м; меньше толщины плиты. */
  depth: number
  /** Радиус скругления между стенкой и дном кармана (радиус фрезы), м; по умолчанию 0. */
  floorRadius?: number
}

export interface PlateOptions {
  /** Наружный контур (любой обход). */
  contour: ContourLike
  /** Сквозные отверстия. */
  holes?: readonly ContourLike[]
  /** Глухие карманы с верхней стороны (фрезеровка). */
  pockets?: readonly PlatePocket[]
  /** Толщина, м; плита занимает y от 0 до thickness. */
  thickness: number
  /** Радиус скругления всех кромок верхней и нижней граней, м (по умолчанию 0,5 мм, не больше 0,45 толщины). */
  bevel?: number
  /**
   * Стыки сторон контура положе этого угла (рад) сглаживаются (нормали усредняются) — так многоугольник,
   * приближающий окружность, выглядит круглым. Круче — жёсткое ребро. По умолчанию 50°.
   */
  smoothAngle?: number
  lod?: Lod
}

/**
 * Плита: призма по контуру с отверстиями и карманами, все кромки скруглены. Лежит в плоскости XZ,
 * y от 0 до thickness. Развёртка в метрах: на гранях — координаты контура, на стенках — длина по
 * контуру и высота.
 */
export function plate(builder: MeshBuilder, o: PlateOptions): void {
  positive(o.thickness, 'Толщина плиты')
  const lod = o.lod ?? 0
  const bevel = o.bevel ?? defaultBevel(o.thickness)
  if (!(bevel >= 0)) throw new Error('Скругление кромок плиты не может быть отрицательным')
  const pockets = o.pockets ?? []
  for (const [i, pk] of pockets.entries()) {
    if (!(pk.depth > 0) || pk.depth >= o.thickness) throw new Error(`Карман ${i}: глубина должна быть больше нуля и меньше толщины плиты`)
    if (!((pk.floorRadius ?? 0) >= 0)) throw new Error(`Карман ${i}: радиус скругления дна не может быть отрицательным`)
  }
  const prepared = prepareLoops(
    o.contour,
    o.holes ?? [],
    pockets.map((p) => p.contour),
  )
  const b = Math.min(bevel, 0.45 * o.thickness)
  const loops: SlabLoop[] = [{ pts: prepared.outer, kind: LOOP_OUTER, bevel: b, depth: 0, floor: 0 }]
  for (const h of prepared.holes) loops.push({ pts: h, kind: LOOP_HOLE, bevel: b, depth: 0, floor: 0 })
  prepared.pockets.forEach((p, i) => {
    const pk = pockets[i]!
    const pb = Math.min(b, 0.45 * pk.depth)
    const floorR = Math.max(0, Math.min(pk.floorRadius ?? 0, pk.depth - pb - 1e-6))
    loops.push({ pts: p, kind: LOOP_POCKET, bevel: pb, depth: pk.depth, floor: floorR > 1e-7 ? floorR : 0 })
  })
  buildSlab(builder, loops, o.thickness, lod, o.smoothAngle ?? DEFAULT_SMOOTH_ANGLE, null)
}

// ---------------------------------------------------------------------------------------------
// Типовые плоские детали
// ---------------------------------------------------------------------------------------------

export interface FlangeBolts {
  /** Число отверстий под болты. */
  count: number
  /** Радиус окружности центров отверстий, м. */
  circleRadius: number
  /** Радиус отверстия, м. */
  holeRadius: number
  /** Угол первого отверстия, рад (от +X к −Z, то есть к +y контура). */
  phase?: number
}

export interface FlangeOptions {
  /** Радиус центрального отверстия, м (0 — глухой фланец, заглушка). */
  innerRadius: number
  outerRadius: number
  thickness: number
  bolts?: FlangeBolts
  /** Скругление кромок, м (по умолчанию 0,5 мм). */
  bevel?: number
  lod?: Lod
}

export interface FlangeResult {
  /**
   * Кадры отверстий на верхней грани: начало в центре отверстия на y = thickness, ось Y — наружу
   * от грани (как у прототипов крепежа в src/craft/prototypes.ts).
   */
  boltFrames: Matrix4[]
}

/** Плоский кольцевой фланец с окружностью болтовых отверстий; ось — Y, лежит на y от 0 до thickness. */
export function flange(builder: MeshBuilder, o: FlangeOptions): FlangeResult {
  positive(o.outerRadius, 'Наружный радиус фланца')
  positive(o.thickness, 'Толщина фланца')
  if (!(o.innerRadius >= 0) || o.innerRadius >= o.outerRadius) throw new Error('Внутренний радиус фланца должен быть неотрицательным и меньше наружного')
  const lod = o.lod ?? 0
  const holes: Contour[] = []
  if (o.innerRadius > 0) holes.push(circleContour(o.innerRadius, lod))
  const frames: Matrix4[] = []
  if (o.bolts) {
    const bo = o.bolts
    positive(bo.holeRadius, 'Радиус болтового отверстия')
    if (!(bo.circleRadius - bo.holeRadius > o.innerRadius) || !(bo.circleRadius + bo.holeRadius < o.outerRadius)) {
      throw new Error('Болтовые отверстия не помещаются между внутренним и наружным краем фланца')
    }
    if (bo.count > 1 && 2 * bo.circleRadius * Math.sin(Math.PI / bo.count) <= 2 * bo.holeRadius) {
      throw new Error('Болтовые отверстия перекрывают друг друга: слишком много отверстий для этой окружности')
    }
    const hole = circleContour(bo.holeRadius, lod)
    for (const [x, y] of boltCircle(bo.count, bo.circleRadius, bo.phase ?? 0)) {
      holes.push(translateContour(hole, x, y))
      frames.push(new Matrix4().makeTranslation(x, o.thickness, -y))
    }
  }
  plate(builder, { contour: circleContour(o.outerRadius, lod), holes, thickness: o.thickness, bevel: o.bevel, lod })
  return { boltFrames: frames }
}

export interface PerforatedStripOptions {
  /** Длина полосы вдоль X, м. */
  length: number
  /** Ширина вдоль Z, м. */
  width: number
  thickness: number
  /** Радиус облегчающих отверстий, м. */
  holeRadius: number
  /** Шаг отверстий вдоль полосы, м. */
  pitch: number
  /** Радиус скругления углов полосы в плане, м (по умолчанию 0,15 ширины). */
  cornerRadius?: number
  /** Скругление кромок, м (по умолчанию 0,5 мм). */
  bevel?: number
  lod?: Lod
}

export interface PerforatedStripResult {
  /** Центры отверстий (x, z) — в координатах детали, y = 0. */
  holes: Vector3[]
}

/**
 * Полоса с рядом облегчающих отверстий по средней линии — как у советских кронштейнов и концевых
 * балок солнечных батарей. Центрирована в начале координат, длина вдоль X. Отверстия расставлены
 * симметрично; от конца полосы до крайнего отверстия — не меньше, чем от края до отверстия сбоку.
 */
export function perforatedStrip(builder: MeshBuilder, o: PerforatedStripOptions): PerforatedStripResult {
  positive(o.length, 'Длина полосы')
  positive(o.width, 'Ширина полосы')
  positive(o.thickness, 'Толщина полосы')
  positive(o.holeRadius, 'Радиус отверстия')
  positive(o.pitch, 'Шаг отверстий')
  const lod = o.lod ?? 0
  const side = o.width / 2 - o.holeRadius
  if (!(side > 0)) throw new Error('Отверстия шире полосы')
  if (!(o.pitch > 2 * o.holeRadius)) throw new Error('Шаг отверстий должен быть больше их диаметра')
  const usable = o.length - 2 * (o.holeRadius + side)
  if (usable < 0) throw new Error('Полоса слишком коротка даже для одного отверстия')
  const count = Math.floor(usable / o.pitch + 1e-9) + 1
  const hole = circleContour(o.holeRadius, lod)
  const holes: Contour[] = []
  const centers: Vector3[] = []
  for (let k = 0; k < count; k++) {
    const x = (k - (count - 1) / 2) * o.pitch
    holes.push(translateContour(hole, x, 0))
    centers.push(new Vector3(x, 0, 0))
  }
  const corner = o.cornerRadius ?? 0.15 * o.width
  if (!(corner >= 0)) throw new Error('Радиус скругления углов полосы не может быть отрицательным')
  plate(builder, { contour: roundedRectContour(o.length, o.width, corner, lod), holes, thickness: o.thickness, bevel: o.bevel, lod })
  return { holes: centers }
}

export type RibPattern = 'orthogrid' | 'isogrid'

export interface RibbedPanelOptions {
  /** Длина панели вдоль X, м. */
  length: number
  /** Ширина панели вдоль Z, м. */
  width: number
  /** Толщина полотна (обшивки) под рёбрами, м. */
  skin: number
  /** Высота рёбер над полотном, м. */
  ribHeight: number
  /** Толщина рёбер, м. */
  ribThickness: number
  /** Шаг рёбер вдоль X, м; для изосетки — расстояние между параллельными рёбрами (высота треугольной ячейки). */
  pitchX: number
  /** Шаг рёбер поперёк (вдоль Z), м; для изосетки не используется. */
  pitchY?: number
  /** 'orthogrid' — вафельная сетка прямоугольных ячеек (по умолчанию), 'isogrid' — треугольная. */
  pattern?: RibPattern
  /** Ширина окантовки по краю панели, м (по умолчанию — толщина ребра). */
  edgeWidth?: number
  /** Радиус скругления углов ячеек в плане (радиус фрезы), м. */
  pocketRadius?: number
  /** Радиус скругления у основания рёбер, м. */
  floorRadius?: number
  /** Скругление кромок рёбер и панели, м (по умолчанию 0,5 мм). */
  bevel?: number
  lod?: Lod
}

/**
 * Вафельная (или изосеточная) панель: полотно с сеткой цельных рёбер с верхней стороны — фрезерованные
 * карманы со скруглёнными углами и скруглением у основания рёбер, как у гермокорпусов и крышек.
 * Центрирована в плоскости XZ, полотно снизу (y = 0), торцы рёбер — на y = skin + ribHeight.
 */
export function ribbedPanel(builder: MeshBuilder, o: RibbedPanelOptions): void {
  positive(o.length, 'Длина панели')
  positive(o.width, 'Ширина панели')
  positive(o.skin, 'Толщина полотна')
  positive(o.ribHeight, 'Высота рёбер')
  positive(o.ribThickness, 'Толщина рёбер')
  positive(o.pitchX, 'Шаг рёбер')
  const lod = o.lod ?? 0
  const pattern = o.pattern ?? 'orthogrid'
  const edge = o.edgeWidth ?? o.ribThickness
  if (!(edge > 0)) throw new Error('Ширина окантовки панели должна быть положительной')
  const innerL = o.length - 2 * edge
  const innerW = o.width - 2 * edge
  if (!(innerL > 0) || !(innerW > 0)) throw new Error('Окантовка шире панели')
  const thickness = o.skin + o.ribHeight
  const floorRadius = o.floorRadius ?? Math.min(0.003, 0.3 * o.ribHeight)
  const pockets: PlatePocket[] = []
  const minPocket = Math.max(2 * floorRadius, o.ribThickness) + 1e-6
  if (pattern === 'orthogrid') {
    const pitchY = o.pitchY ?? o.pitchX
    positive(pitchY, 'Шаг рёбер поперёк')
    const nx = Math.max(1, Math.round((innerL + o.ribThickness) / o.pitchX))
    const ny = Math.max(1, Math.round((innerW + o.ribThickness) / pitchY))
    const px = (innerL - (nx - 1) * o.ribThickness) / nx
    const py = (innerW - (ny - 1) * o.ribThickness) / ny
    if (!(px > minPocket) || !(py > minPocket)) throw new Error('Рёбра слишком толстые для такого шага: ячейки не помещаются')
    const pr = o.pocketRadius ?? Math.min(0.006, 0.2 * Math.min(px, py))
    const cell = roundedRectContour(px, py, Math.max(pr, floorRadius), lod)
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const cx = -innerL / 2 + px / 2 + i * (px + o.ribThickness)
        const cy = -innerW / 2 + py / 2 + j * (py + o.ribThickness)
        pockets.push({ contour: translateContour(cell, cx, cy), depth: o.ribHeight, floorRadius })
      }
    }
  } else {
    // Изосетка: три семейства рёбер под 60°; ячейки — треугольники, обрезанные окантовкой.
    const ht = o.pitchX
    const side = (2 * ht) / Math.sqrt(3)
    const inset = o.ribThickness / 2
    // Вписанная окружность ячейки (ht/3), уменьшенная на половину ребра, должна вмещать фрезу.
    const inradius = ht / 3 - inset
    if (!(inradius > minPocket / 2)) throw new Error('Рёбра слишком толстые для такого шага: ячейки не помещаются')
    // Обрезки ячеек у окантовки, в которые не вписывается круг в треть полного, остаются сплошными.
    const minInradius = Math.max(minPocket / 2, inradius / 3)
    const pr = o.pocketRadius ?? Math.min(0.006, 0.15 * ht)
    const rows = Math.ceil(innerW / ht) + 2
    const cols = Math.ceil(innerL / side) + 3
    const clipBox = { x0: -innerL / 2, x1: innerL / 2, y0: -innerW / 2, y1: innerW / 2 }
    const sqrt3 = Math.sqrt(3)
    for (let r = -rows; r <= rows; r++) {
      const y0 = r * ht
      const y1 = y0 + ht
      for (let c = -cols; c <= cols; c++) {
        const xShift = (r & 1) * (side / 2)
        const xa = c * side + xShift
        // Треугольник вершиной вверх и вершиной вниз, сжатые на половину толщины ребра.
        const up: Contour = [
          [xa + inset * sqrt3, y0 + inset],
          [xa + side - inset * sqrt3, y0 + inset],
          [xa + side / 2, y1 - 2 * inset],
        ]
        const down: Contour = [
          [xa + side / 2 + inset * sqrt3, y1 - inset],
          [xa + side, y0 + 2 * inset],
          [xa + side + side / 2 - inset * sqrt3, y1 - inset],
        ]
        for (const tri of [up, down]) {
          const clipped = clipToBox(tri, clipBox)
          if (clipped.length < 3) continue
          // Слишком малый обрезок ячейки остаётся сплошным.
          const shrunk = offsetContour(clipped, -minInradius)
          if (!shrunk || Math.abs(contourArea(shrunk)) < 1e-10) continue
          pockets.push({ contour: filletContour(clipped, Math.max(pr, floorRadius), lod), depth: o.ribHeight, floorRadius })
        }
      }
    }
  }
  plate(builder, { contour: rectContour(o.length, o.width), pockets, thickness, bevel: o.bevel ?? defaultBevel(o.ribThickness), lod })
}

/** Отсечение выпуклого многоугольника прямоугольником (Сазерленд — Ходжмен). */
function clipToBox(poly: ContourLike, box: { x0: number; x1: number; y0: number; y1: number }): Contour {
  let pts: Contour = poly.map((p) => [p[0], p[1]] as ContourPoint)
  const planes: [number, number, number][] = [
    [1, 0, -box.x0],
    [-1, 0, box.x1],
    [0, 1, -box.y0],
    [0, -1, box.y1],
  ]
  for (const [a, b, c] of planes) {
    const out: Contour = []
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!
      const q = pts[(i + 1) % pts.length]!
      const dp = a * p[0] + b * p[1] + c
      const dq = a * q[0] + b * q[1] + c
      if (dp >= 0) out.push(p)
      if (dp >= 0 !== dq >= 0) {
        const k = dp / (dp - dq)
        out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k])
      }
    }
    pts = out
    if (pts.length === 0) break
  }
  return dedupe(pts)
}

// ---------------------------------------------------------------------------------------------
// Гнутые листовые детали
// ---------------------------------------------------------------------------------------------

export interface SheetBend {
  /** Угол гиба, рад: положительный — лист загибается к верхней стороне (+Y в начале), отрицательный — к нижней. */
  angle: number
  /** Внутренний радиус гиба, м. */
  radius: number
}

export interface SheetHole {
  /** Положение центра на развёртке: вдоль листа от его начала, м. */
  u: number
  /** Поперёк листа от средней линии, м (положительное — к −Z). */
  w: number
  /** Радиус отверстия, м. */
  radius: number
}

export interface BentSheetOptions {
  /** Ширина листа поперёк гибов (вдоль Z), м. */
  width: number
  /** Длины прямых участков по развёртке (между линиями касания гибов), м: на один больше, чем гибов. */
  flats: readonly number[]
  bends: readonly SheetBend[]
  /** Толщина листа, м. */
  thickness: number
  /** Круглые отверстия на прямых участках (на зоны гибов заходить не могут). */
  holes?: readonly SheetHole[]
  /** Радиус скругления углов листа на свободных концах (в плане), м. */
  cornerRadius?: number
  /** Скругление кромок, м (по умолчанию 0,5 мм, не больше 0,45 толщины). */
  bevel?: number
  lod?: Lod
}

export interface BentSheetResult {
  /** Длина развёртки, м. */
  flatLength: number
  /** Точка развёртки (u вдоль листа, w поперёк, h от нижней стороны) в координатах детали. */
  map(u: number, w: number, h: number): Vector3
  /**
   * Кадр на поверхности листа: начало в точке (u, w) на нижней (side = 'bottom') или верхней стороне,
   * ось Y — наружу из материала, X — вдоль листа. Для крепежа в отверстиях.
   */
  frame(u: number, w: number, side: 'top' | 'bottom'): Matrix4
}

interface BendElement {
  u0: number
  u1: number
  /** Начальная точка на нижней стороне и направление. */
  sx: number
  sy: number
  phi: number
  /** Гиб: угол и внутренний радиус (0 — прямой участок). */
  angle: number
  radius: number
}

/**
 * Гнутая листовая деталь: прямоугольная развёртка с отверстиями, согнутая по линиям гибов с внутренним
 * радиусом. Первый прямой участок лежит на столе вдоль +X (нижняя сторона на y = 0), гибы
 * поворачивают лист в плоскости XY. Длина зоны гиба по развёртке — по средней линии листа:
 * (радиус + толщина/2) × угол. Ширина листа — вдоль Z, от −width/2 до width/2.
 */
export function bentSheet(builder: MeshBuilder, o: BentSheetOptions): BentSheetResult {
  positive(o.width, 'Ширина листа')
  positive(o.thickness, 'Толщина листа')
  const t = o.thickness
  const lod = o.lod ?? 0
  if (o.flats.length !== o.bends.length + 1) throw new Error('Прямых участков должно быть на один больше, чем гибов')
  for (const f of o.flats) if (!(f > 0)) throw new Error('Длины прямых участков листа должны быть положительными')
  for (const b of o.bends) {
    if (!(Math.abs(b.angle) > 1e-6) || Math.abs(b.angle) >= Math.PI) throw new Error('Угол гиба должен быть ненулевым и по модулю меньше π')
    positive(b.radius, 'Внутренний радиус гиба')
  }
  // Элементы развёртки и разрезы граней по зонам гибов.
  const elements: BendElement[] = []
  const cuts: number[] = []
  let u = 0
  let sx = 0
  let sy = 0
  let phi = 0
  for (let i = 0; i < o.flats.length; i++) {
    const len = o.flats[i]!
    elements.push({ u0: u, u1: u + len, sx, sy, phi, angle: 0, radius: 0 })
    sx += len * Math.cos(phi)
    sy += len * Math.sin(phi)
    u += len
    const bend = o.bends[i]
    if (!bend) break
    const lb = (bend.radius + t / 2) * Math.abs(bend.angle)
    const el: BendElement = { u0: u, u1: u + lb, sx, sy, phi, angle: bend.angle, radius: bend.radius }
    elements.push(el)
    const k = arcSegments(bend.radius + t, Math.abs(bend.angle), lod, 1)
    for (let j = 0; j <= k; j++) cuts.push(u + (lb * j) / k)
    const end = bendPoint(el, el.u1, 0, t)
    sx = end.x
    sy = end.y
    phi += bend.angle
    u += lb
  }
  const flatLength = u
  const bevel = Math.min(o.bevel ?? defaultBevel(t), 0.45 * t)
  if (!(bevel >= 0)) throw new Error('Скругление кромок листа не может быть отрицательным')
  const corner = o.cornerRadius ?? 0
  if (!(corner >= 0)) throw new Error('Радиус скругления углов листа не может быть отрицательным')
  const firstFlat = o.flats[0]!
  const lastFlat = o.flats[o.flats.length - 1]!
  // Скругление углов и кромок у свободных концов не должно заходить на зону гиба.
  if (corner + bevel >= firstFlat || corner + bevel >= lastFlat) throw new Error('Крайние участки листа короче скругления углов и кромок')
  if (2 * corner > o.width) throw new Error('Скругление углов листа больше половины его ширины')

  // Контур развёртки (против часовой стрелки): нижний край с точками на линиях разреза, торец, верхний край, торец.
  const W = o.width / 2
  const pts: Contour = []
  const arc = (cx: number, cy: number, a0: number) => {
    const k = arcSegments(corner, HALF_PI, lod, 1)
    for (let j = 0; j <= k; j++) {
      const a = a0 + (HALF_PI * j) / k
      pts.push([cx + corner * Math.cos(a), cy + corner * Math.sin(a)])
    }
  }
  if (corner > 0) arc(corner, -W + corner, Math.PI)
  else pts.push([0, -W])
  for (const c of cuts) pts.push([c, -W])
  if (corner > 0) {
    arc(flatLength - corner, -W + corner, -HALF_PI)
    arc(flatLength - corner, W - corner, 0)
  } else {
    pts.push([flatLength, -W], [flatLength, W])
  }
  for (let i = cuts.length - 1; i >= 0; i--) pts.push([cuts[i]!, W])
  if (corner > 0) arc(corner, W - corner, HALF_PI)
  else pts.push([0, W])
  const outer = toLoop(pts, 'Развёртка листа')
  const outerBox = loopBox(outer)

  const holes: Float64Array[] = []
  for (const [i, h] of (o.holes ?? []).entries()) {
    positive(h.radius, `Радиус отверстия ${i}`)
    // Отверстие (со скруглением кромки) должно целиком лежать на прямом участке.
    const margin = h.radius + bevel + 1e-6
    const flat = elements.find((e) => e.angle === 0 && h.u - margin >= e.u0 && h.u + margin <= e.u1)
    if (!flat) throw new Error(`Отверстие ${i} заходит на зону гиба или за край листа`)
    if (Math.abs(h.w) + margin > W) throw new Error(`Отверстие ${i} выходит за край листа`)
    const loop = oriented(toLoop(translateContour(circleContour(h.radius, lod), h.u, h.w), `Отверстие ${i}`), false)
    if (!pointInLoop(loop[0]!, loop[1]!, outer) || loopsTouch(outer, loop, outerBox, loopBox(loop))) throw new Error(`Отверстие ${i} выходит за край листа`)
    holes.push(loop)
  }
  const hb = holes.map(loopBox)
  for (let i = 0; i < holes.length; i++) {
    for (let j = i + 1; j < holes.length; j++) {
      if (loopsTouch(holes[i]!, holes[j]!, hb[i]!, hb[j]!)) throw new Error(`Отверстия ${i} и ${j} пересекаются`)
    }
  }

  // Плоская развёртка во временном построителе, затем изгиб.
  const flat = new MeshBuilder()
  const loops: SlabLoop[] = [{ pts: outer, kind: LOOP_OUTER, bevel, depth: 0, floor: 0 }]
  for (const h of holes) loops.push({ pts: h, kind: LOOP_HOLE, bevel, depth: 0, floor: 0 })
  buildSlab(flat, loops, t, lod, DEFAULT_SMOOTH_ANGLE, cuts)
  const mesh = flat.build()
  const pos = mesh.positions
  const nrm = mesh.normals
  const find = (uu: number): BendElement => {
    for (const e of elements) if (uu <= e.u1 + 1e-12) return e
    return elements[elements.length - 1]!
  }
  for (let i = 0; i < pos.length; i += 3) {
    const uu = pos[i]!
    const h = pos[i + 1]!
    const e = find(uu)
    const p = bendPoint(e, uu, h, t)
    pos[i] = p.x
    pos[i + 1] = p.y
    const a = p.phi
    const nu = nrm[i]!
    const nh = nrm[i + 1]!
    nrm[i] = nu * Math.cos(a) - nh * Math.sin(a)
    nrm[i + 1] = nu * Math.sin(a) + nh * Math.cos(a)
  }
  builder.append(mesh)

  const map = (uu: number, w: number, h: number): Vector3 => {
    const p = bendPoint(find(uu), uu, h, t)
    return new Vector3(p.x, p.y, -w)
  }
  const frame = (uu: number, w: number, side: 'top' | 'bottom'): Matrix4 => {
    const p = bendPoint(find(uu), uu, side === 'top' ? t : 0, t)
    const x = new Vector3(Math.cos(p.phi), Math.sin(p.phi), 0)
    const y = new Vector3(-Math.sin(p.phi), Math.cos(p.phi), 0)
    if (side === 'bottom') y.negate()
    const z = new Vector3().crossVectors(x, y)
    return new Matrix4().makeBasis(x, y, z).setPosition(p.x, p.y, -w)
  }
  return { flatLength, map, frame }
}

/** Положение точки развёртки (u, h) и направление листа в ней. */
function bendPoint(e: BendElement, u: number, h: number, t: number): { x: number; y: number; phi: number } {
  if (e.angle === 0) {
    const s = u - e.u0
    const c = Math.cos(e.phi)
    const sn = Math.sin(e.phi)
    return { x: e.sx + s * c - h * sn, y: e.sy + s * sn + h * c, phi: e.phi }
  }
  const lb = e.u1 - e.u0
  const f = Math.max(0, Math.min(1, (u - e.u0) / lb))
  const phi = e.phi + e.angle * f
  const nx0 = -Math.sin(e.phi)
  const ny0 = Math.cos(e.phi)
  const nx = -Math.sin(phi)
  const ny = Math.cos(phi)
  if (e.angle > 0) {
    // Центр гиба со стороны верхней поверхности: нижняя сторона — наружная, радиус r + t.
    const cx = e.sx + (e.radius + t) * nx0
    const cy = e.sy + (e.radius + t) * ny0
    const rho = e.radius + t - h
    return { x: cx - rho * nx, y: cy - rho * ny, phi }
  }
  const cx = e.sx - e.radius * nx0
  const cy = e.sy - e.radius * ny0
  const rho = e.radius + h
  return { x: cx + rho * nx, y: cy + rho * ny, phi }
}

export interface BracketHoles {
  /** Радиус отверстий, м. */
  radius: number
  /**
   * Отверстия в полке A: число (ставятся в ряд поперёк, посередине прямой части полки) или
   * положения [d, c]: d — от наружной линии гиба вдоль полки, c — поперёк от середины ширины, м.
   */
  a?: number | readonly (readonly [number, number])[]
  /** То же для полки B. */
  b?: number | readonly (readonly [number, number])[]
}

export interface BracketLOptions {
  /** Ширина уголка (вдоль Z), м. */
  width: number
  /** Полка A (лежит на столе вдоль +X): длина от свободного края до наружной линии гиба, м. */
  legA: number
  /** Полка B: длина от наружной линии гиба до свободного края, м. */
  legB: number
  /** Толщина листа, м. */
  thickness: number
  /** Внутренний радиус гиба, м (по умолчанию — толщина листа). */
  bendRadius?: number
  /** Угол гиба, рад (по умолчанию π/2 — прямой уголок). */
  angle?: number
  holes?: BracketHoles
  /** Скругление углов на свободных концах полок, м (по умолчанию 0,2 ширины). */
  cornerRadius?: number
  /** Скругление кромок, м (по умолчанию 0,5 мм). */
  bevel?: number
  lod?: Lod
}

export interface BracketLResult {
  /** Кадры отверстий на внутренней стороне уголка: ось Y — наружу из материала (под головки болтов и гайки). */
  holeFrames: Matrix4[]
  /** Длина развёртки, м. */
  flatLength: number
}

/**
 * Гнутый уголок-кронштейн из листа: полка A лежит на столе вдоль +X (наружная сторона на y = 0,
 * свободный край на x = 0), полка B поднимается у x = legA (при прямом угле её наружная сторона —
 * плоскость x = legA). Длины полок — до наружной линии гиба (пересечения наружных поверхностей).
 */
export function bracketL(builder: MeshBuilder, o: BracketLOptions): BracketLResult {
  positive(o.width, 'Ширина уголка')
  positive(o.legA, 'Полка A')
  positive(o.legB, 'Полка B')
  positive(o.thickness, 'Толщина листа')
  const t = o.thickness
  const r = o.bendRadius ?? t
  positive(r, 'Радиус гиба')
  const angle = o.angle ?? HALF_PI
  if (!(angle > 0) || angle >= Math.PI) throw new Error('Угол гиба уголка должен лежать в пределах (0, π)')
  const setback = (r + t) * Math.tan(angle / 2)
  const flatA = o.legA - setback
  const flatB = o.legB - setback
  const bevel = Math.min(o.bevel ?? defaultBevel(t), 0.45 * t)
  const corner = Math.min(o.cornerRadius ?? 0.2 * o.width, 0.45 * o.width)
  if (!(flatA > corner + bevel) || !(flatB > corner + bevel)) throw new Error('Полки уголка слишком коротки для такого радиуса гиба и толщины')
  const lb = (r + t / 2) * angle
  const holes: SheetHole[] = []
  const place = (spec: number | readonly (readonly [number, number])[] | undefined, legLength: number, uOf: (d: number) => number) => {
    if (spec === undefined || !o.holes) return
    const hr = o.holes.radius
    if (typeof spec === 'number') {
      if (!Number.isInteger(spec) || spec < 0) throw new Error('Число отверстий в полке должно быть целым неотрицательным')
      const d = setback + (legLength - setback) / 2
      for (let k = 0; k < spec; k++) holes.push({ u: uOf(d), w: -o.width / 2 + (o.width * (k + 0.5)) / spec, radius: hr })
    } else {
      for (const [d, c] of spec) holes.push({ u: uOf(d), w: c, radius: hr })
    }
  }
  if (o.holes) positive(o.holes.radius, 'Радиус отверстий уголка')
  place(o.holes?.a, o.legA, (d) => o.legA - d)
  place(o.holes?.b, o.legB, (d) => flatA + lb + (d - setback))
  const sheet = bentSheet(builder, {
    width: o.width,
    flats: [flatA, flatB],
    bends: [{ angle, radius: r }],
    thickness: t,
    holes,
    cornerRadius: corner,
    bevel,
    lod: o.lod,
  })
  return { holeFrames: holes.map((h) => sheet.frame(h.u, h.w, 'top')), flatLength: sheet.flatLength }
}

// ---------------------------------------------------------------------------------------------
// Гофрированный лист
// ---------------------------------------------------------------------------------------------

export interface CorrugatedSheetOptions {
  /** Ширина поперёк гофров (вдоль Z), м. */
  width: number
  /** Длина вдоль гофров (вдоль X), м. */
  length: number
  /** Шаг гофра (длина волны), м. */
  pitch: number
  /** Глубина гофра — размах средней линии от впадины до гребня, м. */
  depth: number
  /** Толщина листа, м. */
  thickness: number
  lod?: Lod
}

/**
 * Гофрированный лист с синусоидальным гофром: гребни идут вдоль X, волна — поперёк (вдоль Z).
 * Лист центрирован по X и Z и лежит впадинами на y = 0; гребни — на y = depth + thickness (с точностью
 * до допуска разбиения). Толщина листа точная: стороны — эквидистанты ломаной средней линии.
 */
export function corrugatedSheet(builder: MeshBuilder, o: CorrugatedSheetOptions): void {
  positive(o.width, 'Ширина листа')
  positive(o.length, 'Длина листа')
  positive(o.pitch, 'Шаг гофра')
  positive(o.depth, 'Глубина гофра')
  positive(o.thickness, 'Толщина листа')
  extrude(builder, corrugatedProfile(o), o.length, { capStart: true, capEnd: true }, -o.length / 2)
}

function corrugatedProfile(o: CorrugatedSheetOptions): Profile {
  const lod = o.lod ?? 0
  const t = o.thickness
  const A = o.depth / 2
  const k = TWO_PI / o.pitch
  // Наименьший радиус кривизны средней линии — у гребней: 1/(A k²). Внутренняя эквидистанта не должна выворачиваться.
  const rhoMin = 1 / (A * k * k)
  if (!(rhoMin > t / 2)) throw new Error('Гофр слишком крутой для этой толщины листа: уменьшите глубину или увеличьте шаг')
  // Точки средней линии стоят равномерно по ширине. Их столько, чтобы и общий поворот волны был разбит
  // по допуску прогиба, и хорда у гребня (радиус стороны листа там rhoMin − t/2) давала стрелку не больше допуска.
  const inner = rhoMin - t / 2
  const bySag = Math.ceil(o.pitch / Math.sqrt(8 * inner * chordTolerance(lod)) - 1e-9)
  const perWave = Math.max(8, arcSegments(inner, 4 * Math.atan(A * k), lod, 8), bySag)
  const segs = Math.max(4, Math.ceil((o.width / o.pitch) * perWave))
  const xs = new Float64Array(segs + 1)
  const ys = new Float64Array(segs + 1)
  for (let i = 0; i <= segs; i++) {
    xs[i] = -o.width / 2 + (o.width * i) / segs
    ys[i] = t / 2 + A * (1 - Math.cos(k * (xs[i]! + o.width / 2)))
  }
  // Стороны листа — эквидистанты ломаной средней линии на ±t/2 со срезом «на ус» во внутренних точках:
  // толщина точная на каждом отрезке (смещение по нормалям кривой в точках утончало бы лист между ними).
  // Торцы — по нормали к кривой.
  const top: OutlineVertex[] = []
  const bottom: OutlineVertex[] = []
  for (let i = 0; i <= segs; i++) {
    const x = xs[i]!
    const y = ys[i]!
    let mx: number
    let my: number
    if (i === 0 || i === segs) {
      const slope = A * k * Math.sin(k * (x + o.width / 2))
      const len = Math.hypot(1, slope)
      mx = -slope / len
      my = 1 / len
    } else {
      let ax = xs[i]! - xs[i - 1]!
      let ay = ys[i]! - ys[i - 1]!
      let bx = xs[i + 1]! - xs[i]!
      let by = ys[i + 1]! - ys[i]!
      const la = Math.hypot(ax, ay)
      const lb = Math.hypot(bx, by)
      ax /= la
      ay /= la
      bx /= lb
      by /= lb
      // Нормали отрезков (влево от направления +x — вверх) и вектор среза «на ус».
      const denom = 1 + ay * by + ax * bx
      mx = (-ay - by) / denom
      my = (ax + bx) / denom
    }
    const smooth = i > 0 && i < segs
    top.push({ x: x + (mx * t) / 2, y: y + (my * t) / 2, smooth })
    bottom.push({ x: x - (mx * t) / 2, y: y - (my * t) / 2, smooth })
  }
  // По часовой стрелке: верх слева направо, вниз по правому торцу, низ справа налево, вверх по левому.
  return outline([...top, ...bottom.reverse()], { closed: true, lod })
}

// ---------------------------------------------------------------------------------------------
// Сечения профилей и вытягивание
// ---------------------------------------------------------------------------------------------

export interface ExtrudeOptions {
  /** Закрыть торец у x = 0 (по умолчанию да). */
  capStart?: boolean
  /** Закрыть торец у x = length (по умолчанию да). */
  capEnd?: boolean
}

/**
 * Вытянуть сечение вдоль оси X от x = 0 до length. Точка сечения (x, y) переходит в (·, y, −x):
 * при взгляде с торца x = length сечение видно так же, как на бумаге (так же ложится сечение
 * в sweep() с up = +Y). Замкнутое сечение получает торцы; отверстия сечения (контуры против
 * часовой стрелки, как у трубы прямоугольного сечения) остаются открытыми насквозь.
 */
export function extrude(builder: MeshBuilder, profile: Profile, length: number, options: ExtrudeOptions = {}, x0 = 0): void {
  positive(length, 'Длина вытягивания')
  const x1 = x0 + length
  for (const strip of profile.strips) {
    const base = builder.vertexCount
    for (const p of strip) {
      builder.vertex(x0, p.y, -p.x, 0, p.ny, -p.nx, p.s, 0)
      builder.vertex(x1, p.y, -p.x, 0, p.ny, -p.nx, p.s, length)
    }
    for (let k = 0; k < strip.length - 1; k++) {
      const a0 = base + 2 * k
      const b0 = a0 + 2
      builder.quad(a0, a0 + 1, b0 + 1, b0)
    }
  }
  if (!profile.closed) return
  const capStart = options.capStart ?? true
  const capEnd = options.capEnd ?? true
  if (!capStart && !capEnd) return
  const loops = profileLoops(profile)
  if (!loops) throw new Error('Замкнутое сечение не складывается в замкнутые контуры: торцы построить нельзя')
  const outers = loops.filter((l) => loopArea(l) < 0)
  const holes = loops.filter((l) => loopArea(l) > 0)
  for (const outer of outers) {
    const own = holes.filter((h) => pointInLoop(h[0]!, h[1]!, outer))
    const { xy, tris } = triangulate(outer, own)
    for (const [x, up] of [
      [x0, false],
      [x1, true],
    ] as const) {
      if ((up && !capEnd) || (!up && !capStart)) continue
      const base = builder.vertexCount
      for (let i = 0; i < xy.length; i += 2) builder.vertex(x, xy[i + 1]!, -xy[i]!, up ? 1 : -1, 0, 0, xy[i]!, xy[i + 1]!)
      emitTris(builder, base, tris, up)
    }
  }
}

/** Разложить полосы сечения на замкнутые контуры (по совпадению концов полос). */
function profileLoops(profile: Profile): Float64Array[] | null {
  const loops: Float64Array[] = []
  let cur: number[] = []
  const same = (ax: number, ay: number, bx: number, by: number) => Math.abs(ax - bx) < 1e-9 && Math.abs(ay - by) < 1e-9
  for (const strip of profile.strips) {
    if (strip.length === 0) continue
    const first = strip[0]!
    if (cur.length > 0 && !same(cur[cur.length - 2]!, cur[cur.length - 1]!, first.x, first.y)) return null
    for (const p of strip) {
      const k = cur.length
      if (k >= 2 && same(cur[k - 2]!, cur[k - 1]!, p.x, p.y)) continue
      cur.push(p.x, p.y)
    }
    const k = cur.length
    if (k >= 8 && same(cur[0]!, cur[1]!, cur[k - 2]!, cur[k - 1]!)) {
      cur.length -= 2
      loops.push(Float64Array.from(cur))
      cur = []
    }
  }
  if (cur.length > 0) return null
  return loops
}

export interface SectionOptions {
  /** Радиус скругления внутренних углов (галтели у прессованного профиля, внутренний радиус гиба у гнутого), м. */
  filletRadius?: number
  /** Радиус притупления наружных кромок, м (по умолчанию min(0,5 мм, 0,25 толщины)). */
  edgeRadius?: number
  /** Гнутый из листа профиль: наружный радиус гиба = внутренний + толщина. Иначе — прессованный. */
  formed?: boolean
  lod?: Lod
}

export interface AngleProfileOptions extends SectionOptions {
  /** Полка вдоль +x, м. */
  width: number
  /** Полка вдоль +y, м. */
  height: number
  thickness: number
}

function edgeRadiusFor(o: SectionOptions, t: number): number {
  const e = o.edgeRadius ?? Math.min(0.0005, 0.25 * t)
  if (!(e >= 0)) throw new Error('Радиус притупления кромок не может быть отрицательным')
  return Math.min(e, 0.45 * t)
}

function fil(r: number): number | undefined {
  return r > 1e-9 ? r : undefined
}

/**
 * Равнополочный или неравнополочный уголок: наружные грани — x = 0 и y = 0, полки до x = width и y = height.
 * Обход по часовой стрелке; для extrude() и sweep().
 */
export function angleProfile(o: AngleProfileOptions): Profile {
  const t = o.thickness
  positive(o.width, 'Ширина полки уголка')
  positive(o.height, 'Высота полки уголка')
  positive(t, 'Толщина уголка')
  if (!(t < o.width && t < o.height)) throw new Error('Толщина уголка должна быть меньше его полок')
  const lod = o.lod ?? 0
  const e = edgeRadiusFor(o, t)
  const r = o.filletRadius ?? (o.formed ? t : 0.5 * t)
  if (o.formed) {
    return sheetSection(
      [
        [o.width, t / 2],
        [t / 2, t / 2],
        [t / 2, o.height],
      ],
      t,
      r,
      e,
      lod,
    )
  }
  checkFillet(r, Math.min(o.width, o.height) - t - e, 'уголка')
  return outline(
    [
      { x: 0, y: 0, fillet: fil(e) },
      { x: 0, y: o.height, fillet: fil(e) },
      { x: t, y: o.height, fillet: fil(e) },
      { x: t, y: t, fillet: fil(r) },
      { x: o.width, y: t, fillet: fil(e) },
      { x: o.width, y: 0, fillet: fil(e) },
    ],
    { closed: true, lod },
  )
}

function checkFillet(r: number, room: number, what: string): void {
  if (!(r >= 0)) throw new Error('Радиус галтели не может быть отрицательным')
  if (r > room + 1e-12) throw new Error(`Галтель ${r} м не помещается в сечение ${what}`)
}

export interface ChannelProfileOptions extends SectionOptions {
  /** Ширина полок (вдоль +x), м. */
  width: number
  /** Высота стенки (габарит вдоль y), м. */
  height: number
  /** Толщина стенки, м. */
  thickness: number
  /** Толщина полок, м (по умолчанию равна толщине стенки). */
  flangeThickness?: number
}

/** Швеллер: стенка у x = 0 (наружная грань), полки внизу и вверху вдоль +x, y от 0 до height. */
export function channelProfile(o: ChannelProfileOptions): Profile {
  const tw = o.thickness
  const tf = o.flangeThickness ?? tw
  positive(o.width, 'Ширина полок швеллера')
  positive(o.height, 'Высота швеллера')
  positive(tw, 'Толщина стенки швеллера')
  positive(tf, 'Толщина полок швеллера')
  if (!(tw < o.width) || !(2 * tf < o.height)) throw new Error('Толщины швеллера не помещаются в его габарит')
  const lod = o.lod ?? 0
  const e = edgeRadiusFor(o, Math.min(tw, tf))
  const r = o.filletRadius ?? (o.formed ? tw : 0.5 * tw)
  if (o.formed) {
    if (tf !== tw) throw new Error('У гнутого швеллера полки и стенка одной толщины')
    return sheetSection(
      [
        [o.width, tw / 2],
        [tw / 2, tw / 2],
        [tw / 2, o.height - tw / 2],
        [o.width, o.height - tw / 2],
      ],
      tw,
      r,
      e,
      lod,
    )
  }
  checkFillet(r, Math.min(o.width - tw - e, (o.height - 2 * tf) / 2), 'швеллера')
  return outline(
    [
      { x: 0, y: 0, fillet: fil(e) },
      { x: 0, y: o.height, fillet: fil(e) },
      { x: o.width, y: o.height, fillet: fil(e) },
      { x: o.width, y: o.height - tf, fillet: fil(e) },
      { x: tw, y: o.height - tf, fillet: fil(r) },
      { x: tw, y: tf, fillet: fil(r) },
      { x: o.width, y: tf, fillet: fil(e) },
      { x: o.width, y: 0, fillet: fil(e) },
    ],
    { closed: true, lod },
  )
}

export interface TeeProfileOptions extends SectionOptions {
  /** Ширина полки, м. */
  width: number
  /** Полная высота (y от 0 до height, полка сверху), м. */
  height: number
  /** Толщина полки, м. */
  thickness: number
  /** Толщина стенки, м (по умолчанию равна толщине полки). */
  webThickness?: number
}

/** Тавр: полка сверху (y от height − thickness до height), стенка по оси x = 0 вниз до y = 0. */
export function teeProfile(o: TeeProfileOptions): Profile {
  const tf = o.thickness
  const tw = o.webThickness ?? tf
  positive(o.width, 'Ширина полки тавра')
  positive(o.height, 'Высота тавра')
  positive(tf, 'Толщина полки тавра')
  positive(tw, 'Толщина стенки тавра')
  if (!(tw < o.width) || !(tf < o.height)) throw new Error('Толщины тавра не помещаются в его габарит')
  const lod = o.lod ?? 0
  const e = edgeRadiusFor(o, Math.min(tw, tf))
  const r = o.filletRadius ?? 0.5 * tw
  checkFillet(r, Math.min((o.width - tw) / 2 - e, o.height - tf - e), 'тавра')
  const b = o.width / 2
  const w = tw / 2
  const h = o.height
  return outline(
    [
      { x: -w, y: 0, fillet: fil(e) },
      { x: -w, y: h - tf, fillet: fil(r) },
      { x: -b, y: h - tf, fillet: fil(e) },
      { x: -b, y: h, fillet: fil(e) },
      { x: b, y: h, fillet: fil(e) },
      { x: b, y: h - tf, fillet: fil(e) },
      { x: w, y: h - tf, fillet: fil(r) },
      { x: w, y: 0, fillet: fil(e) },
    ],
    { closed: true, lod },
  )
}

export interface IBeamProfileOptions extends SectionOptions {
  /** Ширина полок, м. */
  width: number
  /** Полная высота, м (y от 0 до height). */
  height: number
  /** Толщина полок, м. */
  flangeThickness: number
  /** Толщина стенки, м. */
  webThickness: number
}

/** Двутавр, симметричный относительно x = 0, y от 0 до height. */
export function iBeamProfile(o: IBeamProfileOptions): Profile {
  const tf = o.flangeThickness
  const tw = o.webThickness
  positive(o.width, 'Ширина полок двутавра')
  positive(o.height, 'Высота двутавра')
  positive(tf, 'Толщина полок двутавра')
  positive(tw, 'Толщина стенки двутавра')
  if (!(tw < o.width) || !(2 * tf < o.height)) throw new Error('Толщины двутавра не помещаются в его габарит')
  const lod = o.lod ?? 0
  const e = edgeRadiusFor(o, Math.min(tw, tf))
  const r = o.filletRadius ?? 0.5 * tw
  checkFillet(r, Math.min((o.width - tw) / 2 - e, (o.height - 2 * tf) / 2), 'двутавра')
  const b = o.width / 2
  const w = tw / 2
  const h = o.height
  return outline(
    [
      { x: -b, y: 0, fillet: fil(e) },
      { x: -b, y: tf, fillet: fil(e) },
      { x: -w, y: tf, fillet: fil(r) },
      { x: -w, y: h - tf, fillet: fil(r) },
      { x: -b, y: h - tf, fillet: fil(e) },
      { x: -b, y: h, fillet: fil(e) },
      { x: b, y: h, fillet: fil(e) },
      { x: b, y: h - tf, fillet: fil(e) },
      { x: w, y: h - tf, fillet: fil(r) },
      { x: w, y: tf, fillet: fil(r) },
      { x: b, y: tf, fillet: fil(e) },
      { x: b, y: 0, fillet: fil(e) },
    ],
    { closed: true, lod },
  )
}

export interface ZProfileOptions extends SectionOptions {
  /** Ширина каждой полки (габарит), м. */
  width: number
  /** Полная высота, м. */
  height: number
  thickness: number
}

/**
 * Зетовый профиль: стенка x от 0 до thickness, верхняя полка вдоль +x (до x = width),
 * нижняя — вдоль −x (до x = thickness − width); y от 0 до height.
 */
export function zProfile(o: ZProfileOptions): Profile {
  const t = o.thickness
  positive(o.width, 'Ширина полки зета')
  positive(o.height, 'Высота зета')
  positive(t, 'Толщина зета')
  if (!(t < o.width) || !(2 * t < o.height)) throw new Error('Толщина зета не помещается в его габарит')
  const lod = o.lod ?? 0
  const e = edgeRadiusFor(o, t)
  const r = o.filletRadius ?? (o.formed ? t : 0.5 * t)
  const b = o.width
  const h = o.height
  if (o.formed) {
    return sheetSection(
      [
        [t - b, t / 2],
        [t / 2, t / 2],
        [t / 2, h - t / 2],
        [b, h - t / 2],
      ],
      t,
      r,
      e,
      lod,
    )
  }
  checkFillet(r, Math.min(b - t - e, (h - 2 * t) / 2), 'зета')
  return outline(
    [
      { x: t - b, y: 0, fillet: fil(e) },
      { x: t - b, y: t, fillet: fil(e) },
      { x: 0, y: t, fillet: fil(r) },
      { x: 0, y: h, fillet: fil(e) },
      { x: b, y: h, fillet: fil(e) },
      { x: b, y: h - t, fillet: fil(e) },
      { x: t, y: h - t, fillet: fil(r) },
      { x: t, y: 0, fillet: fil(e) },
    ],
    { closed: true, lod },
  )
}

export interface HatProfileOptions {
  /** Полная ширина от конца до конца отбортовок (полок-«ножек»), м. */
  width: number
  /** Полная высота (полки на y = 0, верх короба — y = height), м. */
  height: number
  /** Ширина верха короба по средней линии листа, м. */
  topWidth: number
  /** Длина каждой отбортовки по средней линии, м. */
  flange: number
  thickness: number
  /** Внутренний радиус гибов, м (по умолчанию — толщина). */
  bendRadius?: number
  /** Радиус притупления торцевых кромок, м. */
  edgeRadius?: number
  lod?: Lod
}

/**
 * Омега-профиль (шляпный стрингер) из гнутого листа: две отбортовки на y = 0 для крепления к обшивке,
 * две стенки (наклонные, если ширина больше суммы верха и отбортовок) и верх короба. Симметричен
 * относительно x = 0.
 */
export function hatProfile(o: HatProfileOptions): Profile {
  const t = o.thickness
  positive(o.width, 'Ширина омега-профиля')
  positive(o.height, 'Высота омега-профиля')
  positive(o.topWidth, 'Ширина верха омега-профиля')
  positive(o.flange, 'Отбортовка омега-профиля')
  positive(t, 'Толщина омега-профиля')
  const run = o.width / 2 - o.flange - o.topWidth / 2
  if (run < -1e-12) throw new Error('Ширина омега-профиля меньше суммы верха и отбортовок')
  if (!(o.height > 2 * t)) throw new Error('Высота омега-профиля слишком мала для его толщины')
  const W = o.width / 2
  const c = o.topWidth / 2
  const yb = t / 2
  const yt = o.height - t / 2
  return sheetSection(
    [
      [-W, yb],
      [-c - Math.max(0, run), yb],
      [-c, yt],
      [c, yt],
      [c + Math.max(0, run), yb],
      [W, yb],
    ],
    t,
    o.bendRadius ?? t,
    o.edgeRadius ?? Math.min(0.0005, 0.25 * t),
    o.lod ?? 0,
  )
}

/**
 * Сечение гнутого из листа профиля по средней линии: стороны — эквидистанты на ±t/2, во внутренней
 * стороне гиба радиус r, в наружной — r + t; торцы листа — по нормали с притуплением e.
 */
function sheetSection(mid: readonly (readonly [number, number])[], t: number, r: number, e: number, lod: Lod): Profile {
  if (!(r > 0)) throw new Error('Внутренний радиус гиба должен быть положительным')
  const m = mid.length
  const left: OutlineVertex[] = []
  const right: OutlineVertex[] = []
  const h = t / 2
  for (let i = 0; i < m; i++) {
    const p = mid[i]!
    const prev = mid[i - 1]
    const next = mid[i + 1]
    let nx: number
    let ny: number
    let turn = 0
    if (prev && next) {
      let e1x = p[0] - prev[0]
      let e1y = p[1] - prev[1]
      let e2x = next[0] - p[0]
      let e2y = next[1] - p[1]
      const l1 = Math.hypot(e1x, e1y)
      const l2 = Math.hypot(e2x, e2y)
      e1x /= l1
      e1y /= l1
      e2x /= l2
      e2y /= l2
      const n1x = -e1y
      const n1y = e1x
      const n2x = -e2y
      const n2y = e2x
      const denom = 1 + n1x * n2x + n1y * n2y
      if (denom < 1e-6) throw new Error('Средняя линия профиля разворачивается назад')
      nx = (n1x + n2x) / denom
      ny = (n1y + n2y) / denom
      turn = e1x * e2y - e1y * e2x
    } else {
      const q = prev ?? p
      const s = next ?? p
      let dx = s[0] - q[0]
      let dy = s[1] - q[1]
      const len = Math.hypot(dx, dy)
      dx /= len
      dy /= len
      nx = -dy
      ny = dx
    }
    const end = !prev || !next
    // Левая сторона — внутренняя при повороте влево.
    const leftFillet = end ? fil(e) : fil(turn > 0 ? r : r + t)
    const rightFillet = end ? fil(e) : fil(turn > 0 ? r + t : r)
    left.push({ x: p[0] + nx * h, y: p[1] + ny * h, fillet: Math.abs(turn) < 1e-12 && !end ? undefined : leftFillet })
    right.push({ x: p[0] - nx * h, y: p[1] - ny * h, fillet: Math.abs(turn) < 1e-12 && !end ? undefined : rightFillet })
  }
  // Обход по часовой стрелке: левая сторона вперёд, правая назад (материал справа по ходу).
  return outline([...left, ...right.reverse()], { closed: true, lod })
}

export interface RectTubeProfileOptions {
  /** Габарит вдоль x, м. */
  width: number
  /** Габарит вдоль y, м. */
  height: number
  /** Толщина стенки, м. */
  thickness: number
  /** Радиус наружных углов, м (по умолчанию 1,5 толщины). */
  outerRadius?: number
  /** Радиус внутренних углов, м (по умолчанию наружный минус толщина, не меньше нуля). */
  innerRadius?: number
  lod?: Lod
}

/**
 * Труба прямоугольного сечения, центрированная в начале координат: наружный контур по часовой
 * стрелке и контур канала против неё. extrude() оставляет канал открытым насквозь; торцы sweep()
 * для такого сечения не годятся (он не знает об отверстиях) — вытягивайте без торцов.
 */
export function rectTubeProfile(o: RectTubeProfileOptions): Profile {
  const t = o.thickness
  positive(o.width, 'Ширина трубы')
  positive(o.height, 'Высота трубы')
  positive(t, 'Толщина стенки трубы')
  if (!(2 * t < Math.min(o.width, o.height))) throw new Error('Стенки прямоугольной трубы толще половины её габарита')
  const lod = o.lod ?? 0
  const ro = Math.min(o.outerRadius ?? 1.5 * t, Math.min(o.width, o.height) / 2 - 1e-9)
  const ri = Math.min(o.innerRadius ?? Math.max(0, ro - t), Math.min(o.width, o.height) / 2 - t - 1e-9)
  if (!(ro >= 0) || !(ri >= 0)) throw new Error('Радиусы углов прямоугольной трубы не могут быть отрицательными')
  const w = o.width / 2
  const h = o.height / 2
  const wi = w - t
  const hi = h - t
  const outer = outline(
    [
      { x: -w, y: -h, fillet: fil(ro) },
      { x: -w, y: h, fillet: fil(ro) },
      { x: w, y: h, fillet: fil(ro) },
      { x: w, y: -h, fillet: fil(ro) },
    ],
    { closed: true, lod },
  )
  const inner = outline(
    [
      { x: -wi, y: -hi, fillet: fil(ri) },
      { x: wi, y: -hi, fillet: fil(ri) },
      { x: wi, y: hi, fillet: fil(ri) },
      { x: -wi, y: hi, fillet: fil(ri) },
    ],
    { closed: true, lod },
  )
  return { strips: [...outer.strips, ...inner.strips], closed: true, length: outer.length + inner.length }
}

/** Площадь сечения (сумма площадей контуров с учётом отверстий), м². */
export function sectionArea(profile: Profile): number {
  const loops = profileLoops(profile)
  if (!loops) throw new Error('Сечение не складывается в замкнутые контуры')
  let a = 0
  for (const l of loops) a -= loopArea(l)
  return a
}

/** Все точки сечения подряд (как profilePoints из profile.ts) — для проверок. */
export function sectionPoints(profile: Profile): ProfilePoint[] {
  return profile.strips.flat()
}
