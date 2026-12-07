import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Rng } from '../src/core/random'
import {
  bendMesh,
  displaceAlongNormals,
  meshArea,
  meshVolume,
  recomputeNormals,
  refineMesh,
  sliceTriangles,
  taperMesh,
  twistMesh,
  weldByPosition,
} from '../src/kit/deform'
import { lathe } from '../src/kit/lathe'
import { type MeshData, analyzeMesh, buildMesh, meshBounds } from '../src/kit/mesh'
import {
  fbm2,
  fbm3,
  gradientNoise2,
  gradientNoise2Periodic,
  gradientNoise3,
  gradientNoise3Periodic,
  valueNoise2,
  valueNoise2Periodic,
  valueNoise3,
  worley2,
  worley2Periodic,
} from '../src/kit/noise'
import { cylinder, roundedBox, sphere } from '../src/kit/primitives'
import { outline } from '../src/kit/profile'
import {
  type Generatrix,
  blanketPanel,
  bentPlate,
  capsule,
  curveVertices,
  dish,
  frustum,
  nozzle,
  revolvedPanel,
  surfaceToUnrolled,
  unrolledPoint,
  unrolledToWorld,
} from '../src/kit/shell'
import { type Lod, chordTolerance } from '../src/kit/tess'
import { boltCircle, circleContour, roundedRectContour, translateContour } from '../src/kit/contour'

const LODS = [0, 1, 2, 3] as const

/** Окружность с центром (cx, cy) — контуры из contour.ts строятся в начале координат. */
function circleAt(cx: number, cy: number, radius: number, lod: Lod = 0, segments?: number) {
  return translateContour(circleContour(radius, lod, segments), cx, cy)
}

/** Прямоугольник [x0, x1] × [y0, y1] со скруглёнными углами. */
function boxAt(x0: number, y0: number, x1: number, y1: number, radius = 0, lod: Lod = 0) {
  return translateContour(roundedRectContour(x1 - x0, y1 - y0, radius, lod), (x0 + x1) / 2, (y0 + y1) / 2)
}

/** Центры count отверстий на окружности радиуса radius вокруг (cx, cy). */
function boltsAt(cx: number, cy: number, radius: number, count: number, phase = 0) {
  return translateContour(boltCircle(count, radius, phase), cx, cy)
}

function expectFinite(mesh: MeshData): void {
  for (const arr of [mesh.positions, mesh.normals, mesh.uvs]) {
    for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i]!)) throw new Error(`не число в позиции ${i}`)
  }
}

/** Замкнутая, правильно ориентированная сетка без брака. */
function expectSolid(mesh: MeshData) {
  expectFinite(mesh)
  const report = analyzeMesh(mesh)
  expect(report.flippedTriangles).toBe(0)
  expect(report.openEdges).toBe(0)
  expect(report.nonManifoldEdges).toBe(0)
  expect(report.degenerateTriangles).toBe(0)
  expect(report.maxNormalLengthError).toBeLessThan(1e-5)
  expect(report.volume).toBeGreaterThan(0)
  return report
}

function triangles(mesh: MeshData): number {
  return mesh.indices.length / 3
}

function expectLodMonotonic(make: (lod: Lod) => MeshData): void {
  const counts = LODS.map((lod) => triangles(make(lod)))
  for (let i = 0; i < 3; i++) expect(counts[i]!).toBeGreaterThan(counts[i + 1]!)
}

function expectSame(a: MeshData, b: MeshData): void {
  expect(Array.from(a.positions)).toEqual(Array.from(b.positions))
  expect(Array.from(a.normals)).toEqual(Array.from(b.normals))
  expect(Array.from(a.uvs)).toEqual(Array.from(b.uvs))
  expect(Array.from(a.indices)).toEqual(Array.from(b.indices))
}

/** Площадь многоугольника (по модулю). */
function polyArea(pts: readonly (readonly [number, number])[]): number {
  let a = 0
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j]![0] * pts[i]![1] - pts[i]![0] * pts[j]![1]
  return Math.abs(a) / 2
}

/** Рёбра, принадлежащие одному треугольнику (после склейки по положению): пары номеров вершин. */
function openEdgeList(mesh: MeshData): [number, number][] {
  const { ids } = weldByPosition(mesh.positions)
  const count = new Map<string, { n: number; a: number; b: number }>()
  const idx = mesh.indices
  for (let t = 0; t < idx.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = idx[t + k]!
      const b = idx[t + ((k + 1) % 3)]!
      const wa = ids[a]!
      const wb = ids[b]!
      const key = wa < wb ? `${wa},${wb}` : `${wb},${wa}`
      const e = count.get(key)
      if (e) e.n++
      else count.set(key, { n: 1, a, b })
    }
  }
  return [...count.values()].filter((e) => e.n === 1).map((e) => [e.a, e.b])
}

function radiusOf(mesh: MeshData, i: number): number {
  return Math.hypot(mesh.positions[i * 3 + 1]!, mesh.positions[i * 3 + 2]!)
}

// =============================================================================================

describe('кривые', () => {
  it('точки на кривой, хорда в пределах допуска, пометки гладкости', () => {
    const R = 0.4
    for (const lod of LODS) {
      const tol = chordTolerance(lod)
      const v = curveVertices((t) => [R * Math.cos(t), R * Math.sin(t)], 0, Math.PI, { lod })
      expect(v.length).toBeGreaterThan(2)
      let prev = 0
      for (let i = 0; i < v.length; i++) {
        const p = v[i]!
        expect(Math.hypot(p.x, p.y)).toBeCloseTo(R, 12)
        const a = Math.atan2(p.y, p.x)
        if (i > 0) {
          // Стрелка дуги между соседними точками.
          expect(R * (1 - Math.cos((a - prev) / 2))).toBeLessThanOrEqual(tol * 1.0001)
        }
        prev = a
        expect(p.smooth === true).toBe(i > 0 && i < v.length - 1)
      }
    }
    const fixed = curveVertices((t) => [t, t * t], 0, 1, { segments: 7, smoothStart: true, smoothEnd: true })
    expect(fixed.length).toBe(8)
    expect(fixed.every((p) => p.smooth === true)).toBe(true)
    // Более мелкий уровень даёт больше точек.
    const n0 = curveVertices((t) => [Math.cos(t), Math.sin(t)], 0, 1, { lod: 0 }).length
    const n3 = curveVertices((t) => [Math.cos(t), Math.sin(t)], 0, 1, { lod: 3 }).length
    expect(n0).toBeGreaterThan(n3)
  })

  it('кривая с точкой перегиба не пропускается', () => {
    // Середина отрезка лежит на хорде, но четверти — нет.
    const v = curveVertices((t) => [t, 0.05 * Math.sin(2 * Math.PI * t)], 0, 1, { tolerance: 0.001 })
    expect(v.length).toBeGreaterThan(8)
  })

  it('днище по кривой и цилиндр дают замкнутое тело правильного объёма', () => {
    const R = 0.3
    const vertices = [
      ...curveVertices((t) => [R - R * Math.cos(t), R * Math.sin(t)], 0, Math.PI / 2, { lod: 0, smoothEnd: true }),
      { x: 1.0, y: R },
      { x: 1.0, y: 0 },
    ]
    const mesh = buildMesh((b) => lathe(b, outline(vertices, { lod: 0 }), { lod: 0 }))
    const report = expectSolid(mesh)
    const exact = (2 / 3) * Math.PI * R ** 3 + Math.PI * R * R * (1.0 - R)
    // Вписанные многоугольники: объём чуть меньше точного, недобор порядка допуска хорды / радиус.
    expect(report.volume / exact).toBeLessThanOrEqual(1 + 1e-9)
    expect(report.volume / exact).toBeGreaterThan(1 - (4 * chordTolerance(0)) / R)
  })

  it('ошибки', () => {
    expect(() => curveVertices((t) => [t, t], 1, 1)).toThrow()
    expect(() => curveVertices(() => [Number.NaN, 0], 0, 1)).toThrow()
    expect(() => curveVertices((t) => [t, t], 0, 1, { segments: 0 })).toThrow()
    expect(() => curveVertices((t) => [t, t], 0, 1, { tolerance: -1 })).toThrow()
  })
})

