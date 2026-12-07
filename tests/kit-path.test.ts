/**
 * Пути, круглые сечения вдоль них и решётчатые конструкции: path.ts и lattice.ts.
 * Функции импортируются прямо из модулей (а не из общего index.ts набора).
 */
import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Rng } from '../src/core/random'
import { latticeMast, pantograph, trussBeam, type TrussPattern, type TrussSection } from '../src/kit/lattice'
import { type MeshData, analyzeMesh, buildMesh, meshBounds } from '../src/kit/mesh'
import {
  cable,
  cableBundle,
  catmullRom,
  coiledCable,
  framesAlong,
  handrail,
  helix,
  ladder,
  pathLength,
  resample,
  sagged,
  strut,
  tube,
} from '../src/kit/path'
import { type Lod, chordTolerance, circleSegments } from '../src/kit/tess'

const LODS: readonly Lod[] = [0, 1, 2, 3]

const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

/** Замкнутая, правильно ориентированная сетка без брака и нечисловых координат. */
function expectSolid(mesh: MeshData) {
  for (const x of mesh.positions) expect(Number.isFinite(x)).toBe(true)
  const report = analyzeMesh(mesh)
  expect(report.openEdges).toBe(0)
  expect(report.nonManifoldEdges).toBe(0)
  expect(report.flippedTriangles).toBe(0)
  expect(report.degenerateTriangles).toBe(0)
  expect(report.maxNormalLengthError).toBeLessThan(1e-5)
  expect(report.volume).toBeGreaterThan(0)
  return report
}

/** Площадь правильного N-угольника, вписанного в окружность радиуса r (так сечение строит генератор). */
function ngonArea(r: number, n: number): number {
  return 0.5 * n * r * r * Math.sin((2 * Math.PI) / n)
}

function relError(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.abs(expected)
}

/** Расстояние от точки до ломаной. */
function distanceToPolyline(p: Vector3, line: readonly Vector3[]): number {
  let best = Infinity
  const ab = new Vector3()
  const ap = new Vector3()
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!
    ab.subVectors(line[i]!, a)
    const k = Math.max(0, Math.min(1, ap.subVectors(p, a).dot(ab) / ab.lengthSq()))
    best = Math.min(best, ap.copy(a).addScaledVector(ab, k).distanceTo(p))
  }
  return best
}

function sameMesh(a: MeshData, b: MeshData) {
  expect(a.positions).toEqual(b.positions)
  expect(a.normals).toEqual(b.normals)
  expect(a.uvs).toEqual(b.uvs)
  expect(a.indices).toEqual(b.indices)
}

const triangles = (mesh: MeshData) => mesh.indices.length / 3

