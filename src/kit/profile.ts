/**
 * Плоский контур: ломаная со скруглениями и дугами, превращённая в набор гладких полос.
 *
 * Один и тот же контур служит образующей тела вращения (координаты x вдоль оси и r от оси)
 * и сечением для вытягивания вдоль пути.
 *
 * Соглашение о сторонах: материал лежит СПРАВА по ходу обхода, нормаль поверхности смотрит ВЛЕВО.
 *  - Образующая корпуса, идущая в сторону +x, даёт наружную поверхность (нормаль от оси).
 *  - Замкнутый контур сплошного сечения обходится по часовой стрелке.
 *
 * Острый угол разрывает полосу (вершины дублируются, грань получается жёсткой);
 * скруглённый или помеченный гладким — нет.
 */
import { type Lod, arcSegments } from './tess'

/** Вершина контура для outline(): точка со скруглением, дугой или признаком гладкого стыка. */
export interface OutlineVertex {
  /** Координата x, м (у образующей тела вращения — вдоль оси). */
  x: number
  /** Координата y, м (у образующей — радиус). */
  y: number
  /** Радиус скругления этого угла, м. Допустим только между двумя прямыми отрезками. */
  fillet?: number
  /** Выпуклость отрезка от этой вершины к следующей, как в DXF: tan(θ/4); положительная — дуга против часовой стрелки. */
  bulge?: number
  /** Считать стык гладким (нормали усредняются) — для кривых, заданных набором точек. */
  smooth?: boolean
}

/** Точка разбитого контура с нормалью и длиной дуги. */
export interface ProfilePoint {
  /** Координата x, м. */
  x: number
  /** Координата y, м. */
  y: number
  /** Единичная нормаль (влево от направления обхода). */
  nx: number
  /** Вторая составляющая нормали. */
  ny: number
  /** Длина дуги от начала контура, м. */
  s: number
}

/** Разбитый контур (сечение или образующая): гладкие полосы точек с нормалями. */
export interface Profile {
  /** Гладкие полосы; между соседними полосами — жёсткий излом. */
  strips: ProfilePoint[][]
  /** Контур замкнут (сечение сплошного тела: обход по часовой стрелке, нормали наружу). */
  closed: boolean
  /** Полная длина контура, м. */
  length: number
}

/** Параметры outline(). */
export interface OutlineOptions {
  /** Замкнуть контур (по умолчанию нет). */
  closed?: boolean
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
  /** Дополнительно дробить прямые отрезки, чтобы ни один не был длиннее этого значения, м. */
  maxEdge?: number
}

interface Segment {
  kind: 'line' | 'arc'
  x0: number
  y0: number
  x1: number
  y1: number
  // Для дуги:
  cx: number
  cy: number
  radius: number
  a0: number
  sweep: number
  /** Стык в начале отрезка гладкий. */
  smoothStart: boolean
}

function lineSegment(x0: number, y0: number, x1: number, y1: number, smoothStart: boolean): Segment {
  return { kind: 'line', x0, y0, x1, y1, cx: 0, cy: 0, radius: 0, a0: 0, sweep: 0, smoothStart }
}

function arcFromBulge(x0: number, y0: number, x1: number, y1: number, bulge: number, smoothStart: boolean): Segment {
  const dx = x1 - x0
  const dy = y1 - y0
  const chord = Math.hypot(dx, dy)
  const sweep = 4 * Math.atan(bulge)
  const radius = chord / (2 * Math.sin(Math.abs(sweep) / 2))
  // Расстояние от середины хорды до центра; знак определяет сторону.
  const h = radius * Math.cos(sweep / 2)
  const mx = (x0 + x1) / 2
  const my = (y0 + y1) / 2
  const sign = bulge > 0 ? 1 : -1
  const cx = mx - (dy / chord) * h * sign
  const cy = my + (dx / chord) * h * sign
  return { kind: 'arc', x0, y0, x1, y1, cx, cy, radius, a0: Math.atan2(y0 - cy, x0 - cx), sweep, smoothStart }
}