describe('тела вращения', () => {
  it('усечённый конус: объём, габариты, скругление', () => {
    const o = { radiusStart: 0.3, radiusEnd: 0.18, length: 0.5 }
    const mesh = buildMesh((b) => frustum(b, { ...o, lod: 0 }))
    const report = expectSolid(mesh)
    const exact = (Math.PI * o.length * (o.radiusStart ** 2 + o.radiusStart * o.radiusEnd + o.radiusEnd ** 2)) / 3
    expect(report.volume / exact).toBeLessThanOrEqual(1 + 1e-9)
    expect(report.volume / exact).toBeGreaterThan(1 - (4 * chordTolerance(0)) / o.radiusEnd)
    const bounds = meshBounds(mesh)
    expect(bounds.min.x).toBeCloseTo(0, 9)
    expect(bounds.max.x).toBeCloseTo(0.5, 6)
    expect(bounds.max.y).toBeCloseTo(0.3, 6)
    const beveled = expectSolid(buildMesh((b) => frustum(b, { ...o, bevel: 0.01, lod: 0 })))
    expect(beveled.volume).toBeLessThan(report.volume)
    expect(beveled.volume / report.volume).toBeGreaterThan(0.98)
    // Скругление больше возможного уменьшается, а не ломает построение.
    expectSolid(buildMesh((b) => frustum(b, { ...o, bevel: 1, lod: 1 })))
  })

  it('конус с вершиной и открытый торец', () => {
    const cone = expectSolid(buildMesh((b) => frustum(b, { radiusStart: 0.2, radiusEnd: 0, length: 0.6 })))
    expect(cone.volume / ((Math.PI * 0.04 * 0.6) / 3)).toBeCloseTo(1, 2)
    const apexFirst = expectSolid(buildMesh((b) => frustum(b, { radiusStart: 0, radiusEnd: 0.2, length: 0.6 })))
    expect(apexFirst.volume).toBeCloseTo(cone.volume, 9)
    const rounded = expectSolid(buildMesh((b) => frustum(b, { radiusStart: 0.2, radiusEnd: 0, length: 0.6, bevel: 0.01 })))
    expect(rounded.volume).toBeLessThan(cone.volume)
    expect(rounded.volume / cone.volume).toBeGreaterThan(0.99)
    // Открытый торец — незамкнутая оболочка (так и задумано).
    const open = analyzeMesh(buildMesh((b) => frustum(b, { radiusStart: 0.3, radiusEnd: 0.2, length: 0.4, capEnd: false })))
    expect(open.openEdges).toBeGreaterThan(0)
    expect(open.flippedTriangles).toBe(0)
  })

  it('усечённый конус: уровни детализации и ошибки', () => {
    expectLodMonotonic((lod) => buildMesh((b) => frustum(b, { radiusStart: 1.45, radiusEnd: 2.075, length: 1.2, bevel: 0.02, lod })))
    expect(() => buildMesh((b) => frustum(b, { radiusStart: -1, radiusEnd: 1, length: 1 }))).toThrow()
    expect(() => buildMesh((b) => frustum(b, { radiusStart: 0, radiusEnd: 0, length: 1 }))).toThrow()
    expect(() => buildMesh((b) => frustum(b, { radiusStart: 1, radiusEnd: 1, length: 0 }))).toThrow()
  })

  it('баллон: объём и габариты; шар как частный случай', () => {
    const r = 0.2
    const L = 0.9
    const mesh = buildMesh((b) => capsule(b, { radius: r, length: L, lod: 0 }))
    const report = expectSolid(mesh)
    const exact = Math.PI * r * r * (L - 2 * r) + (4 / 3) * Math.PI * r ** 3
    expect(report.volume / exact).toBeLessThanOrEqual(1 + 1e-9)
    expect(report.volume / exact).toBeGreaterThan(1 - (4 * chordTolerance(0)) / r)
    const bounds = meshBounds(mesh)
    expect(bounds.min.x).toBeCloseTo(0, 9)
    expect(bounds.max.x).toBeCloseTo(L, 6)
    expect(bounds.max.y).toBeCloseTo(r, 6)
    const ball = expectSolid(buildMesh((b) => capsule(b, { radius: r, length: 2 * r, lod: 0 })))
    expect(ball.volume / ((4 / 3) * Math.PI * r ** 3)).toBeLessThanOrEqual(1 + 1e-9)
    expect(ball.volume / ((4 / 3) * Math.PI * r ** 3)).toBeGreaterThan(1 - (4 * chordTolerance(0)) / r)
    expectLodMonotonic((lod) => buildMesh((b) => capsule(b, { radius: r, length: L, lod })))
    expect(() => buildMesh((b) => capsule(b, { radius: r, length: r }))).toThrow()
    expect(() => buildMesh((b) => capsule(b, { radius: 0, length: 1 }))).toThrow()
  })

  it('рефлектор: замкнутость, габариты, объём тонкой оболочки', () => {
    const D = 0.8
    const depth = 0.12
    const t = 0.004
    const mesh = buildMesh((b) => dish(b, { radius: D / 2, depth, thickness: t, lod: 0 }))
    const report = expectSolid(mesh)
    const bounds = meshBounds(mesh)
    expect(bounds.min.x).toBeCloseTo(-t, 6)
    expect(bounds.max.x).toBeLessThanOrEqual(depth + 1e-9)
    expect(bounds.max.x).toBeGreaterThan(depth - 0.002)
    expect(bounds.max.y).toBeGreaterThan(D / 2)
    expect(bounds.max.y).toBeLessThan(D / 2 + t)
    // Площадь параболоида x = a·r²: π/(6a²)·((1 + 4a²R²)^{3/2} − 1); объём оболочки ≈ площадь × толщина.
    const R = D / 2
    const a = depth / (R * R)
    const area = (Math.PI / (6 * a * a)) * ((1 + 4 * a * a * R * R) ** 1.5 - 1)
    expect(report.volume / (area * t)).toBeGreaterThan(0.98)
    expect(report.volume / (area * t)).toBeLessThan(1.02)
    // Фокусное расстояние вместо глубины даёт ту же чашу.
    const f = (R * R) / (4 * depth)
    expectSame(mesh, buildMesh((b) => dish(b, { radius: D / 2, focalLength: f, thickness: t, lod: 0 })))
    expectLodMonotonic((lod) => buildMesh((b) => dish(b, { radius: D / 2, depth, thickness: t, lod })))
    expect(() => buildMesh((b) => dish(b, { radius: D / 2, thickness: t }))).toThrow()
    expect(() => buildMesh((b) => dish(b, { radius: D / 2, depth, focalLength: f, thickness: t }))).toThrow()
    expect(() => buildMesh((b) => dish(b, { radius: D / 2, depth, thickness: 0 }))).toThrow()
  })

  it('сопло: замкнутость, горло, срез, объём стенки', () => {
    const o = { throatRadius: 0.04, exitRadius: 0.2, length: 0.35, thickness: 0.003 }
    const mesh = buildMesh((b) => nozzle(b, { ...o, lod: 0 }))
    const report = expectSolid(mesh)
    const bounds = meshBounds(mesh)
    expect(bounds.max.x).toBeCloseTo(o.length, 6)
    expect(bounds.max.y).toBeGreaterThan(o.exitRadius)
    expect(bounds.max.y).toBeLessThan(o.exitRadius + 2 * o.thickness)
    // Торец входа — в плоскости x = −1,5·Rt·sin 30°.
    expect(bounds.min.x).toBeCloseTo(-0.75 * o.throatRadius, 6)
    // Наименьший радиус вершин — горло.
    let rMin = Infinity
    for (let i = 0; i < mesh.positions.length / 3; i++) rMin = Math.min(rMin, radiusOf(mesh, i))
    expect(rMin).toBeGreaterThan(o.throatRadius - 1e-4)
    expect(rMin).toBeLessThan(o.throatRadius + 1e-4)
    // Тонкая стенка: объём ≈ толщина × половина площади (кромки малы).
    expect(report.volume / ((o.thickness * report.area) / 2)).toBeGreaterThan(0.95)
    expect(report.volume / ((o.thickness * report.area) / 2)).toBeLessThan(1.02)
    // Без сужающейся части сопло начинается в горле.
    const short = buildMesh((b) => nozzle(b, { ...o, inletAngle: 0, lod: 1 }))
    expectSolid(short)
    expect(meshBounds(short).min.x).toBeCloseTo(0, 9)
    expectLodMonotonic((lod) => buildMesh((b) => nozzle(b, { ...o, lod })))
    expect(() => buildMesh((b) => nozzle(b, { ...o, thickness: 0.02 }))).toThrow()
    expect(() => buildMesh((b) => nozzle(b, { ...o, exitRadius: 0.03 }))).toThrow()
    expect(() => buildMesh((b) => nozzle(b, { ...o, entranceAngle: 0.1, exitAngle: 0.2 }))).toThrow()
  })
})

// =============================================================================================