describe('пути', () => {
  it('длина ломаной, открытой и замкнутой', () => {
    const square = [v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)]
    expect(pathLength(square)).toBeCloseTo(3, 12)
    expect(pathLength(square, true)).toBeCloseTo(4, 12)
    expect(pathLength([v(1, 2, 3)])).toBe(0)
  })

  it('равномерная разбивка сохраняет концы и выравнивает шаг по длине дуги', () => {
    const path = [v(0, 0, 0), v(1, 0, 0), v(1, 1, 0)]
    const pts = resample(path, 0.3)
    // Длина 2 м, шаг 0,3 подгоняется к 2/7.
    expect(pts.length).toBe(8)
    for (let k = 0; k < pts.length; k++) {
      const s = (2 * k) / 7
      const expected = s <= 1 ? v(s, 0, 0) : v(1, s - 1, 0)
      expect(pts[k]!.distanceTo(expected)).toBeLessThan(1e-12)
    }
    expect(pts[pts.length - 1]!.equals(path[2]!)).toBe(true)
    const ring = resample([v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)], 1, true)
    expect(ring.length).toBe(4)
    expect(ring[2]!.distanceTo(v(1, 1, 0))).toBeLessThan(1e-12)
    expect(() => resample(path, 0)).toThrow(/Шаг/)
    expect(() => resample([v(0, 0, 0), v(0, 0, 0)], 0.1)).toThrow(/двух различных точек/)
  })

  it('кадры вдоль пути: правая ортонормированная тройка, X по касательной, Y по up, отступы', () => {
    const path = [v(0, 0, 0), v(1, 0, 0), v(1, 1, 0)]
    const up = v(0, 0, 1)
    const frames = framesAlong(path, 0.4, { up })
    expect(frames.length).toBe(6)
    const x = new Vector3()
    const y = new Vector3()
    const z = new Vector3()
    const p = new Vector3()
    frames.forEach((m, k) => {
      m.extractBasis(x, y, z)
      p.setFromMatrixPosition(m)
      expect(x.length()).toBeCloseTo(1, 12)
      expect(y.length()).toBeCloseTo(1, 12)
      expect(x.dot(y)).toBeCloseTo(0, 12)
      expect(z.distanceTo(x.clone().cross(y))).toBeLessThan(1e-12)
      expect(m.determinant()).toBeCloseTo(1, 12)
      expect(y.distanceTo(up)).toBeLessThan(1e-12)
      const s = 0.4 * k
      const tangent = s < 1 ? v(1, 0, 0) : v(0, 1, 0)
      if (Math.abs(s - 1) > 1e-9) expect(x.distanceTo(tangent)).toBeLessThan(1e-12)
      expect(p.distanceTo(s <= 1 ? v(s, 0, 0) : v(1, s - 1, 0))).toBeLessThan(1e-12)
    })
    // Отступы от концов: кадры на 0,2, 0,5 и 0,8.
    const inner = framesAlong([v(0, 0, 0), v(1, 0, 0)], 0.3, { margin: 0.2 }).map((m) => new Vector3().setFromMatrixPosition(m).x)
    expect(inner.length).toBe(3)
    expect(inner[0]).toBeCloseTo(0.2, 12)
    expect(inner[1]).toBeCloseTo(0.5, 12)
    expect(inner[2]).toBeCloseTo(0.8, 12)
    // Отступы больше половины длины — один кадр посередине.
    const single = framesAlong([v(0, 0, 0), v(1, 0, 0)], 0.3, { margin: 0.6 })
    expect(single.length).toBe(1)
    expect(new Vector3().setFromMatrixPosition(single[0]!).x).toBeCloseTo(0.5, 12)
    // Замкнутый путь: без повтора первого кадра.
    expect(framesAlong([v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)], 1, { closed: true }).length).toBe(4)
    expect(() => framesAlong(path, 0.4, { margin: -1 })).toThrow(/Отступ/)
  })

  it('сплайн Катмулла — Рома проходит через опорные точки, допуск соблюдается, детализация монотонна', () => {
    const ctrl = [v(0, 0, 0), v(0.4, 0.3, 0), v(0.9, -0.1, 0.2), v(1.2, 0.2, 0.5), v(1.8, 0, 0.4)]
    const counts: number[] = []
    const reference = catmullRom(ctrl, { tolerance: 1e-6 })
    for (const lod of LODS) {
      const pts = catmullRom(ctrl, { lod })
      counts.push(pts.length)
      // Опорные точки входят в результат точно и по порядку.
      let from = 0
      for (const c of ctrl) {
        const at = pts.findIndex((p, i) => i >= from && p.equals(c))
        expect(at).toBeGreaterThanOrEqual(from)
        from = at
      }
      // Отклонение кривой от ломаной — в пределах допуска уровня детализации.
      let worst = 0
      for (const p of reference) worst = Math.max(worst, distanceToPolyline(p, pts))
      expect(worst).toBeLessThanOrEqual(chordTolerance(lod) * 1.05)
    }
    for (let i = 1; i < counts.length; i++) expect(counts[i]!).toBeLessThanOrEqual(counts[i - 1]!)
    expect(counts[0]!).toBeGreaterThan(counts[3]!)

    const ring = catmullRom([v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)], { closed: true, lod: 1 })
    expect(ring[0]!.equals(v(0, 0, 0))).toBe(true)
    expect(ring[ring.length - 1]!.distanceTo(ring[0]!)).toBeGreaterThan(1e-3)
    expect(catmullRom([v(0, 0, 0), v(1, 0, 0)]).length).toBe(2)
    expect(() => catmullRom(ctrl, { alpha: 2 })).toThrow(/alpha/)
    expect(() => catmullRom([v(0, 0, 0), v(0, 0, 0)])).toThrow(/две различные точки/)
  })

  it('провисший кабель: цепная линия заданной длины с концами в точках подвеса', () => {
    const a = v(0, 0, 0)
    const b = v(2, 0, 0)
    const slack = 0.05
    // Независимое решение sh(u)/u = 1 + slack.
    let lo = 1e-9
    let hi = 10
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2
      if (Math.sinh(mid) / mid < 1 + slack) lo = mid
      else hi = mid
    }
    const u = (lo + hi) / 2
    const c = 2 / (2 * u)
    const sag = c * (Math.cosh(u) - 1)
    for (const lod of LODS) {
      const pts = sagged(a, b, { slack, lod })
      expect(pts[0]!.equals(a)).toBe(true)
      expect(pts[pts.length - 1]!.equals(b)).toBe(true)
      expect(relError(pathLength(pts), 2 * (1 + slack))).toBeLessThan(lod === 0 ? 1e-4 : 1e-2)
      let lowest = 0
      for (const p of pts) {
        expect(p.y).toBeLessThanOrEqual(1e-12)
        expect(Math.abs(p.z)).toBeLessThan(1e-12)
        lowest = Math.min(lowest, p.y)
      }
      expect(Math.abs(-lowest - sag)).toBeLessThan(chordTolerance(lod) + 1e-9)
    }
    // Направление прогиба задаётся и ортогонализуется к пролёту.
    const side = sagged(a, b, { direction: v(0.3, 0, 1) })
    expect(side[Math.floor(side.length / 2)]!.z).toBeGreaterThan(0.2)
    expect(sagged(a, b, { slack: 0 })).toEqual([a, b])
    expect(() => sagged(a, a.clone())).toThrow(/совпадают/)
    expect(() => sagged(a, b, { slack: -0.1 })).toThrow(/Запас/)
  })

  it('винтовая линия: радиус, шаг, длина, начальный азимут', () => {
    const r = 0.05
    const pitch = 0.03
    const pts = helix({ radius: r, pitch, turns: 3 })
    for (const p of pts) expect(Math.hypot(p.y, p.z)).toBeCloseTo(r, 12)
    expect(pts[0]!.distanceTo(v(0, r, 0))).toBeLessThan(1e-12)
    expect(pts[pts.length - 1]!.x).toBeCloseTo(3 * pitch, 12)
    const exact = 3 * Math.hypot(2 * Math.PI * r, pitch)
    expect(relError(pathLength(pts), exact)).toBeLessThan(2e-3)
    // Азимут отсчитывается от +Y к +Z.
    expect(helix({ radius: r, pitch, turns: 1, phase: Math.PI / 2 })[0]!.distanceTo(v(0, 0, r))).toBeLessThan(1e-12)
    expect(helix({ radius: r, pitch, turns: 3, lod: 3 }).length).toBeLessThan(pts.length)
    expect(() => helix({ radius: 0, pitch, turns: 1 })).toThrow(/Радиус/)
    expect(() => helix({ radius: r, pitch, turns: 0 })).toThrow(/оборотов/)
  })
})

