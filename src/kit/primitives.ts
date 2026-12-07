/**
 * Базовые тела: цилиндр, диск, сфера, тор, скруглённая коробка, призма.
 *
 * У настоящих деталей не бывает идеально острых рёбер: фаска или скругление ловит блик,
 * и именно по нему глаз отличает металл от «компьютерной» модели. Поэтому у тел, где это
 * уместно, скругление рёбер задаётся параметром и по умолчанию не равно нулю.
 */
import { ShapeUtils, Vector2 } from 'three'
import { lathe } from './lathe'
import type { MeshBuilder } from './mesh'
import { type OutlineVertex, outline } from './profile'
import { type Lod, arcSegments, circleSegments } from './tess'

/** Параметры cylinder(). */
export interface CylinderOptions {
  /** Радиус, м. */
  radius: number
  /** Длина вдоль оси X; цилиндр занимает x от 0 до length. */
  length: number
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
  /** Радиус скругления кромок торцов, м. */
  bevel?: number
  /** Закрыть торец у x = 0 (по умолчанию да). */
  capStart?: boolean
  /** Закрыть торец у x = length (по умолчанию да). */
  capEnd?: boolean
  /** Число сегментов по окружности; по умолчанию из допуска стрелки. */
  segments?: number
}

/** Сплошной цилиндр вдоль оси X. */
export function cylinder(builder: MeshBuilder, o: CylinderOptions): void {
  const lod = o.lod ?? 0
  const bevel = Math.min(o.bevel ?? 0, o.radius * 0.5, o.length * 0.5)
  const f = bevel > 0 ? bevel : undefined
  const capStart = o.capStart ?? true
  const capEnd = o.capEnd ?? true
  const vertices: OutlineVertex[] = []
  if (capStart) vertices.push({ x: 0, y: 0 })
  vertices.push({ x: 0, y: o.radius, fillet: capStart ? f : undefined })
  vertices.push({ x: o.length, y: o.radius, fillet: capEnd ? f : undefined })
  if (capEnd) vertices.push({ x: o.length, y: 0 })
  lathe(builder, outline(vertices, { lod }), { lod, segments: o.segments })
}

/** Параметры hollowCylinder(). */
export interface TubeOptions {
  /** Наружный радиус, м. */
  outerRadius: number
  /** Внутренний радиус, м. */
  innerRadius: number
  /** Длина вдоль оси X (от x = 0), м. */
  length: number
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
  /** Радиус скругления кромок торцов, м (по умолчанию 0). */
  bevel?: number
  /** Число сегментов по окружности; по умолчанию из допуска стрелки. */
  segments?: number
}

/** Полый цилиндр (втулка, кольцо, обечайка с толщиной) вдоль оси X. */
export function hollowCylinder(builder: MeshBuilder, o: TubeOptions): void {
  const lod = o.lod ?? 0
  const wall = o.outerRadius - o.innerRadius
  if (wall <= 0) throw new Error('Внутренний радиус должен быть меньше наружного')
  const bevel = Math.min(o.bevel ?? 0, wall * 0.45, o.length * 0.45)
  const f = bevel > 0 ? bevel : undefined
  // Обход по часовой стрелке в плоскости (x, r): наружная поверхность в +x, внутренняя обратно.
  const profile = outline(
    [
      { x: 0, y: o.innerRadius, fillet: f },
      { x: 0, y: o.outerRadius, fillet: f },
      { x: o.length, y: o.outerRadius, fillet: f },
      { x: o.length, y: o.innerRadius, fillet: f },
    ],
    { closed: true, lod },
  )
  lathe(builder, profile, { lod, segments: o.segments })
}

/** Сфера с центром в начале координат (полюса на оси X). */
export function sphere(builder: MeshBuilder, radius: number, lod: Lod = 0): void {
  // Полуокружность от полюса −X к полюсу +X, выпуклостью от оси: обход по часовой стрелке.
  const profile = outline(
    [
      { x: -radius, y: 0, bulge: -1 },
      { x: radius, y: 0 },
    ],
    { lod },
  )
  lathe(builder, profile, { lod })
}

/** Тор вокруг оси X: majorRadius — расстояние от оси до центра трубки. */
export function torus(builder: MeshBuilder, majorRadius: number, minorRadius: number, lod: Lod = 0): void {
  const n = Math.max(8, circleSegments(minorRadius, lod, 8))
  const vertices: OutlineVertex[] = []
  // Окружность сечения по часовой стрелке в плоскости (x, r).
  for (let i = 0; i < n; i++) {
    const a = (-i / n) * Math.PI * 2
    vertices.push({ x: minorRadius * Math.cos(a), y: majorRadius + minorRadius * Math.sin(a), smooth: true })
  }
  lathe(builder, outline(vertices, { closed: true, lod }), { lod })
}

/** Параметры roundedBox(). */
export interface RoundedBoxOptions {
  /** Полные размеры по осям X, Y, Z, м. Коробка центрирована в начале координат. */
  size: readonly [number, number, number]
  /** Радиус скругления рёбер и углов, м. Ноль — острые рёбра. */
  radius?: number
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
}

/**
 * Коробка со скруглёнными рёбрами и углами.
 *
 * Каждая грань — сетка, узлы которой заданы углами наклона нормали от −45° до +45° по двум осям.
 * Плоская середина грани соответствует нулевому наклону; на скруглении рёбра нормаль поворачивается
 * до 45°, вторую половину скругления достраивает соседняя грань. Так грани стыкуются без швов.
 */