/** Объём тела вращения сектора span по многоугольнику сечения в плоскости (x, r): span·∬ r dA. */
function sectorVolume(poly: readonly (readonly [number, number])[], span: number): number {
  let m = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x0, y0] = poly[j]!
    const [x1, y1] = poly[i]!
    m += (x0 * y1 - x1 * y0) * (y0 + y1)
  }
  return (Math.abs(m) / 6) * span
}

/** Сечение панели без скругления по ломаной образующей: точные смещения отрезков. */
function panelSection(points: readonly (readonly [number, number])[], h0: number, h1: number): [number, number][] {
  const n = points.length
  const seg: [number, number][] = []
  for (let i = 0; i < n - 1; i++) {
    const dx = points[i + 1]![0] - points[i]![0]
    const dr = points[i + 1]![1] - points[i]![1]
    const len = Math.hypot(dx, dr)
    seg.push([-dr / len, dx / len])
  }
  const miter = (i: number): [number, number] => {
    const a = seg[Math.max(0, i - 1)]!
    const b = seg[Math.min(n - 2, i)]!
    const dot = a[0] * b[0] + a[1] * b[1]
    return [(a[0] + b[0]) / (1 + dot), (a[1] + b[1]) / (1 + dot)]
  }
  const lower: [number, number][] = []
  const upper: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const m = miter(i)
    lower.push([points[i]![0] + h0 * m[0], points[i]![1] + h0 * m[1]])
    upper.push([points[i]![0] + h1 * m[0], points[i]![1] + h1 * m[1]])
  }
  return [...lower, ...upper.reverse()]
}

describe('панель по поверхности вращения', () => {
  const R = 1.45
  const cyl: Generatrix = [
    [4.0, R],
    [5.2, R],
  ]

  it('цилиндр без скругления: точный объём, габариты, развёртка', () => {
    const span = 0.5
    const mesh = buildMesh((b) => revolvedPanel(b, { generatrix: cyl, azimuthStart: -0.25, azimuthEnd: 0.25, thickness: 0.012, offset: 0.02, bevel: 0, lod: 0 }))
    const report = expectSolid(mesh)
    const exact = (span / 2) * ((R + 0.032) ** 2 - (R + 0.02) ** 2) * 1.2
    expect(report.volume / exact).toBeCloseTo(1, 3)
    const bounds = meshBounds(mesh)
    expect(bounds.min.x).toBeCloseTo(4.0, 6)
    expect(bounds.max.x).toBeCloseTo(5.2, 6)
    expect(bounds.max.y).toBeCloseTo(R + 0.032, 5)
    expect(bounds.max.z).toBeCloseTo((R + 0.032) * Math.sin(0.25), 5)
    // Развёртка: u — длина дуги образующей (0…1,2), v — окружная длина дуги.
    let uMax = -Infinity
    let vMax = -Infinity
    for (let i = 0; i < mesh.uvs.length; i += 2) {
      uMax = Math.max(uMax, mesh.uvs[i]!)
      vMax = Math.max(vMax, mesh.uvs[i + 1]!)
    }
    expect(uMax).toBeGreaterThan(1.2 - 1e-6)
    expect(vMax).toBeGreaterThan(0.25 * (R + 0.02))
  })

  it('скругление рёбер уменьшает объём совсем немного и разделяет нормали только на изломах', () => {
    const sharp = analyzeMesh(buildMesh((b) => revolvedPanel(b, { generatrix: cyl, azimuthStart: 0, azimuthEnd: 0.6, thickness: 0.01, bevel: 0, lod: 0 })))
    const mesh = buildMesh((b) => revolvedPanel(b, { generatrix: cyl, azimuthStart: 0, azimuthEnd: 0.6, thickness: 0.01, bevel: 0.003, lod: 0 }))
    const report = expectSolid(mesh)
    expect(report.volume).toBeLessThan(sharp.volume)
    expect(report.volume / sharp.volume).toBeGreaterThan(0.98)
  })

  it('конус и ломаная с изломами: объём по теореме Паппа — Гульдина', () => {
    for (const points of [
      [
        [6.9, 1.45],
        [8.1, 2.075],
      ],
      [
        [3.4, 1.45],
        [6.9, 1.45],
        [8.1, 2.075],
        [9.0, 2.075],
      ],
      [
        [13.0, 2.07],
        [13.0, 1.27],
      ],
    ] as [number, number][][]) {
      const span = 0.7
      const mesh = buildMesh((b) => revolvedPanel(b, { generatrix: points, azimuthStart: 1, azimuthEnd: 1 + span, thickness: 0.015, offset: 0.01, bevel: 0, lod: 0 }))
      const report = expectSolid(mesh)
      expect(report.volume / sectorVolume(panelSection(points, 0.01, 0.025), span)).toBeCloseTo(1, 3)
    }
  })

  it('на изломе образующей нормали разделены, на гладкой — нет', () => {
    const kinked = buildMesh((b) =>
      revolvedPanel(b, {
        generatrix: [
          [0, 1],
          [1, 1],
          [2, 1.4],
        ],
        azimuthStart: 0,
        azimuthEnd: 0.5,
        thickness: 0.01,
        lod: 1,
      }),
    )
    expectSolid(kinked)
    // Вершины на изломе (x = 1 + смещение по нормали) — с двумя разными нормалями.
    const normalsAt = new Map<string, Vector3[]>()
    for (let i = 0; i < kinked.positions.length / 3; i++) {
      const key = `${kinked.positions[i * 3]!.toFixed(5)},${kinked.positions[i * 3 + 1]!.toFixed(5)},${kinked.positions[i * 3 + 2]!.toFixed(5)}`
      const list = normalsAt.get(key) ?? []
      list.push(new Vector3().fromArray(kinked.normals, i * 3))
      normalsAt.set(key, list)
    }
    let split = 0
    for (const list of normalsAt.values()) if (list.some((n) => n.dot(list[0]!) < 0.99)) split++
    expect(split).toBeGreaterThan(0)
    const smooth = buildMesh((b) =>
      revolvedPanel(b, { generatrix: { r: (x) => 1 + 0.1 * Math.sin(x), xStart: 0, xEnd: 2 }, azimuthStart: 0, azimuthEnd: 0.5, thickness: 0.01, lod: 1 }),
    )
    expectSolid(smooth)
  })

  it('контур outline как образующая, уровни детализации, ошибки', () => {
    const profile = outline(
      [
        { x: 3.4, y: 1.45 },
        { x: 6.9, y: 1.45, fillet: 0.08 },
        { x: 8.1, y: 2.075, fillet: 0.08 },
        { x: 9.0, y: 2.075 },
      ],
      { lod: 1 },
    )
    expectSolid(buildMesh((b) => revolvedPanel(b, { generatrix: profile, azimuthStart: 0.2, azimuthEnd: 0.9, thickness: 0.01, offset: 0.005, lod: 1 })))
    expectLodMonotonic((lod) => buildMesh((b) => revolvedPanel(b, { generatrix: cyl, azimuthStart: 0, azimuthEnd: 0.8, thickness: 0.01, bevel: 0.003, lod })))
    expect(() => buildMesh((b) => revolvedPanel(b, { generatrix: cyl, azimuthStart: 0, azimuthEnd: 7, thickness: 0.01 }))).toThrow()
    expect(() => buildMesh((b) => revolvedPanel(b, { generatrix: cyl, azimuthStart: 1, azimuthEnd: 0.5, thickness: 0.01 }))).toThrow()
    expect(() => buildMesh((b) => revolvedPanel(b, { generatrix: cyl, azimuthStart: 0, azimuthEnd: 0.5, thickness: 0 }))).toThrow()
    expect(() => buildMesh((b) => revolvedPanel(b, { generatrix: cyl, azimuthStart: 0, azimuthEnd: 0.5, thickness: 0.01, offset: -2 }))).toThrow()
    expect(() =>
      buildMesh((b) =>
        revolvedPanel(b, {
          generatrix: [
            [0, 1],
            [1, -1],
          ],
          azimuthStart: 0,
          azimuthEnd: 0.5,
          thickness: 0.01,
        }),
      ),
    ).toThrow()
  })

  it('детерминированность', () => {
    const make = () => buildMesh((b) => revolvedPanel(b, { generatrix: cyl, azimuthStart: 0, azimuthEnd: 0.8, thickness: 0.01, bevel: 0.002, lod: 1 }))
    expectSame(make(), make())
  })
})

// =============================================================================================

