/**
 * Внутренняя геометрия замкнутых контуров: плоские массивы x0, y0, x1, y1, … без повтора первой
 * точки. Общая для contour.ts, plate.ts и shell.ts (внутренний модуль: в index.ts не входит).
 */
import type { Contour, ContourLike } from './contour'

/** Допуск совпадения точек контура, м. */
export const TOUCH = 1e-9

/** Убрать совпадающие соседние точки и повтор первой точки в конце. */
export function dedupe(c: Contour): Contour {
  const out: Contour = []
  for (const p of c) {
    const last = out[out.length - 1]
    if (!last || Math.abs(last[0] - p[0]) > 1e-12 || Math.abs(last[1] - p[1]) > 1e-12) out.push(p)
  }
  while (out.length > 1 && Math.abs(out[0]![0] - out[out.length - 1]![0]) <= 1e-12 && Math.abs(out[0]![1] - out[out.length - 1]![1]) <= 1e-12) out.pop()
  return out
}

/** Контур → плоский массив: без совпадающих соседних точек и повтора первой; не меньше трёх точек. */
export function toLoop(contour: ContourLike, what: string): Float64Array {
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

/** Площадь со знаком: положительна при обходе против часовой стрелки. */
export function loopArea(p: Float64Array): number {
  let a = 0
  const n = p.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    a += p[2 * i]! * p[2 * j + 1]! - p[2 * j]! * p[2 * i + 1]!
  }
  return a / 2
}

/** Тот же контур в обратном обходе. */
export function reverseLoop(p: Float64Array): Float64Array {
  const n = p.length / 2
  const out = new Float64Array(p.length)
  for (let i = 0; i < n; i++) {
    out[2 * i] = p[2 * (n - 1 - i)]!
    out[2 * i + 1] = p[2 * (n - 1 - i) + 1]!
  }
  return out
}

/** Обход против часовой стрелки (ccw = true) или по часовой. */
export function oriented(p: Float64Array, ccw: boolean): Float64Array {
  return loopArea(p) > 0 === ccw ? p : reverseLoop(p)
}

/**
 * Сдвинуть каждую сторону влево (по ходу обхода) на d, углы — «на ус». null — контур выродился.
 * У контура, где материал слева (наружный против часовой, отверстие по часовой), d > 0 — в материал.
 */
export function offsetLoopLeft(p: Float64Array, d: number): Float64Array | null {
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

/** Точка внутри контура (правило чётности пересечений). */
export function pointInLoop(x: number, y: number, p: Float64Array): boolean {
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

/** Габаритный прямоугольник контура. */
export interface Box {
  /** Наименьший x. */
  x0: number
  /** Наименьший y. */
  y0: number
  /** Наибольший x. */
  x1: number
  /** Наибольший y. */
  y1: number
}

/** Габарит контура. */
export function loopBox(p: Float64Array): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (let i = 0; i < p.length; i += 2) {
    b.x0 = Math.min(b.x0, p[i]!)
    b.x1 = Math.max(b.x1, p[i]!)
    b.y0 = Math.min(b.y0, p[i + 1]!)
    b.y1 = Math.max(b.y1, p[i + 1]!)
  }
  return b
}

/** Габариты перекрываются с запасом pad. */
export function boxesOverlap(a: Box, b: Box, pad: number): boolean {
  return a.x0 <= b.x1 + pad && b.x0 <= a.x1 + pad && a.y0 <= b.y1 + pad && b.y0 <= a.y1 + pad
}

/** Расстояние от точки P до отрезка AB. */
export function pointSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const k = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
  return Math.hypot(px - ax - k * dx, py - ay - k * dy)
}

/** Отрезки пересекаются или сближаются ближе допуска. */
export function segmentsTouch(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number, tol: number): boolean {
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
export function loopsTouch(a: Float64Array, b: Float64Array, ba: Box, bb: Box): boolean {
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
export function loopSelfIntersects(p: Float64Array): boolean {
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

/**
 * Контур для триангуляции earcut: как toLoop, но ещё без почти совпадающих точек (ближе 1 нм) и без
 * точек на прямой между соседями — earcut их выбросил бы, и стенки по контуру разошлись бы с гранями.
 */
export function cleanLoop(contour: ContourLike, what: string): Float64Array {
  let xs: number[] = []
  let ys: number[] = []
  for (const p of contour) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error(`${what}: нечисловая координата`)
    const n = xs.length
    if (n > 0 && Math.hypot(p[0] - xs[n - 1]!, p[1] - ys[n - 1]!) < TOUCH) continue
    xs.push(p[0])
    ys.push(p[1])
  }
  while (xs.length > 1 && Math.hypot(xs[0]! - xs[xs.length - 1]!, ys[0]! - ys[ys.length - 1]!) < TOUCH) {
    xs.pop()
    ys.pop()
  }
  let changed = true
  while (changed && xs.length >= 3) {
    changed = false
    const n = xs.length
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n
      const b = (i + 1) % n
      const ax = xs[i]! - xs[a]!
      const ay = ys[i]! - ys[a]!
      const bx = xs[b]! - xs[i]!
      const by = ys[b]! - ys[i]!
      const cross = ax * by - ay * bx
      if (Math.abs(cross) <= 1e-12 * Math.hypot(ax, ay) * Math.hypot(bx, by) && ax * bx + ay * by > 0) {
        xs = xs.filter((_, j) => j !== i)
        ys = ys.filter((_, j) => j !== i)
        changed = true
        break
      }
    }
  }
  if (xs.length < 3) throw new Error(`${what}: нужно не меньше трёх различных точек`)
  const out = new Float64Array(xs.length * 2)
  for (let i = 0; i < xs.length; i++) {
    out[2 * i] = xs[i]!
    out[2 * i + 1] = ys[i]!
  }
  if (Math.abs(loopArea(out)) < 1e-12) throw new Error(`${what}: нулевая площадь`)
  return out
}

/** Расстояние между отрезками AB и CD (0 — пересекаются). */
export function segmentDistance(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx)
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx)
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0
  return Math.min(
    pointSegmentDistance(ax, ay, cx, cy, dx, dy),
    pointSegmentDistance(bx, by, cx, cy, dx, dy),
    pointSegmentDistance(cx, cy, ax, ay, bx, by),
    pointSegmentDistance(dx, dy, ax, ay, bx, by),
  )
}