/** Построить контур из вершин со скруглениями и дугами. */
export function outline(vertices: readonly OutlineVertex[], options: OutlineOptions = {}): Profile {
  const closed = options.closed ?? false
  const lod = options.lod ?? 0
  const n = vertices.length
  if (n < 2) throw new Error('Контур должен содержать не меньше двух вершин')

  // 1. Точки касания скруглений.
  interface Corner {
    inX: number
    inY: number
    outX: number
    outY: number
    arc: Segment | null
  }
  const corners: Corner[] = []
  for (let i = 0; i < n; i++) {
    const v = vertices[i]!
    const corner: Corner = { inX: v.x, inY: v.y, outX: v.x, outY: v.y, arc: null }
    const hasPrev = closed || i > 0
    const hasNext = closed || i < n - 1
    if (v.fillet && v.fillet > 0 && hasPrev && hasNext) {
      const prev = vertices[(i - 1 + n) % n]!
      const next = vertices[(i + 1) % n]!
      if (prev.bulge || v.bulge) throw new Error('Скругление допустимо только между прямыми отрезками')
      let d1x = v.x - prev.x
      let d1y = v.y - prev.y
      let d2x = next.x - v.x
      let d2y = next.y - v.y
      const l1 = Math.hypot(d1x, d1y)
      const l2 = Math.hypot(d2x, d2y)
      d1x /= l1
      d1y /= l1
      d2x /= l2
      d2y /= l2
      const cross = d1x * d2y - d1y * d2x
      const dot = d1x * d2x + d1y * d2y
      const turn = Math.atan2(cross, dot) // > 0 — поворот влево
      if (Math.abs(turn) > 1e-9) {
        const tangentLength = v.fillet * Math.tan(Math.abs(turn) / 2)
        if (tangentLength > l1 + 1e-9 || tangentLength > l2 + 1e-9) {
          throw new Error(`Скругление ${v.fillet} м не помещается в угол (вершина ${i})`)
        }
        corner.inX = v.x - d1x * tangentLength
        corner.inY = v.y - d1y * tangentLength
        corner.outX = v.x + d2x * tangentLength
        corner.outY = v.y + d2y * tangentLength
        const side = turn > 0 ? 1 : -1
        const cx = corner.inX - d1y * v.fillet * side
        const cy = corner.inY + d1x * v.fillet * side
        corner.arc = {
          kind: 'arc',
          x0: corner.inX,
          y0: corner.inY,
          x1: corner.outX,
          y1: corner.outY,
          cx,
          cy,
          radius: v.fillet,
          a0: Math.atan2(corner.inY - cy, corner.inX - cx),
          sweep: turn,
          smoothStart: true,
        }
      }
    }
    corners.push(corner)
  }

  // 2. Последовательность отрезков.
  const segments: Segment[] = []
  const count = closed ? n : n - 1
  for (let i = 0; i < count; i++) {
    const v = vertices[i]!
    const c0 = corners[i]!
    const c1 = corners[(i + 1) % n]!
    // Скругление угла i стоит перед отрезком i → i+1 (для незамкнутого контура у первой вершины его нет).
    if (c0.arc) segments.push(c0.arc)
    const smoothStart = c0.arc !== null || v.smooth === true
    const length = Math.hypot(c1.inX - c0.outX, c1.inY - c0.outY)
    if (v.bulge) {
      segments.push(arcFromBulge(c0.outX, c0.outY, c1.inX, c1.inY, v.bulge, smoothStart))
    } else if (length > 1e-12) {
      segments.push(lineSegment(c0.outX, c0.outY, c1.inX, c1.inY, smoothStart))
    }
  }
  if (segments.length === 0) throw new Error('Вырожденный контур')
  // У первого отрезка «гладкое начало» имеет смысл только для замкнутого контура.
  if (!closed) segments[0]!.smoothStart = false
  else if (corners[0]!.arc === null) segments[0]!.smoothStart = vertices[0]!.smooth === true

  // 3. Замкнутый контур начинаем с жёсткого излома, если он есть, чтобы полосы не рвались посередине.
  if (closed) {
    const firstSharp = segments.findIndex((s) => !s.smoothStart)
    if (firstSharp > 0) segments.push(...segments.splice(0, firstSharp))
  }

  // 4. Разбиение на точки.
  const strips: ProfilePoint[][] = []
  let strip: ProfilePoint[] = []
  let s = 0
  const push = (x: number, y: number, nx: number, ny: number) => {
    const last = strip[strip.length - 1]
    if (last) s += Math.hypot(x - last.x, y - last.y)
    strip.push({ x, y, nx, ny, s })
  }

  for (let k = 0; k < segments.length; k++) {
    const seg = segments[k]!
    const startNew = strip.length === 0 || !seg.smoothStart
    if (startNew && strip.length > 0) {
      strips.push(strip)
      strip = []
    }
    if (seg.kind === 'line') {
      const dx = seg.x1 - seg.x0
      const dy = seg.y1 - seg.y0
      const len = Math.hypot(dx, dy)
      const nx = -dy / len
      const ny = dx / len
      const parts = options.maxEdge ? Math.max(1, Math.ceil(len / options.maxEdge)) : 1
      if (strip.length === 0) push(seg.x0, seg.y0, nx, ny)
      else averageInto(strip[strip.length - 1]!, nx, ny)
      for (let j = 1; j <= parts; j++) push(seg.x0 + (dx * j) / parts, seg.y0 + (dy * j) / parts, nx, ny)
    } else {
      const parts = arcSegments(seg.radius, seg.sweep, lod, 1)
      const sign = seg.sweep > 0 ? -1 : 1 // дуга влево: центр слева, нормаль (влево) смотрит к центру
      for (let j = strip.length === 0 ? 0 : 1; j <= parts; j++) {
        const a = seg.a0 + (seg.sweep * j) / parts
        const cos = Math.cos(a)
        const sin = Math.sin(a)
        push(seg.cx + seg.radius * cos, seg.cy + seg.radius * sin, sign * cos, sign * sin)
      }
      if (strip.length > 0 && seg.smoothStart) {
        // Начальная точка дуги уже есть в полосе (конец предыдущего отрезка): уточняем её нормаль.
        const first = strip[strip.length - parts - 1]
        if (first) averageInto(first, sign * Math.cos(seg.a0), sign * Math.sin(seg.a0))
      }
    }
  }
  if (strip.length > 0) strips.push(strip)

  // 5. Замкнутый гладкий контур (без изломов): конец совпадает с началом и получает ту же нормаль.
  if (closed && segments.every((seg) => seg.smoothStart) && strips.length === 1) {
    const only = strips[0]!
    const first = only[0]!
    const last = only[only.length - 1]!
    const nx = first.nx + last.nx
    const ny = first.ny + last.ny
    const len = Math.hypot(nx, ny) || 1
    first.nx = last.nx = nx / len
    first.ny = last.ny = ny / len
  }

  return { strips, closed, length: s }
}