describe('гнутый лист', () => {
  const R = 1.45

  function hullPanel(lod: Lod, bevel?: number) {
    const porthole = circleAt(4.3, 0, 0.12, lod)
    const bolts = boltsAt(4.3, 0, 0.165, 16).map(([x, y]) => circleAt(x, y, 0.006, lod))
    const hatch = boxAt(4.7, -0.12, 4.95, 0.12, 0.02, lod)
    return { contour: boxAt(3.9, -0.3, 5.1, 0.3, 0.03, lod), holes: [porthole, ...bolts, hatch] }
  }

  it('цилиндр без скругления: точный объём листа с отверстиями', () => {
    const contour: [number, number][] = [
      [0, -0.3],
      [0.8, -0.3],
      [0.8, 0.3],
      [0, 0.3],
    ]
    const hole = circleAt(0.3, 0, 0.12, 0)
    const cut = boxAt(0.55, -0.1, 0.7, 0.1, 0, 0)
    const t = 0.004
    const o = 0.01
    const mesh = buildMesh((b) => bentPlate(b, { contour, holes: [hole, cut], radius: R, thickness: t, offset: o, bevel: 0, lod: 0 }))
    const report = expectSolid(mesh)
    const area = polyArea(contour) - polyArea(hole) - polyArea(cut)
    // Слой на радиусе ρ имеет площадь A·ρ/R: объём A·t·(R + o + t/2)/R.
    expect(report.volume / ((area * t * (R + o + t / 2)) / R)).toBeCloseTo(1, 3)
    const bounds = meshBounds(mesh)
    expect(bounds.min.x).toBeCloseTo(0, 6)
    expect(bounds.max.x).toBeCloseTo(0.8, 6)
    expect(bounds.max.y).toBeLessThanOrEqual(R + o + t + 1e-6)
    expect(bounds.max.z).toBeCloseTo((R + o + t) * Math.sin(0.3 / R), 5)
  })

  it('панель с иллюминатором, кольцом болтов и вырезом: замкнута, скругление, уровни', () => {
    for (const lod of LODS) {
      const mesh = buildMesh((b) => bentPlate(b, { ...hullPanel(lod), radius: R, thickness: 0.004, offset: 0.002, bevel: 0.0015, lod }))
      expectSolid(mesh)
    }
    const sharp = analyzeMesh(buildMesh((b) => bentPlate(b, { ...hullPanel(0), radius: R, thickness: 0.004, bevel: 0, lod: 0 })))
    const round = analyzeMesh(buildMesh((b) => bentPlate(b, { ...hullPanel(0), radius: R, thickness: 0.004, bevel: 0.0015, lod: 0 })))
    expect(round.volume).toBeLessThan(sharp.volume)
    expect(round.volume / sharp.volume).toBeGreaterThan(0.97)
    expectLodMonotonic((lod) => buildMesh((b) => bentPlate(b, { ...hullPanel(lod), radius: R, thickness: 0.004, lod })))
  })

  it('стрелка прогиба: середины всех рёбер верхней грани близки к цилиндру', () => {
    const lod = 1
    const t = 0.004
    const mesh = buildMesh((b) => bentPlate(b, { ...hullPanel(lod), radius: R, thickness: t, bevel: 0, lod }))
    const tol = chordTolerance(lod)
    const p = mesh.positions
    let worst = 0
    for (let k = 0; k < mesh.indices.length; k += 3) {
      for (let e = 0; e < 3; e++) {
        const a = mesh.indices[k + e]!
        const b = mesh.indices[k + ((e + 1) % 3)]!
        const ra = radiusOf(mesh, a)
        const rb = radiusOf(mesh, b)
        if (Math.abs(ra - (R + t)) > 1e-6 || Math.abs(rb - (R + t)) > 1e-6) continue
        const my = (p[a * 3 + 1]! + p[b * 3 + 1]!) / 2
        const mz = (p[a * 3 + 2]! + p[b * 3 + 2]!) / 2
        worst = Math.max(worst, R + t - Math.hypot(my, mz))
      }
    }
    expect(worst).toBeLessThanOrEqual(tol * 1.001)
    expect(worst).toBeGreaterThan(0)
  })

  it('точки развёртки на цилиндре и согласованная система для болтов', () => {
    const h = 0.006
    const p = unrolledPoint(4.3, 0.5, R, h)
    expect(p.x).toBeCloseTo(4.3, 12)
    expect(p.y).toBeCloseTo((R + h) * Math.cos(0.5 / R), 12)
    expect(p.z).toBeCloseTo((R + h) * Math.sin(0.5 / R), 12)
    const m = unrolledToWorld(4.3, 0.5, { radius: R }, h)
    const x = new Vector3()
    const y = new Vector3()
    const z = new Vector3()
    m.extractBasis(x, y, z)
    expect(x.x).toBeCloseTo(1, 12)
    expect(y.dot(new Vector3(0, Math.cos(0.5 / R), Math.sin(0.5 / R)))).toBeCloseTo(1, 12)
    expect(z.dot(new Vector3(0, -Math.sin(0.5 / R), Math.cos(0.5 / R)))).toBeCloseTo(1, 12)
    expect(m.determinant()).toBeCloseTo(1, 12)
    expect(new Vector3().setFromMatrixPosition(m).distanceTo(p)).toBeLessThan(1e-12)
    // Обратное отображение.
    const [ux, uy] = surfaceToUnrolled(4.3, 0.5 / R, R)
    expect(ux).toBeCloseTo(4.3, 12)
    expect(uy).toBeCloseTo(0.5, 12)
    // Центр каждого отверстия под болт — на оси отверстия в листе: вершины стенки отверстия равноудалены от неё.
    const lod = 0
    const t = 0.004
    const centres = boltsAt(4.3, 0, 0.165, 16)
    const holes = centres.map(([cx, cy]) => circleAt(cx, cy, 0.006, lod))
    const mesh = buildMesh((b) => bentPlate(b, { contour: boxAt(3.9, -0.3, 4.7, 0.3, 0.02, lod), holes, radius: R, thickness: t, bevel: 0, lod }))
    const frame = unrolledToWorld(centres[3]![0], centres[3]![1], R, t)
    const inv = new Matrix4().copy(frame).invert()
    const local = new Vector3()
    let found = 0
    for (let i = 0; i < mesh.positions.length / 3; i++) {
      local.fromArray(mesh.positions, i * 3).applyMatrix4(inv)
      const rho = Math.hypot(local.x, local.z)
      // Верхняя грань изогнута: в 6 мм от оси отверстия она ниже касательной плоскости на ρ²/2R ≈ 1,2·10⁻⁵ м.
      if (rho < 0.0065 && Math.abs(local.y) < 5e-5) {
        found++
        expect(rho).toBeGreaterThan(0.0059)
      }
    }
    expect(found).toBeGreaterThanOrEqual(circleContour(0.006, lod).length)
  })

  it('конус: развёртка изометрична, отображения взаимно обратны', () => {
    const cone: Generatrix = [
      [6.9, 1.45],
      [8.1, 2.075],
    ]
    const slant = Math.hypot(1.2, 0.625)
    const origin: [number, number] = [6.9 + slant / 2, 1.75 * 0.8]
    const surface = { generatrix: cone, origin }
    // Окружность радиуса ρ вокруг опорной точки сохраняет длину.
    const rho = 0.15
    const ring = circleAt(origin[0], origin[1], rho, 0, 256)
    let perimeter = 0
    const centre = unrolledPoint(origin[0], origin[1], surface)
    for (let i = 0; i < ring.length; i++) {
      const a = unrolledPoint(ring[i]![0], ring[i]![1], surface)
      const b = unrolledPoint(ring[(i + 1) % ring.length]![0], ring[(i + 1) % ring.length]![1], surface)
      perimeter += a.distanceTo(b)
      // Хорда до центра чуть короче геодезической ρ.
      expect(a.distanceTo(centre) / rho).toBeGreaterThan(0.997)
      expect(a.distanceTo(centre) / rho).toBeLessThanOrEqual(1 + 1e-9)
    }
    expect(perimeter / (2 * Math.PI * rho)).toBeCloseTo(1, 3)
    // Точки лежат на конусе.
    for (const [x, y] of [
      [origin[0] - 0.3, origin[1] + 0.4],
      [origin[0] + 0.5, origin[1] - 0.2],
    ] as [number, number][]) {
      const p = unrolledPoint(x, y, surface)
      const r = Math.hypot(p.y, p.z)
      expect(r).toBeCloseTo(1.45 + ((p.x - 6.9) * 0.625) / 1.2, 9)
      const back = surfaceToUnrolled(p.x, Math.atan2(p.z, p.y), surface)
      expect(back[0]).toBeCloseTo(x, 9)
      expect(back[1]).toBeCloseTo(y, 9)
    }
    // Лист на конусе замкнут; объём ≈ площадь × толщина.
    const contour = boxAt(origin[0] - 0.4, origin[1] - 0.35, origin[0] + 0.4, origin[1] + 0.35, 0.03, 0)
    const hole = circleAt(origin[0], origin[1], 0.12, 0)
    const b = buildMesh((bb) => {
      const s = bentPlate(bb, { contour, holes: [hole], generatrix: cone, thickness: 0.004, bevel: 0, lod: 0 })
      expect(s.origin).toEqual(origin)
    })
    const report = expectSolid(b)
    const area = polyArea(contour) - polyArea(hole)
    expect(report.volume / (area * 0.004)).toBeGreaterThan(0.99)
    expect(report.volume / (area * 0.004)).toBeLessThan(1.01)
    // Без опорной точки на конусе отображение не угадывается.
    expect(() => unrolledToWorld(7.5, 0, { generatrix: cone })).toThrow()
  })

  it('ошибки контура', () => {
    const square: [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]
    const mk = (o: Partial<Parameters<typeof bentPlate>[1]>) => () =>
      buildMesh((b) => bentPlate(b, { contour: square, radius: R, thickness: 0.004, ...o }))
    expect(mk({ holes: [circleAt(2, 2, 0.1)] })).toThrow()
    expect(mk({ holes: [circleAt(0.5, 0.5, 0.2), circleAt(0.7, 0.5, 0.2)] })).toThrow()
    expect(mk({ holes: [circleAt(0.95, 0.5, 0.1)] })).toThrow()
    expect(mk({ holes: [circleAt(0.5, 0.5, 0.3), circleAt(0.5, 0.5, 0.1)] })).toThrow(/внутри отверстия/)
    expect(
      mk({
        contour: [
          [0, 0],
          [1, 1],
          [1, 0],
          [0, 1],
        ],
      }),
    ).toThrow()
    expect(mk({ thickness: 0 })).toThrow()
    expect(mk({ generatrix: [[0, 1], [1, 1]] })).toThrow()
    expect(mk({ radius: undefined })).toThrow()
    expect(
      mk({
        contour: [
          [0, 0],
          [1, 0],
        ],
      }),
    ).toThrow()
  })

  it('детерминированность и проверка случайными листами', () => {
    const make = () => buildMesh((b) => bentPlate(b, { ...hullPanel(1), radius: R, thickness: 0.004, lod: 1 }))
    expectSame(make(), make())
    const rng = new Rng('kit-shell-bent-plate')
    for (let trial = 0; trial < 40; trial++) {
      // Звёздчатый контур вокруг (cx, cy) и непересекающиеся круглые отверстия.
      const cx = rng.range(-2, 2)
      const cy = rng.range(-1, 1)
      const n = 5 + rng.int(14)
      const base = rng.range(0.15, 0.6)
      const contour: [number, number][] = []
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng.jitter(0.5 / n)
        const r = base * rng.range(0.75, 1.15)
        contour.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
      }
      const holes: [number, number][][] = []
      const placed: [number, number, number][] = []
      for (let k = 0; k < rng.int(4); k++) {
        const hr = rng.range(0.01, 0.15) * base
        const hx = cx + rng.jitter(0.35 * base)
        const hy = cy + rng.jitter(0.35 * base)
        if (Math.hypot(hx - cx, hy - cy) + hr > 0.55 * base) continue
        if (placed.some(([px, py, pr]) => Math.hypot(px - hx, py - hy) < pr + hr + 0.005)) continue
        placed.push([hx, hy, hr])
        holes.push(circleAt(hx, hy, hr, rng.pick([0, 1, 2, 3] as const)))
      }
      const lod = rng.pick([0, 1, 2, 3] as const)
      const thickness = rng.range(0.001, 0.01)
      const bevel = rng.chance(0.3) ? 0 : rng.range(0, 0.5) * thickness
      const onCone = rng.chance(0.4)
      const radius = rng.range(0.8, 2.5)
      const mesh = buildMesh((b) => {
        if (onCone) {
          const slope = rng.range(-0.4, 0.6)
          const x0 = cx - 1.5
          bentPlate(b, {
            contour,
            holes,
            generatrix: [
              [x0, radius],
              [x0 + 3, radius + 3 * slope],
            ],
            thickness,
            bevel,
            offset: rng.range(0, 0.02),
            lod,
          })
        } else {
          bentPlate(b, { contour, holes, radius, thickness, bevel, offset: rng.range(0, 0.02), lod })
        }
      })
      const report = expectSolid(mesh)
      expect(report.volume / ((polyArea(contour) - holes.reduce((s, h) => s + polyArea(h), 0)) * thickness)).toBeGreaterThan(0.85)
    }
  })
})