describe('стержни и трубы', () => {
  it('стержень: призма по вписанному многоугольнику, объём точный на всех уровнях', () => {
    const r = 0.01
    const a = v(0.1, -0.2, 0.05)
    const b = v(0.4, 0.1, -0.15)
    const L = a.distanceTo(b)
    for (const lod of LODS) {
      const mesh = buildMesh((m) => strut(m, a, b, r, { lod }))
      const report = expectSolid(mesh)
      expect(relError(report.volume, ngonArea(r, circleSegments(r, lod)) * L)).toBeLessThan(1e-5)
    }
    // Вдоль оси X — точные габариты.
    const box = meshBounds(buildMesh((m) => strut(m, v(0, 0, 0), v(0.3, 0, 0), r, { segments: 8 })))
    expect(box.min.x).toBeCloseTo(0, 6)
    expect(box.max.x).toBeCloseTo(0.3, 6)
    expect(box.max.y).toBeCloseTo(r, 6)
    expect(box.min.z).toBeCloseTo(-r, 6)
  })

  it('стержень со скруглёнными торцами и полусферическими концами', () => {
    const r = 0.01
    const L = 0.3
    const prism = ngonArea(r, circleSegments(r, 0)) * L
    const bevelled = expectSolid(buildMesh((m) => strut(m, v(0, 0, 0), v(L, 0, 0), r, { bevel: 0.002 }))).volume
    expect(bevelled).toBeLessThan(prism)
    expect(bevelled).toBeGreaterThan(prism * 0.99)
    const capsule = expectSolid(buildMesh((m) => strut(m, v(0, 0, 0), v(L, 0, 0), r, { bevel: r })))
    const exact = Math.PI * r * r * (L - 2 * r) + (4 / 3) * Math.PI * r ** 3
    expect(relError(capsule.volume, exact)).toBeLessThan(0.04)
    const box = meshBounds(buildMesh((m) => strut(m, v(0, 0, 0), v(L, 0, 0), r, { bevel: r })))
    expect(box.min.x).toBeCloseTo(0, 6)
    expect(box.max.x).toBeCloseTo(L, 6)
    // Открытые торцы — открытая оболочка.
    expect(analyzeMesh(buildMesh((m) => strut(m, v(0, 0, 0), v(L, 0, 0), r, { capStart: false }))).openEdges).toBeGreaterThan(0)
    expect(() => buildMesh((m) => strut(m, v(0, 0, 0), v(0, 0, 0), r))).toThrow(/совпадают/)
    expect(() => buildMesh((m) => strut(m, v(0, 0, 0), v(1, 0, 0), -1))).toThrow(/Радиус стержня/)
  })

  const route = [v(0, 0, 0), v(0.3, 0, 0), v(0.3, 0.3, 0), v(0.3, 0.3, 0.3), v(0.6, 0.3, 0.3)]

  it('труба «на ус»: объём — площадь сечения на длину оси', () => {
    const R = 0.012
    for (const lod of LODS) {
      const mesh = buildMesh((m) => tube(m, route, R, { bevel: 0, lod }))
      const report = expectSolid(mesh)
      expect(relError(report.volume, ngonArea(R, circleSegments(R, lod)) * pathLength(route))).toBeLessThan(1e-5)
    }
  })

  it('гнутая труба: объём по длине оси со скруглениями, полая труба — по кольцу', () => {
    const R = 0.012
    const bend = 0.05
    // Три изгиба по 90°: каждый укорачивает ось на 2R·tg45° и добавляет дугу R·π/2.
    const axis = pathLength(route) - 3 * 2 * bend + 3 * bend * (Math.PI / 2)
    const area = ngonArea(R, circleSegments(R, 0))
    const bent = expectSolid(buildMesh((m) => tube(m, route, R, { bendRadius: bend, bevel: 0 })))
    expect(relError(bent.volume, area * axis)).toBeLessThan(5e-3)
    const Ri = 0.009
    const ring = area - ngonArea(Ri, circleSegments(R, 0))
    const hollow = expectSolid(buildMesh((m) => tube(m, route, R, { bendRadius: bend, innerRadius: Ri, bevel: 0 })))
    expect(relError(hollow.volume, ring * axis)).toBeLessThan(5e-3)
    // Скругление торцов полой трубы и замкнутое кольцо из трубы.
    expectSolid(buildMesh((m) => tube(m, route, R, { bendRadius: bend, innerRadius: Ri })))
    const square = [v(0, 0, 0), v(0.4, 0, 0), v(0.4, 0, 0.4), v(0, 0, 0.4)]
    const loop = expectSolid(buildMesh((m) => tube(m, square, R, { closed: true })))
    expect(relError(loop.volume, area * 1.6)).toBeLessThan(1e-5)
    expectSolid(buildMesh((m) => tube(m, square, R, { closed: true, bendRadius: 0.05, innerRadius: 0.01 })))
  })

  it('труба: ошибки в параметрах', () => {
    expect(() => buildMesh((m) => tube(m, route, 0.012, { bendRadius: 0.01 }))).toThrow(/Радиус изгиба/)
    expect(() => buildMesh((m) => tube(m, route, 0.012, { innerRadius: 0.012 }))).toThrow(/канала/)
    expect(() => buildMesh((m) => tube(m, [v(0, 0, 0), v(1, 0, 0), v(0.5, 0, 0)], 0.01))).toThrow(/180°/)
    expect(() => buildMesh((m) => tube(m, [v(0, 0, 0)], 0.01))).toThrow(/двух различных точек/)
    // Изгиб на коротких отрезках: радиус уменьшается до помещающегося, но не до радиуса трубы.
    const step = (h: number) => [v(0, 0, 0), v(0.3, 0, 0), v(0.3, h, 0), v(0.6, h, 0)]
    expect(() => buildMesh((m) => tube(m, step(0.02), 0.012, { bendRadius: 0.05 }))).toThrow(/Излом в точке 1/)
    // Излом «на ус» на отрезке короче суммы срезов колец — ошибка, а не вывернутая стенка.
    const hairpin = [v(0, 0, 0), v(0.3, 0, 0), v(0.3, 0.01, 0), v(0, 0.01, 0)]
    expect(() => buildMesh((m) => tube(m, hairpin, 0.012))).toThrow(/изогнут круче радиуса сечения/)
    // Зигзаг с параллельными плоскостями срезов допустим и на коротком отрезке.
    expectSolid(buildMesh((m) => tube(m, step(0.01), 0.012)))
  })

  it('труба: радиус изгиба уменьшается на коротких отрезках, равный радиусу трубы — допустим', () => {
    const R = 0.012
    const shrunk = expectSolid(buildMesh((m) => tube(m, route, R, { bendRadius: 0.2, bevel: 0 })))
    // Касательные — по половине отрезка 0,3 м: радиус 0,15 м в каждом из трёх изгибов.
    const axis = pathLength(route) - 3 * 2 * 0.15 + 3 * 0.15 * (Math.PI / 2)
    expect(relError(shrunk.volume, ngonArea(R, circleSegments(R, 0)) * axis)).toBeLessThan(5e-3)
    for (const lod of LODS) {
      expectSolid(buildMesh((m) => tube(m, route, R, { bendRadius: R, lod })))
      expectSolid(buildMesh((m) => tube(m, route, R, { bendRadius: R, innerRadius: 0.8 * R, lod })))
    }
    expectSolid(buildMesh((m) => tube(m, [v(0, 0, 0), v(0.3, 0, 0), v(0.3, 0.025, 0), v(0.6, 0.025, 0)], R)))
  })

  it('кабель по сплайну, жгут и витой шнур — замкнутые тела', () => {
    const ctrl = [v(0, 0, 0), v(0.2, 0.1, 0), v(0.4, -0.05, 0.1), v(0.6, 0, 0)]
    const r = 0.004
    const box = meshBounds(buildMesh((m) => cable(m, ctrl, r)))
    expectSolid(buildMesh((m) => cable(m, ctrl, r)))
    expect(box.min.x).toBeGreaterThan(-r - 1e-6)
    expect(box.max.x).toBeLessThan(0.6 + r + 1e-6)
    expectSolid(buildMesh((m) => cable(m, [v(0, 0, 0), v(0.3, 0, 0), v(0.3, 0, 0.3), v(0, 0.1, 0.3)], r, { closed: true })))

    const radii = [0.004, 0.004, 0.003, 0.003, 0.002, 0.005, 0.004]
    let res: ReturnType<typeof cableBundle> | undefined
    const bundle = buildMesh((m) => {
      res = cableBundle(m, ctrl, radii, { twist: 2, ties: { spacing: 0.15 } })
    })
    expectSolid(bundle)
    const { offsets, radius } = res!
    expect(offsets.length).toBe(radii.length)
    let envelope = 0
    for (let i = 0; i < radii.length; i++) {
      envelope = Math.max(envelope, Math.hypot(offsets[i]![0], offsets[i]![1]) + radii[i]!)
      for (let j = i + 1; j < radii.length; j++) {
        const d = Math.hypot(offsets[i]![0] - offsets[j]![0], offsets[i]![1] - offsets[j]![1])
        expect(d).toBeGreaterThanOrEqual(radii[i]! + radii[j]! - 1e-9)
      }
    }
    expect(radius).toBeCloseTo(envelope, 12)
    // Плотная укладка: жгут заметно тоньше суммы диаметров жил.
    expect(radius).toBeLessThan(radii.reduce((s, x) => s + x, 0))
    expectSolid(buildMesh((m) => cableBundle(m, [v(0, 0, 0), v(0.4, 0, 0), v(0.4, 0, 0.4), v(0, 0, 0.4)], [0.003, 0.003, 0.003], { closed: true, twist: 3 })))

    expectSolid(buildMesh((m) => coiledCable(m, [v(0, 0, 0), v(0.3, 0.05, 0), v(0.5, 0, 0)], { coilRadius: 0.006, pitch: 0.004, wireRadius: 0.0015 })))
    // Витки чуть шире провода: на грубом уровне точек на виток больше, стенка не выворачивается.
    for (const lod of LODS) expectSolid(buildMesh((m) => coiledCable(m, [v(0, 0, 0), v(0.1, 0, 0)], { coilRadius: 0.0017, pitch: 0.0032, wireRadius: 0.0015, lod })))
    // Кабель, развёрнутый у близких точек круче своего радиуса, — ошибка, а не вывернутая сетка.
    expect(() => buildMesh((m) => cable(m, [v(0, 0, 0), v(0.1, 0, 0), v(0.02, 0.01, 0)], 0.02))).toThrow(/изогнут круче радиуса сечения/)
    expect(() => buildMesh((m) => coiledCable(m, ctrl, { coilRadius: 0.006, pitch: 0.002, wireRadius: 0.0015 }))).toThrow(/Шаг витков/)
    expect(() => buildMesh((m) => cableBundle(m, ctrl, []))).toThrow(/жила/)
  })

  it('поручень: отрезки захвата на высоте стоек, пятки, габариты', () => {
    let res: ReturnType<typeof handrail> | undefined
    const mesh = buildMesh((m) => {
      res = handrail(m, { points: [v(0, 0, 0), v(1.2, 0, 0)] })
    })
    expectSolid(mesh)
    const { grab, feet, length } = res!
    expect(grab.length).toBe(1)
    for (const g of grab) {
      expect(g.radius).toBe(0.014)
      expect(g.a[1]).toBeCloseTo(0.07, 12)
      expect(g.b[1]).toBeCloseTo(0.07, 12)
    }
    // Загибы ножек (радиус — половина высоты ножки) не входят в захват.
    const rEnd = (0.07 - 0.004 / 2) / 2
    expect(length).toBeCloseTo(1.2 - 2 * rEnd, 9)
    expect(grab[0]!.b[0] - grab[0]!.a[0]).toBeCloseTo(length, 9)
    // Две пятки под загибами и две стойки (пролёты не длиннее 0,5 м).
    expect(feet.length).toBe(4)
    for (const f of feet) expect(f.y).toBeCloseTo(0, 12)
    const box = meshBounds(mesh)
    expect(box.min.y).toBeCloseTo(0, 6)
    expect(box.max.y).toBeCloseTo(0.07 + 0.014, 5)
    expect(box.min.x).toBeCloseTo(-0.016, 5)
    expect(box.max.x).toBeCloseTo(1.2 + 0.016, 5)

    // Концы на стойках, излом трассы в плане, кольцевой поручень.
    const posts = buildMesh((m) => {
      res = handrail(m, { points: [v(0, 0, 0), v(0.8, 0, 0)], ends: 'posts' })
    })
    expectSolid(posts)
    expect(res!.length).toBeCloseTo(0.8, 9)
    expect(meshBounds(posts).min.y).toBeCloseTo(0, 6)
    expectSolid(buildMesh((m) => handrail(m, { points: [v(0, 0, 0), v(0.6, 0, 0), v(0.6, 0, 0.5)] })))
    const ring = buildMesh((m) => {
      res = handrail(m, { points: [v(0, 0, 0), v(0.6, 0, 0), v(0.6, 0, 0.5), v(0, 0, 0.5)], closed: true })
    })
    expectSolid(ring)
    const first = res!.grab[0]!
    const last = res!.grab[res!.grab.length - 1]!
    expect(Math.hypot(first.a[0] - last.b[0], first.a[1] - last.b[1], first.a[2] - last.b[2])).toBeLessThan(1e-9)
    expect(res!.feet.length).toBeGreaterThanOrEqual(4)
    // Поручень на наклонной поверхности: up задаёт сторону стоек.
    const tilted = meshBounds(buildMesh((m) => handrail(m, { points: [v(0, 0, 0), v(0, 0, 1)], up: v(1, 0, 0) })))
    expect(tilted.min.x).toBeCloseTo(0, 6)
    expect(tilted.max.x).toBeCloseTo(0.084, 5)

    expect(() => buildMesh((m) => handrail(m, { points: [v(0, 0, 0), v(1, 0, 0)], standoffRadius: 0.02 }))).toThrow(/тоньше трубы/)
    expect(() => buildMesh((m) => handrail(m, { points: [v(0, 0, 0), v(1, 0, 0)], standoffHeight: 0.015 }))).toThrow(/Высота поручня/)
  })

  it('лестница: тетивы и перекладины с отрезками захвата', () => {
    let res: ReturnType<typeof ladder> | undefined
    const mesh = buildMesh((m) => {
      res = ladder(m, { points: [v(0, 0, 0), v(1.5, 0, 0)] })
    })
    expectSolid(mesh)
    const rungs = res!.grab.filter((g) => g.radius === 0.01)
    const rails = res!.grab.filter((g) => g.radius === 0.012)
    expect(rails.length).toBe(2)
    expect(rungs.length).toBe(5)
    for (const g of rungs) {
      expect(Math.abs(g.a[2])).toBeCloseTo(0.15, 9)
      expect(g.a[2] + g.b[2]).toBeCloseTo(0, 9)
      expect(g.a[1]).toBeCloseTo(0.07, 9)
    }
    const box = meshBounds(mesh)
    expect(box.max.z).toBeCloseTo(0.15 + 0.016, 5)
    expect(box.min.z).toBeCloseTo(-0.15 - 0.016, 5)
    expect(() => buildMesh((m) => ladder(m, { points: [v(0, 0, 0), v(1, 0, 0)], width: 0.04 }))).toThrow(/Ширина лестницы/)
    expect(() => buildMesh((m) => ladder(m, { points: [v(0, 0, 0), v(1, 0, 0)], rungRadius: 0.02 }))).toThrow(/Перекладина/)
  })
})