function averageInto(point: ProfilePoint, nx: number, ny: number): void {
  const x = point.nx + nx
  const y = point.ny + ny
  const len = Math.hypot(x, y)
  if (len < 1e-12) return
  point.nx = x / len
  point.ny = y / len
}

/** Окружность как сечение сплошного стержня (обход по часовой стрелке, нормали наружу). */
export function circleProfile(radius: number, lod: Lod = 0, segments?: number): Profile {
  const n = segments ?? Math.max(6, arcSegments(radius, Math.PI * 2, lod, 6))
  const strip: ProfilePoint[] = []
  for (let i = 0; i <= n; i++) {
    const a = (-i / n) * Math.PI * 2
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    strip.push({ x: radius * cos, y: radius * sin, nx: cos, ny: sin, s: (i / n) * Math.PI * 2 * radius })
  }
  // Последняя точка совпадает с первой точно.
  const first = strip[0]!
  const last = strip[n]!
  last.x = first.x
  last.y = first.y
  last.nx = first.nx
  last.ny = first.ny
  return { strips: [strip], closed: true, length: Math.PI * 2 * radius }
}

/** Прямоугольное сечение со скруглёнными углами (обход по часовой стрелке). */
export function rectProfile(width: number, height: number, fillet = 0, lod: Lod = 0): Profile {
  const w = width / 2
  const h = height / 2
  const f = fillet > 0 ? fillet : undefined
  return outline(
    [
      { x: -w, y: -h, fillet: f },
      { x: -w, y: h, fillet: f },
      { x: w, y: h, fillet: f },
      { x: w, y: -h, fillet: f },
    ],
    { closed: true, lod },
  )
}

/** Все точки контура подряд (для отладки и тестов). */
export function profilePoints(profile: Profile): ProfilePoint[] {
  return profile.strips.flat()
}