export function roundedBox(builder: MeshBuilder, o: RoundedBoxOptions): void {
  const lod = o.lod ?? 0
  const half = [o.size[0] / 2, o.size[1] / 2, o.size[2] / 2] as const
  const radius = Math.max(0, Math.min(o.radius ?? 0, half[0], half[1], half[2]))
  const k = radius > 0 ? Math.max(1, arcSegments(radius, Math.PI / 4, lod, 1)) : 0

  // Узлы по одной оси грани: наклон и сторона (−1 или +1).
  const tilts: { tan: number; side: number }[] = []
  for (let i = 0; i <= k; i++) tilts.push({ tan: Math.tan((-Math.PI / 4) * (1 - i / Math.max(1, k))), side: -1 })
  for (let i = 0; i <= k; i++) tilts.push({ tan: Math.tan((Math.PI / 4) * (i / Math.max(1, k))), side: 1 })
  if (k === 0) {
    tilts.length = 0
    tilts.push({ tan: 0, side: -1 }, { tan: 0, side: 1 })
  }
  const m = tilts.length

  // Шесть граней: ось нормали и две касательные оси так, чтобы (a × b) смотрела наружу.
  const faces: { n: 0 | 1 | 2; a: 0 | 1 | 2; b: 0 | 1 | 2; sign: 1 | -1 }[] = [
    { n: 0, a: 1, b: 2, sign: 1 },
    { n: 0, a: 2, b: 1, sign: -1 },
    { n: 1, a: 2, b: 0, sign: 1 },
    { n: 1, a: 0, b: 2, sign: -1 },
    { n: 2, a: 0, b: 1, sign: 1 },
    { n: 2, a: 1, b: 0, sign: -1 },
  ]
  const p = [0, 0, 0]
  const d = [0, 0, 0]
  for (const face of faces) {
    const base = builder.vertexCount
    const innerA = half[face.a] - radius
    const innerB = half[face.b] - radius
    const innerN = half[face.n] - radius
    for (let j = 0; j < m; j++) {
      const tb = tilts[j]!
      for (let i = 0; i < m; i++) {
        const ta = tilts[i]!
        d[face.n] = face.sign
        d[face.a] = ta.tan
        d[face.b] = tb.tan
        const len = Math.hypot(d[0]!, d[1]!, d[2]!)
        d[0]! /= len
        d[1]! /= len
        d[2]! /= len
        p[face.n] = face.sign * innerN + radius * d[face.n]!
        p[face.a] = ta.side * innerA + radius * d[face.a]!
        p[face.b] = tb.side * innerB + radius * d[face.b]!
        builder.vertex(p[0]!, p[1]!, p[2]!, d[0]!, d[1]!, d[2]!, p[face.a]!, p[face.b]!)
      }
    }
    for (let j = 0; j < m - 1; j++) {
      for (let i = 0; i < m - 1; i++) {
        const v00 = base + j * m + i
        const v10 = v00 + 1
        const v01 = v00 + m
        const v11 = v01 + 1
        builder.quad(v00, v10, v11, v01)
      }
    }
  }
}

/** Параметры prism(). */
export interface PrismOptions {
  /** Толщина вдоль оси Z; призма занимает z от 0 до depth. */
  depth: number
  /** Отверстия (любой обход). */
  holes?: readonly (readonly (readonly [number, number])[])[]
}

/**
 * Призма: плоский контур в плоскости XY, выдавленный вдоль +Z. Рёбра острые.
 * Контур задаётся точками в любом порядке обхода.
 */
export function prism(builder: MeshBuilder, contour: readonly (readonly [number, number])[], o: PrismOptions): void {
  const toVec = (pts: readonly (readonly [number, number])[]) => pts.map(([x, y]) => new Vector2(x, y))
  let outer = toVec(contour)
  if (ShapeUtils.area(outer) < 0) outer = outer.reverse() // наружный контур — против часовой стрелки
  const holes = (o.holes ?? []).map((h) => {
    const v = toVec(h)
    return ShapeUtils.area(v) > 0 ? v.reverse() : v // отверстия — по часовой стрелке
  })
  const all = [...outer, ...holes.flat()]
  const triangles = ShapeUtils.triangulateShape(outer, holes)

  const face = (z: number, up: boolean) => {
    const base = builder.vertexCount
    for (const v of all) builder.vertex(v.x, v.y, z, 0, 0, up ? 1 : -1, v.x, v.y)
    for (const t of triangles) {
      const a = all[t[0]!]!
      const b = all[t[1]!]!
      const c = all[t[2]!]!
      const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
      if (area > 0 === up) builder.tri(base + t[0]!, base + t[1]!, base + t[2]!)
      else builder.tri(base + t[0]!, base + t[2]!, base + t[1]!)
    }
  }
  face(o.depth, true)
  face(0, false)

  // Боковые стенки: наружный контур идёт против часовой стрелки, отверстия по часовой —
  // в обоих случаях материал слева по ходу, наружная нормаль справа.
  const wall = (loop: Vector2[]) => {
    let s = 0
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]!
      const b = loop[(i + 1) % loop.length]!
      const dx = b.x - a.x
      const dy = b.y - a.y
      const len = Math.hypot(dx, dy)
      if (len < 1e-12) continue
      const nx = dy / len
      const ny = -dx / len
      const v0 = builder.vertex(a.x, a.y, 0, nx, ny, 0, s, 0)
      const v1 = builder.vertex(b.x, b.y, 0, nx, ny, 0, s + len, 0)
      const v2 = builder.vertex(b.x, b.y, o.depth, nx, ny, 0, s + len, o.depth)
      const v3 = builder.vertex(a.x, a.y, o.depth, nx, ny, 0, s, o.depth)
      builder.quad(v0, v1, v2, v3)
      s += len
    }
  }
  wall(outer)
  for (const h of holes) wall(h)
}