const patterns: readonly TrussPattern[] = ['warren', 'pratt', 'x']
const sections: readonly TrussSection[] = ['triangle', 'square']

describe('фермы и механизмы', () => {

  it('балочная ферма: все схемы и сечения — замкнутые тела в своих габаритах', () => {
    const o = { length: 1.2, width: 0.3, height: 0.25, bays: 4, chordRadius: 0.01, braceRadius: 0.006, lod: 1 as Lod }
    for (const pattern of patterns) {
      for (const section of sections) {
        let res: ReturnType<typeof trussBeam> | undefined
        const mesh = buildMesh((m) => {
          res = trussBeam(m, { ...o, pattern, section })
        })
        expectSolid(mesh)
        const { nodes, chords, members } = res!
        expect(chords.length).toBe(section === 'triangle' ? 3 : 4)
        // Концы раскосов и стоек — в узлах, пары узлов не повторяются, раскосы не лежат на поясах.
        const key = (p: Vector3) => `${p.x.toFixed(9)},${p.y.toFixed(9)},${p.z.toFixed(9)}`
        const nodeSet = new Set(nodes.map(key))
        const pairs = new Set<string>()
        for (const [a, b] of members) {
          expect(nodeSet.has(key(a))).toBe(true)
          expect(nodeSet.has(key(b))).toBe(true)
          const k = [key(a), key(b)].sort().join('|')
          expect(pairs.has(k)).toBe(false)
          pairs.add(k)
          expect(Math.abs(a.y - b.y) + Math.abs(a.z - b.z)).toBeGreaterThan(1e-6)
        }
        const faces = section === 'triangle' ? 3 : 4
        if (pattern === 'pratt') expect(members.length).toBe(faces * (2 * o.bays + 1))
        if (pattern === 'x') expect(members.length).toBe(faces * (3 * o.bays + 1))
        if (pattern !== 'warren') expect(nodes.length).toBe(chords.length * (o.bays + 1))
        // Узловые шары радиусом 1,5 радиуса пояса — по краям габарита.
        const rn = 1.5 * o.chordRadius
        const box = meshBounds(mesh)
        expect(box.min.x).toBeLessThanOrEqual(-0.85 * rn)
        expect(box.min.x).toBeGreaterThanOrEqual(-rn - 1e-6)
        expect(box.max.x).toBeGreaterThanOrEqual(o.length + 0.85 * rn)
        expect(box.max.x).toBeLessThanOrEqual(o.length + rn + 1e-6)
        expect(box.min.y).toBeGreaterThanOrEqual(-rn - 1e-6)
        expect(box.max.y).toBeLessThanOrEqual(o.height + rn + 1e-6)
        expect(box.max.z).toBeLessThanOrEqual(o.width / 2 + rn + 1e-6)
        expect(box.max.z).toBeGreaterThanOrEqual(o.width / 2 + 0.85 * rn)
      }
    }
  })

  it('ферма без узловых шаров: торцы раскосов сходятся на оси пояса без неманифолдных рёбер', () => {
    for (const pattern of patterns) {
      for (const section of sections) {
        expectSolid(buildMesh((m) => trussBeam(m, { length: 1, width: 0.25, height: 0.2, bays: 5, chordRadius: 0.008, braceRadius: 0.005, nodeRadius: 0, pattern, section, lod: 1 })))
      }
    }
  })

  it('решётчатая мачта: пояса вертикальны, сечение центрировано на оси Y', () => {
    for (const section of sections) {
      let res: ReturnType<typeof latticeMast> | undefined
      const mesh = buildMesh((m) => {
        res = latticeMast(m, { height: 1.5, width: 0.2, bays: 6, chordRadius: 0.008, braceRadius: 0.005, section, lod: 2 })
      })
      expectSolid(mesh)
      for (const [a, b] of res!.chords) {
        expect(a.y).toBeCloseTo(0, 12)
        expect(b.y).toBeCloseTo(1.5, 12)
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(1e-12)
        const expected = section === 'triangle' ? 0.2 / Math.sqrt(3) : 0.2 / Math.SQRT2
        expect(Math.hypot(a.x, a.z)).toBeCloseTo(expected, 12)
      }
      let cx = 0
      let cz = 0
      for (const [a] of res!.chords) {
        cx += a.x
        cz += a.z
      }
      expect(Math.abs(cx) + Math.abs(cz)).toBeLessThan(1e-12)
      const box = meshBounds(mesh)
      expect(box.min.y).toBeGreaterThanOrEqual(-0.012 - 1e-6)
      expect(box.max.y).toBeLessThanOrEqual(1.5 + 0.012 + 1e-6)
    }
  })

  it('пантограф: число шарниров, длина и высота механизма, слои рычагов', () => {
    const o = { cells: 4, armLength: 0.4, angle: 0.5, armWidth: 0.03, armThickness: 0.006, lod: 1 as Lod }
    let res: ReturnType<typeof pantograph> | undefined
    const mesh = buildMesh((m) => {
      res = pantograph(m, o)
    })
    expectSolid(mesh)
    expect(res!.pins.length).toBe(3 * o.cells + 2)
    expect(res!.length).toBeCloseTo(o.cells * o.armLength * Math.cos(o.angle), 12)
    expect(res!.height).toBeCloseTo(o.armLength * Math.sin(o.angle), 12)
    for (const p of res!.pins) expect(p.z).toBe(0)
    const box = meshBounds(mesh)
    const zOut = 0.25 * o.armThickness / 2 + o.armThickness + 0.35 * o.armThickness
    expect(box.max.z).toBeCloseTo(zOut, 6)
    expect(box.min.z).toBeCloseTo(-zOut, 6)
    expect(box.min.x).toBeLessThan(-0.45 * o.armWidth)
    expect(box.min.x).toBeGreaterThan(-0.5 * o.armWidth - 1e-6)
    expect(box.max.x).toBeLessThan(res!.length + 0.5 * o.armWidth + 1e-6)
    expect(box.max.y).toBeLessThan(res!.height + 0.5 * o.armWidth + 1e-6)
  })

  it('решётки и пантограф: ошибки в параметрах', () => {
    const o = { length: 1, width: 0.3, height: 0.25, bays: 4, chordRadius: 0.01, braceRadius: 0.006 }
    const truss = (extra: object) => () => buildMesh((m) => trussBeam(m, { ...o, ...extra }))
    expect(truss({ bays: 2.5 })).toThrow(/панелей/)
    expect(truss({ bays: 0 })).toThrow(/панелей/)
    expect(truss({ braceRadius: 0.02 })).toThrow(/толще поясов/)
    expect(truss({ nodeRadius: 0.005 })).toThrow(/узловых шаров/)
    expect(truss({ pattern: 'k' })).toThrow(/схема/)
    expect(truss({ section: 'hex' })).toThrow(/сечение/)
    expect(truss({ height: 0 })).toThrow(/Ширина и высота/)
    expect(() => buildMesh((m) => latticeMast(m, { height: 1, width: 0, bays: 2, chordRadius: 0.01, braceRadius: 0.005 }))).toThrow(/Сторона/)
    const p = { cells: 2, armLength: 0.4, angle: 0.5, armWidth: 0.03, armThickness: 0.006 }
    const panto = (extra: object) => () => buildMesh((m) => pantograph(m, { ...p, ...extra }))
    expect(panto({ angle: Math.PI / 2 })).toThrow(/Угол/)
    expect(panto({ angle: 0 })).toThrow(/Угол/)
    expect(panto({ pinRadius: 0.011 })).toThrow(/оси шарнира/)
    expect(panto({ armLength: 0.05 })).toThrow(/короток/)
    expect(panto({ cells: 1.5 })).toThrow(/ячеек/)
  })
})