// =============================================================================================

describe('шум', () => {
  const samples = (fn: (x: number, y: number) => number, count = 4000, scale = 37) => {
    const rng = new Rng('noise-samples')
    const values: number[] = []
    for (let i = 0; i < count; i++) values.push(fn(rng.range(-scale, scale), rng.range(-scale, scale)))
    return values
  }
  const stats = (v: number[]) => {
    const mean = v.reduce((s, x) => s + x, 0) / v.length
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / v.length)
    return { mean, sd, min: Math.min(...v), max: Math.max(...v) }
  }

  it('диапазон, среднее, разброс', () => {
    const fields: [string, (x: number, y: number) => number][] = [
      ['value2', (x, y) => valueNoise2(x, y, 7)],
      ['value3', (x, y) => valueNoise3(x, y, x * 0.37 - y * 0.21, 7)],
      ['gradient2', (x, y) => gradientNoise2(x, y, 7)],
      ['gradient3', (x, y) => gradientNoise3(x, y, x * 0.37 - y * 0.21, 7)],
      ['fbm2', (x, y) => fbm2(x, y, { seed: 7, octaves: 5 })],
      ['fbm3', (x, y) => fbm3(x, y, 0.5 * x, { seed: 7, octaves: 3 })],
      ['ridged', (x, y) => fbm2(x, y, { seed: 7, basis: 'ridged' })],
      ['valueFbm', (x, y) => fbm2(x, y, { seed: 7, basis: 'value' })],
    ]
    for (const [name, fn] of fields) {
      const s = stats(samples(fn))
      expect(s.min, name).toBeGreaterThanOrEqual(-1)
      expect(s.max, name).toBeLessThanOrEqual(1)
      expect(s.sd, name).toBeGreaterThan(0.08)
      if (name !== 'ridged') expect(Math.abs(s.mean), name).toBeLessThan(0.05)
    }
    // Градиентный шум равен нулю в узлах решётки.
    expect(Math.abs(gradientNoise2(3, -5, 1))).toBe(0)
    expect(Math.abs(gradientNoise3(3, -5, 2, 1))).toBe(0)
  })

  it('детерминированность, зависимость от зерна, непрерывность', () => {
    const a = samples((x, y) => gradientNoise2(x, y, 11), 500)
    const b = samples((x, y) => gradientNoise2(x, y, 11), 500)
    const c = samples((x, y) => gradientNoise2(x, y, 12), 500)
    expect(a).toEqual(b)
    let corr = 0
    for (let i = 0; i < a.length; i++) corr += a[i]! * c[i]!
    expect(Math.abs(corr / a.length)).toBeLessThan(0.05)
    const rng = new Rng('continuity')
    for (let i = 0; i < 300; i++) {
      const x = rng.range(-20, 20)
      const y = rng.range(-20, 20)
      for (const fn of [valueNoise2, gradientNoise2]) expect(Math.abs(fn(x + 1e-5, y, 3) - fn(x, y, 3))).toBeLessThan(1e-3)
      expect(Math.abs(gradientNoise3(x, y + 1e-5, 0.3, 3) - gradientNoise3(x, y, 0.3, 3))).toBeLessThan(1e-3)
    }
  })

  it('периодические варианты повторяются по x', () => {
    const rng = new Rng('periodic')
    const cell = { f1: 0, f2: 0, id: 0 }
    const cell2 = { f1: 0, f2: 0, id: 0 }
    for (let i = 0; i < 300; i++) {
      const x = rng.range(-10, 10)
      const y = rng.range(-10, 10)
      const z = rng.range(-10, 10)
      const P = 1 + rng.int(12)
      expect(valueNoise2Periodic(x + P, y, P, 5)).toBeCloseTo(valueNoise2Periodic(x, y, P, 5), 12)
      expect(gradientNoise2Periodic(x + P, y, P, 5)).toBeCloseTo(gradientNoise2Periodic(x, y, P, 5), 12)
      expect(gradientNoise3Periodic(x - 2 * P, y, z, P, 5)).toBeCloseTo(gradientNoise3Periodic(x, y, z, P, 5), 12)
      expect(fbm2(x + P, y, { seed: 5, period: P, lacunarity: 2.3 })).toBeCloseTo(fbm2(x, y, { seed: 5, period: P, lacunarity: 2.3 }), 12)
      worley2Periodic(x + P, y, P, 5, cell)
      worley2Periodic(x, y, P, 5, cell2)
      expect(cell.f1).toBeCloseTo(cell2.f1, 12)
      expect(cell.f2).toBeCloseTo(cell2.f2, 12)
      expect(cell.id).toBe(cell2.id)
    }
    expect(() => gradientNoise2Periodic(0.5, 0.5, 2.5, 1)).toThrow()
    expect(() => valueNoise2Periodic(0.5, 0.5, 0, 1)).toThrow()
    expect(() => fbm2(0.5, 0.5, { seed: 1, octaves: 0 })).toThrow()
  })

  it('шум Уорли: F1 ≤ F2, точные расстояния, идентификатор ячейки', () => {
    const rng = new Rng('worley')
    const out = { f1: 0, f2: 0, id: 0 }
    const f1s: number[] = []
    for (let i = 0; i < 2000; i++) {
      const x = rng.range(-30, 30)
      const y = rng.range(-30, 30)
      worley2(x, y, 9, out)
      expect(out.f1).toBeGreaterThanOrEqual(0)
      expect(out.f2).toBeGreaterThanOrEqual(out.f1)
      expect(out.f1).toBeLessThan(1.5)
      f1s.push(out.f1)
      // Перебор 7 × 7 ячеек даёт то же самое.
      if (i < 200) {
        const id = out.id
        const f1 = out.f1
        const near = worley2(x + 1e-7, y, 9)
        if (near.f2 - near.f1 > 1e-4) expect(near.id).toBe(id)
        expect(near.f1).toBeCloseTo(f1, 6)
      }
    }
    const s = stats(f1s)
    expect(s.mean).toBeGreaterThan(0.3)
    expect(s.mean).toBeLessThan(0.6)
    expect(worley2(1.5, 2.5, 3)).toEqual(worley2(1.5, 2.5, 3))
  })
})

// =============================================================================================

describe('деформации', () => {
  it('объём и площадь совпадают с проверкой сетки', () => {
    const mesh = buildMesh((b) => sphere(b, 0.7, 1))
    const report = analyzeMesh(mesh)
    expect(meshVolume(mesh)).toBeCloseTo(report.volume, 9)
    expect(meshArea(mesh)).toBeCloseTo(report.area, 9)
  })

  it('смещение по нормалям: шар растёт, жёсткие рёбра не расходятся', () => {
    const mesh = buildMesh((b) => sphere(b, 1, 1))
    const grown = displaceAlongNormals(mesh, () => 0.1)
    const report = expectSolid(grown)
    expect(report.volume / meshVolume(buildMesh((b) => sphere(b, 1.1, 1)))).toBeCloseTo(1, 2)
    const box = buildMesh((b) => roundedBox(b, { size: [0.4, 0.3, 0.2] }))
    expectSolid(displaceAlongNormals(box, () => 0.01))
    // Без склейки копии вершин на рёбрах расходятся — сетка рвётся.
    expect(analyzeMesh(displaceAlongNormals(box, () => 0.01, { weld: false })).openEdges).toBeGreaterThan(0)
    expect(() => displaceAlongNormals(box, () => Number.NaN)).toThrow()
  })

  it('пересчёт нормалей сохраняет жёсткие рёбра и сглаживает гладкое', () => {
    const box = recomputeNormals(buildMesh((b) => roundedBox(b, { size: [0.4, 0.3, 0.2] })))
    expectSolid(box)
    for (let i = 0; i < box.normals.length; i += 3) {
      const m = Math.max(Math.abs(box.normals[i]!), Math.abs(box.normals[i + 1]!), Math.abs(box.normals[i + 2]!))
      expect(m).toBeCloseTo(1, 9)
    }
    // Шар: нормали радиальны.
    const ball = recomputeNormals(buildMesh((b) => sphere(b, 0.5, 2)), { creaseAngle: Math.PI / 4 })
    expectSolid(ball)
    for (let i = 0; i < ball.normals.length; i += 3) {
      const p = new Vector3().fromArray(ball.positions, i).normalize()
      expect(p.dot(new Vector3().fromArray(ball.normals, i))).toBeGreaterThan(0.99)
    }
    // Цилиндр с торцами: торцы остаются плоскими (нормаль по оси), бок — радиальным.
    const cyl = recomputeNormals(buildMesh((b) => cylinder(b, { radius: 0.2, length: 0.5, lod: 2 })))
    expectSolid(cyl)
    let axial = 0
    let radial = 0
    for (let i = 0; i < cyl.normals.length; i += 3) {
      if (Math.abs(Math.abs(cyl.normals[i]!) - 1) < 1e-9) axial++
      else if (Math.abs(cyl.normals[i]!) < 1e-9) radial++
    }
    expect(axial + radial).toBe(cyl.normals.length / 3)
    expect(axial).toBeGreaterThan(0)
    expect(radial).toBeGreaterThan(0)
  })

  it('измельчение сохраняет согласованность сетки', () => {
    const mesh = buildMesh((b) => roundedBox(b, { size: [0.4, 0.3, 0.2], radius: 0.02, lod: 2 }))
    const fine = refineMesh(mesh, (ax, ay, az, bx, by, bz) => Math.hypot(ax - bx, ay - by, az - bz) > 0.05)
    expect(triangles(fine)).toBeGreaterThan(triangles(mesh))
    const report = expectSolid(fine)
    expect(report.volume).toBeCloseTo(analyzeMesh(mesh).volume, 9)
  })

  it('разрез линиями уровня: сетка согласована, объём сохраняется, части не шире шага', () => {
    const slice = (mesh: MeshData, field: (x: number, y: number, z: number) => number, step: number) => {
      const pos: number[] = Array.from(mesh.positions)
      const nrm: number[] = Array.from(mesh.normals)
      const uv: number[] = Array.from(mesh.uvs)
      const f: number[] = []
      for (let i = 0; i < pos.length; i += 3) f.push(field(pos[i]!, pos[i + 1]!, pos[i + 2]!))
      const fieldBefore = f.length
      const calls = new Set<string>()
      const tris = sliceTriangles(mesh.indices, f, step, (lo, hi, t) => {
        expect(f[lo]!).toBeLessThan(f[hi]!)
        expect(t).toBeGreaterThan(0)
        expect(t).toBeLessThan(1)
        const key = `${lo},${hi},${t}`
        expect(calls.has(key)).toBe(false)
        calls.add(key)
        const m = pos.length / 3
        for (let k = 0; k < 3; k++) pos.push(pos[lo * 3 + k]! + (pos[hi * 3 + k]! - pos[lo * 3 + k]!) * t)
        nrm.push(nrm[lo * 3]!, nrm[lo * 3 + 1]!, nrm[lo * 3 + 2]!)
        uv.push(uv[lo * 2]!, uv[lo * 2 + 1]!)
        return m
      })
      expect(f.length).toBe(pos.length / 3)
      expect(f.length).toBeGreaterThan(fieldBefore)
      const sliced: MeshData = { positions: new Float32Array(pos), normals: new Float32Array(nrm), uvs: new Float32Array(uv), indices: new Uint32Array(tris) }
      const report = expectSolid(sliced)
      expect(report.volume / analyzeMesh(mesh).volume).toBeCloseTo(1, 6)
      expect(report.area / analyzeMesh(mesh).area).toBeCloseTo(1, 6)
      // Каждая часть лежит между соседними уровнями (с допуском прилипания 1 %).
      for (let t = 0; t < tris.length; t += 3) {
        const a = f[tris[t]!]!
        const b = f[tris[t + 1]!]!
        const c = f[tris[t + 2]!]!
        expect(Math.max(a, b, c) - Math.min(a, b, c)).toBeLessThanOrEqual(step * 1.02 + 1e-12)
      }
      return sliced
    }
    // Брусок со скруглёнными рёбрами (вершины на рёбрах продублированы) — поперёк длинной стороны.
    const box = buildMesh((b) => roundedBox(b, { size: [0.05, 0.01, 1], radius: 0.003, lod: 1 }))
    const boxSliced = slice(box, (_x, _y, z) => z, 0.01)
    // Длинная полоса: число треугольников растёт линейно с числом полос, а не степенно.
    expect(triangles(boxSliced)).toBeLessThan(triangles(box) + 120 * 100)
    // Шар — по наклонному полю, шаг, кратный расстоянию между вершинами, и поле с вершинами на уровнях.
    const ball = buildMesh((b) => sphere(b, 0.3, 2))
    slice(ball, (x, y, z) => 0.3 * x + 0.5 * y - 0.8 * z, 0.037)
    slice(ball, (_x, y) => y, 0.05)
    const sameBall = buildMesh((b) => sphere(b, 0.3, 2))
    const fBall = Array.from({ length: sameBall.positions.length / 3 }, (_, i) => sameBall.positions[i * 3 + 1]!)
    // Шаг больше размаха — разрезов нет.
    expect(sliceTriangles(sameBall.indices, fBall, 10, () => -1)).toEqual(Array.from(sameBall.indices))
    expect(() => sliceTriangles(sameBall.indices, fBall, 0, () => -1)).toThrow(/шаг/)
    expect(() => sliceTriangles(sameBall.indices, fBall, Number.NaN, () => -1)).toThrow(/шаг/)
  })

  it('изгиб плоской заготовки по цилиндру', () => {
    const R = 1.45
    const t = 0.01
    const flat = buildMesh((b) => b.withTransform(new Matrix4().makeTranslation(0.2, t / 2, 0), () => roundedBox(b, { size: [0.4, t, 0.8] })))
    const bent = bendMesh(flat, { radius: R, lod: 0 })
    const report = expectSolid(bent)
    for (let i = 0; i < bent.positions.length / 3; i++) {
      const r = radiusOf(bent, i)
      expect(r).toBeGreaterThan(R - 1e-6)
      expect(r).toBeLessThan(R + t + 1e-6)
    }
    // Слой y ∈ [0, t] вытягивается в (R + y)/R раз: объём × (R + t/2)/R.
    expect(report.volume / (0.4 * t * 0.8 * ((R + t / 2) / R))).toBeCloseTo(1, 3)
    expect(() => bendMesh(flat, { radius: 0 })).toThrow()
    expect(() => bendMesh(flat, { radius: 0.001 })).toThrow()
  })

  it('изгиб длинной полосы (хомут почти на всю окружность): линейный бюджет и стрелка хорд', () => {
    const r = 0.2
    const t = 0.0015
    const L = 2 * Math.PI * r * 0.94
    const counts: number[] = []
    for (const lod of LODS) {
      const flat = buildMesh((b) => b.withTransform(new Matrix4().makeTranslation(0, t / 2, 0), () => roundedBox(b, { size: [0.03, t, L], radius: 0.0006, lod })))
      const bent = bendMesh(flat, { radius: r, lod })
      const report = expectSolid(bent)
      counts.push(triangles(bent))
      // Объём слоя растёт в (R + t/2)/R раз; огранка уменьшает его на Δφ²/6 ≈ 1,07·(допуск / R).
      const tol = chordTolerance(lod)
      const ratio = report.volume / (analyzeMesh(flat).volume * ((r + t / 2) / r))
      expect(ratio).toBeLessThan(1 + 1e-4)
      expect(ratio).toBeGreaterThan(1 - (1.5 * tol) / r)
      // Рёбра между вершинами одного радиуса (внешняя и внутренняя грани): стрелка хорды не больше допуска.
      const idx = bent.indices
      let checked = 0
      for (let k = 0; k < idx.length; k += 3) {
        for (let e = 0; e < 3; e++) {
          const a = idx[k + e]!
          const b = idx[k + ((e + 1) % 3)]!
          const ra = radiusOf(bent, a)
          if (Math.abs(ra - radiusOf(bent, b)) > 1e-7 || Math.abs(ra - r) > 1e-6) continue
          const my = (bent.positions[a * 3 + 1]! + bent.positions[b * 3 + 1]!) / 2
          const mz = (bent.positions[a * 3 + 2]! + bent.positions[b * 3 + 2]!) / 2
          expect(ra - Math.hypot(my, mz)).toBeLessThan(tol)
          checked++
        }
      }
      expect(checked).toBeGreaterThan(100)
    }
    // Раньше деление рёбер пополам давало здесь ~50 000 треугольников на уровне 0.
    expect(counts[0]!).toBeLessThan(6000)
    for (let i = 0; i < 3; i++) expect(counts[i]!).toBeGreaterThan(counts[i + 1]!)
  })

  /** Наибольшее отклонение середины хорды каждого ребра от образа середины ребра заготовки. */
  function bendChordError(bent: MeshData, R: number): number {
    const p = bent.positions
    const idx = bent.indices
    let worst = 0
    const flat = (i: number): [number, number, number] => {
      const y = p[i * 3 + 1]!
      const z = p[i * 3 + 2]!
      return [p[i * 3]!, Math.hypot(y, z) - R, Math.atan2(z, y) * R]
    }
    for (let k = 0; k < idx.length; k += 3) {
      for (let e = 0; e < 3; e++) {
        const a = idx[k + e]!
        const b = idx[k + ((e + 1) % 3)]!
        const fa = flat(a)
        const fb = flat(b)
        const my = (fa[1] + fb[1]) / 2
        const mz = (fa[2] + fb[2]) / 2
        const ey = (R + my) * Math.cos(mz / R) - (p[a * 3 + 1]! + p[b * 3 + 1]!) / 2
        const ez = (R + my) * Math.sin(mz / R) - (p[a * 3 + 2]! + p[b * 3 + 2]!) / 2
        worst = Math.max(worst, Math.hypot(ey, ez))
      }
    }
    return worst
  }

  it('изгиб толстой детали с наклонной гранью: хорды наклонных рёбер тоже в допуске', () => {
    // Клин: в сечении y–z треугольник (основание 0,2 м по z, высота 0,08 м по y), вдоль x — 0,1 м.
    const R = 0.5
    const wedge = buildMesh((b) => {
      const pts: [number, number][] = [
        [0, -0.1],
        [0, 0.1],
        [0.08, 0],
      ]
      const n = [new Vector3(), new Vector3(), new Vector3()]
      // Боковые грани (по три точки на торцах x = 0 и x = 0,1) — каждая своей нормалью.
      for (let i = 0; i < 3; i++) {
        const [y0, z0] = pts[i]!
        const [y1, z1] = pts[(i + 1) % 3]!
        // Контур в плоскости (y, z) обходится по часовой стрелке: наружная нормаль стороны — (−Δz, Δy).
        n[i]!.set(0, -(z1 - z0), y1 - y0).normalize()
        const nn = n[i]!
        const a = b.vertex(0, y0, z0, nn.x, nn.y, nn.z, 0, 0)
        const c = b.vertex(0.1, y0, z0, nn.x, nn.y, nn.z, 0.1, 0)
        const d = b.vertex(0.1, y1, z1, nn.x, nn.y, nn.z, 0.1, 1)
        const e = b.vertex(0, y1, z1, nn.x, nn.y, nn.z, 0, 1)
        b.quad(a, c, d, e)
      }
      const s0 = pts.map(([y, z]) => b.vertex(0, y, z, -1, 0, 0, y, z))
      b.tri(s0[0]!, s0[1]!, s0[2]!)
      const s1 = pts.map(([y, z]) => b.vertex(0.1, y, z, 1, 0, 0, y, z))
      b.tri(s1[0]!, s1[2]!, s1[1]!)
    })
    expectSolid(wedge)
    const tol = 0.0005
    const bent = bendMesh(wedge, { radius: R, tolerance: tol })
    expectSolid(bent)
    // Одни разрезы поперёк дают здесь отклонение ~1,4 мм: наклонные рёбра доделены пополам.
    expect(bendChordError(bent, R)).toBeLessThan(tol * 1.001)
    // Тонкая полоса: все рёбра, включая диагонали боковых граней, в допуске.
    const strap = buildMesh((b) => roundedBox(b, { size: [0.03, 0.0015, 1.1], radius: 0.0006, lod: 0 }))
    expect(bendChordError(bendMesh(strap, { radius: 0.2, lod: 0 }), 0.2)).toBeLessThan(chordTolerance(0) * 1.001)
    // Точный образ клина: объём = ∫ (R + y)/R по сечению × длина; огранка — в пределах долей процента.
    const exact = 0.1 * (0.5 * 0.2 * 0.08) * ((R + 0.08 / 3) / R)
    expect(analyzeMesh(bent).volume / exact).toBeCloseTo(1, 2)
  })

  it('сужение и закрутка', () => {
    const cyl = buildMesh((b) => cylinder(b, { radius: 1, length: 2, lod: 1 }))
    const tapered = taperMesh(cyl, { start: 0, end: 2, scaleEnd: 0.5 })
    const report = expectSolid(tapered)
    const ratio = meshVolume(cyl) / (Math.PI * 2)
    expect(report.volume / (((Math.PI * 2) / 3) * (1 + 0.5 + 0.25) * ratio)).toBeCloseTo(1, 3)
    const bar = refineMesh(buildMesh((b) => roundedBox(b, { size: [1, 0.1, 0.05] })), (ax, ay, az, bx, by, bz) => Math.hypot(ax - bx, ay - by, az - bz) > 0.02)
    const twisted = twistMesh(bar, { angle: Math.PI / 2, start: -0.5, end: 0.5 })
    const t = expectSolid(twisted)
    expect(t.volume / meshVolume(bar)).toBeCloseTo(1, 2)
    expect(() => taperMesh(cyl, { start: 1, end: 1, scaleEnd: 1 })).toThrow()
    expect(() => twistMesh(cyl, { angle: 1, start: 2, end: 1 })).toThrow()
  })
})