describe('детализация, повторяемость, случайный перебор', () => {
  it('число треугольников не растёт от крупного плана к дальнему', () => {
    const makers: ((lod: Lod) => MeshData)[] = [
      (lod) => buildMesh((m) => tube(m, [v(0, 0, 0), v(0.3, 0, 0), v(0.3, 0.3, 0)], 0.02, { bendRadius: 0.06, innerRadius: 0.015, lod })),
      (lod) => buildMesh((m) => cable(m, [v(0, 0, 0), v(0.2, 0.1, 0), v(0.5, 0, 0.2)], 0.005, { lod })),
      (lod) => buildMesh((m) => handrail(m, { points: [v(0, 0, 0), v(0.8, 0, 0), v(0.8, 0, 0.4)], lod })),
      (lod) => buildMesh((m) => trussBeam(m, { length: 1, width: 0.3, height: 0.3, bays: 3, chordRadius: 0.012, braceRadius: 0.008, lod })),
      (lod) => buildMesh((m) => pantograph(m, { cells: 2, armLength: 0.3, angle: 0.6, armWidth: 0.03, armThickness: 0.005, lod })),
    ]
    for (const make of makers) {
      const counts = LODS.map((lod) => triangles(make(lod)))
      for (let i = 1; i < counts.length; i++) expect(counts[i]!).toBeLessThanOrEqual(counts[i - 1]!)
      expect(counts[3]!).toBeLessThan(counts[0]!)
    }
  })

  it('повторный вызов даёт ту же сетку до бита', () => {
    const make = () =>
      buildMesh((m) => {
        cableBundle(m, [v(0, 0, 0), v(0.3, 0.1, 0), v(0.6, 0, 0.1)], [0.004, 0.003, 0.003, 0.002], { twist: 1.5, ties: { spacing: 0.2 }, lod: 1 })
        ladder(m, { points: [v(0, 0, 0), v(1, 0, 0.2)], lod: 2 })
        latticeMast(m, { height: 1, width: 0.2, bays: 4, chordRadius: 0.008, braceRadius: 0.005, pattern: 'x', lod: 3 })
      })
    sameMesh(make(), make())
  })

  it('преобразование построителя переносит сетку целиком (зеркало не выворачивает тела)', () => {
    const mirror = new Matrix4().makeScale(-1, 1, 1).setPosition(0.5, 0.2, -0.1)
    const mesh = buildMesh((m) => m.withTransform(mirror, () => tube(m, [v(0, 0, 0), v(0.3, 0, 0), v(0.3, 0.2, 0.1)], 0.01, { bendRadius: 0.03 })))
    expectSolid(mesh)
  })

  it('случайные трассы труб: замкнутость и объём по длине оси', () => {
    const rng = new Rng('kit-path-sweep')
    let cables = 0
    for (let iter = 0; iter < 30; iter++) {
      const n = 2 + rng.int(5)
      const pts = [v(0, 0, 0)]
      const dir = v(1, 0, 0)
      for (let i = 1; i < n; i++) {
        // Поворот не круче 150°, отрезки от 0,2 до 0,5 м.
        const next = new Vector3(rng.jitter(1), rng.jitter(1), rng.jitter(1)).normalize()
        if (next.dot(dir) < -0.85) next.addScaledVector(dir, 1).normalize()
        if (next.lengthSq() < 0.5) next.copy(dir)
        pts.push(pts[i - 1]!.clone().addScaledVector(next, rng.range(0.2, 0.5)))
        dir.copy(next)
      }
      const R = rng.range(0.003, 0.012)
      const lod = rng.int(4) as Lod
      const mitred = expectSolid(buildMesh((m) => tube(m, pts, R, { bevel: 0, lod })))
      expect(relError(mitred.volume, ngonArea(R, circleSegments(R, lod)) * pathLength(pts))).toBeLessThan(1e-4)
      const bend = rng.range(R, 0.03)
      const inner = rng.chance(0.5) ? rng.range(0.3, 0.8) * R : 0
      expectSolid(buildMesh((m) => tube(m, pts, R, { bendRadius: bend, innerRadius: inner, lod })))
      // Кабель по тем же точкам: либо замкнутое тело, либо ошибка о слишком крутом изгибе.
      if (n >= 3) {
        try {
          expectSolid(buildMesh((m) => cable(m, pts, R, { lod })))
          cables++
        } catch (e) {
          expect((e as Error).message).toMatch(/изогнут круче радиуса сечения/)
        }
      }
    }
    expect(cables).toBeGreaterThan(10)
  })

  it('случайные фермы и мачты: замкнутость при любых схемах, сечениях и числе панелей', () => {
    const rng = new Rng('kit-lattice-sweep')
    for (let iter = 0; iter < 16; iter++) {
      const chordRadius = rng.range(0.006, 0.015)
      const o = {
        length: rng.range(0.5, 2),
        width: rng.range(0.15, 0.4),
        height: rng.range(0.15, 0.4),
        bays: 1 + rng.int(7),
        chordRadius,
        braceRadius: chordRadius * rng.range(0.4, 1),
        pattern: rng.pick(patterns),
        section: rng.pick(sections),
        nodeRadius: rng.chance(0.3) ? 0 : chordRadius * rng.range(1, 2),
        lod: (2 + rng.int(2)) as Lod,
      }
      expectSolid(buildMesh((m) => trussBeam(m, o)))
      expectSolid(buildMesh((m) => latticeMast(m, { ...o, height: o.length })))
    }
  })
})