// =============================================================================================

describe('мат ЭВТИ', () => {
  const base = {
    radius: 1.0,
    xStart: 1.4,
    xEnd: 2.3,
    azimuthStart: -0.45,
    azimuthEnd: 0.45,
  }

  function expectSheet(mesh: MeshData, radiusAt: (x: number) => number) {
    expectFinite(mesh)
    const report = analyzeMesh(mesh)
    expect(report.flippedTriangles).toBe(0)
    expect(report.degenerateTriangles).toBe(0)
    expect(report.nonManifoldEdges).toBe(0)
    expect(report.maxNormalLengthError).toBeLessThan(1e-5)
    // Открытые рёбра — только по краю, и край прижат к поверхности.
    const open = openEdgeList(mesh)
    expect(open.length).toBeGreaterThan(0)
    for (const [a, b] of open) {
      for (const v of [a, b]) {
        const h = radiusOf(mesh, v) - radiusAt(mesh.positions[v * 3]!)
        expect(h).toBeLessThan(0.0002)
        expect(h).toBeGreaterThan(-0.002)
      }
    }
    // Мат не проваливается в поверхность и не улетает.
    for (let i = 0; i < mesh.positions.length / 3; i++) {
      const h = radiusOf(mesh, i) - radiusAt(mesh.positions[i * 3]!)
      expect(h).toBeGreaterThan(-0.002)
      expect(h).toBeLessThan(0.05)
    }
    return report
  }

  it('мат на цилиндре: край у поверхности, габариты, развёртка', () => {
    const mesh = buildMesh((b) => blanketPanel(b, { ...base, rng: new Rng('blanket-a'), lod: 1 }))
    expectSheet(mesh, () => 1.0)
    const bounds = meshBounds(mesh)
    expect(bounds.min.x).toBeGreaterThan(1.4 - 0.005)
    expect(bounds.max.x).toBeLessThan(2.3 + 0.005)
    expect(bounds.max.z).toBeLessThan(1.05 * Math.sin(0.45) + 0.005)
    expect(bounds.max.y).toBeGreaterThan(1.0 + 0.012)
    let uMin = Infinity
    let uMax = -Infinity
    for (let i = 0; i < mesh.uvs.length; i += 2) {
      uMin = Math.min(uMin, mesh.uvs[i]!)
      uMax = Math.max(uMax, mesh.uvs[i]!)
    }
    expect(uMin).toBeCloseTo(1.4, 6)
    expect(uMax).toBeCloseTo(2.3, 6)
  })

  it('мат на конусе и на торце; подложка поднимает ткань', () => {
    const cone: Generatrix = [
      [0.3, 0.675],
      [1.3, 1.0],
    ]
    const rAt = (x: number) => 0.675 + ((x - 0.3) * 0.325) / 1.0
    const mesh = buildMesh((b) => blanketPanel(b, { generatrix: cone, azimuthStart: 1.0, azimuthEnd: 2.2, rng: new Rng('blanket-cone'), lod: 1 }))
    // На конусе высота над поверхностью меряется по нормали; по радиусу при той же x — почти так же.
    expectSheet(mesh, rAt)
    // Торец (плоское кольцо): образующая идёт к оси, нормаль смотрит в +X.
    const face = buildMesh((b) =>
      blanketPanel(b, {
        generatrix: [
          [13.0, 2.0],
          [13.0, 1.3],
        ],
        azimuthStart: 0,
        azimuthEnd: 0.6,
        rng: new Rng('blanket-face'),
        lod: 2,
      }),
    )
    const fr = analyzeMesh(face)
    expect(fr.flippedTriangles).toBe(0)
    expect(meshBounds(face).max.x).toBeGreaterThan(13.01)
    expect(meshBounds(face).min.x).toBeGreaterThan(13.0 - 0.002)
    // Подложка: бугор под матом.
    const flat = buildMesh((b) => blanketPanel(b, { ...base, rng: new Rng('u'), lod: 2 }))
    const bump = buildMesh((b) =>
      blanketPanel(b, { ...base, rng: new Rng('u'), lod: 2, underlay: (x, az) => 0.03 * Math.exp(-(((x - 1.85) / 0.1) ** 2) - (az / 0.1) ** 2) }),
    )
    expect(meshBounds(bump).max.y).toBeGreaterThan(meshBounds(flat).max.y + 0.02)
  })

  it('уровни детализации, складки только на 0–1, детерминированность', () => {
    const make = (lod: Lod, seed = 'blanket-lod', extra: object = {}) => buildMesh((b) => blanketPanel(b, { ...base, rng: new Rng(seed), lod, ...extra }))
    expectLodMonotonic((lod) => make(lod))
    expectSame(make(1), make(1))
    expect(Array.from(make(2, 'other').positions)).not.toEqual(Array.from(make(2).positions))
    // На уровнях 2–3 складок нет: высота складок ни на что не влияет.
    expectSame(make(2), make(2, 'blanket-lod', { wrinkle: 0 }))
    expectSame(make(3), make(3, 'blanket-lod', { wrinkle: 0 }))
    expect(Array.from(make(0, 'blanket-lod').positions)).not.toEqual(Array.from(make(0, 'blanket-lod', { wrinkle: 0 }).positions))
    expect(Array.from(make(1, 'blanket-lod').positions)).not.toEqual(Array.from(make(1, 'blanket-lod', { wrinkle: 0 }).positions))
    // Мат расходует из генератора вызывающего ровно одно число на любом уровне.
    for (const lod of LODS) {
      const rng = new Rng('budget')
      buildMesh((b) => blanketPanel(b, { ...base, rng, lod }))
      const reference = new Rng('budget')
      reference.uint32()
      expect(rng.uint32()).toBe(reference.uint32())
    }
    // Бюджет треугольников на квадратный метр.
    const area = 0.9 * 0.9
    expect(triangles(make(0)) / area).toBeLessThan(90000)
    expect(triangles(make(1)) / area).toBeLessThan(20000)
    expect(triangles(make(3)) / area).toBeLessThan(2000)
  })

  it('ошибки и случайные мата', () => {
    expect(() => buildMesh((b) => blanketPanel(b, { radius: 1, azimuthStart: 0, azimuthEnd: 1, rng: new Rng(1) }))).toThrow()
    expect(() => buildMesh((b) => blanketPanel(b, { ...base, azimuthEnd: 7, rng: new Rng(1) }))).toThrow()
    expect(() => buildMesh((b) => blanketPanel(b, { ...base, seamWidth: 0.2, rng: new Rng(1) }))).toThrow()
    expect(() => buildMesh((b) => blanketPanel(b, { ...base, xEnd: 1.41, rng: new Rng(1) }))).toThrow()
    const rng = new Rng('blanket-sweep')
    for (let trial = 0; trial < 10; trial++) {
      const R = rng.range(0.6, 2.2)
      const x0 = rng.range(-1, 1)
      const len = rng.range(0.15, 1.5)
      const a0 = rng.range(-3, 3)
      const span = rng.range(0.15, 1.5) / R + 0.05
      const lod = rng.pick([1, 2, 3] as const)
      const mesh = buildMesh((b) =>
        blanketPanel(b, {
          radius: R,
          xStart: x0,
          xEnd: x0 + len,
          azimuthStart: a0,
          azimuthEnd: a0 + span,
          quiltPitch: rng.range(0.12, 0.4),
          puff: rng.range(0, 0.012),
          wrinkle: rng.range(0, 0.003),
          offset: rng.range(0.005, 0.02),
          rng: rng.fork(trial),
          lod,
        }),
      )
      expectSheet(mesh, () => R)
    }
  })
})
