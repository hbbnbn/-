/**
 * Плоские детали, гнутые листы и профили: plate.ts.
 * Функции импортируются прямо из модуля (а не из общего index.ts набора).
 */
import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Rng } from '../src/core/random'
import { type MeshData, analyzeMesh, buildMesh, meshBounds } from '../src/kit/mesh'
import {
  type Contour,
  type ContourLike,
  arcContour,
  boltCircle,
  circleContour,
  contourArea,
  filletContour,
  gridPoints,
  ngonContour,
  offsetContour,
  rectContour,
  rotateContour,
  roundedRectContour,
  slotContour,
  translateContour,
} from '../src/kit/contour'
import {
  angleProfile,
  bentSheet,
  bracketL,
  channelProfile,
  corrugatedSheet,
  extrude,
  flange,
  hatProfile,
  iBeamProfile,
  perforatedStrip,
  plate,
  rectTubeProfile,
  ribbedPanel,
  sectionArea,
  teeProfile,
  zProfile,
} from '../src/kit/plate'
import { type Profile, profilePoints } from '../src/kit/profile'
import { type Lod, arcSegments, circleSegments } from '../src/kit/tess'

const LODS: readonly Lod[] = [0, 1, 2, 3]
const HALF_PI = Math.PI / 2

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

/** Эйлерова характеристика V − E + F после склейки совпадающих вершин: 2 − 2·(число сквозных отверстий). */
function eulerCharacteristic(mesh: MeshData): number {
  const p = mesh.positions
  const ids = new Map<string, number>()
  const weld = new Uint32Array(p.length / 3)
  for (let i = 0; i < weld.length; i++) {
    const key = `${Math.round(p[3 * i]! * 1e6)},${Math.round(p[3 * i + 1]! * 1e6)},${Math.round(p[3 * i + 2]! * 1e6)}`
    let id = ids.get(key)
    if (id === undefined) {
      id = ids.size
      ids.set(key, id)
    }
    weld[i] = id
  }
  const used = new Set<number>()
  const edges = new Set<number>()
  let faces = 0
  const V = ids.size
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = weld[mesh.indices[t]!]!
    const b = weld[mesh.indices[t + 1]!]!
    const c = weld[mesh.indices[t + 2]!]!
    if (a === b || b === c || a === c) continue
    faces++
    for (const [u, w] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      edges.add(Math.min(u, w) * V + Math.max(u, w))
      used.add(u)
    }
  }
  return used.size - edges.size + faces
}

function relError(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.abs(expected)
}

/** Площадь угла 90°, срезанная скруглением-ломаной радиуса r (как его разбивают генераторы). */
function cornerLoss(r: number, lod: Lod): number {
  if (r <= 0) return 0
  const k = arcSegments(r, HALF_PI, lod, 1)
  return r * r - 0.5 * k * r * r * Math.sin(HALF_PI / k)
}

interface Row {
  /** Смещение кромки в сторону материала, м. */
  d: number
  h: number
}

/** Ряды профиля кромки: четверть окружности радиуса b внизу и вверху (как описано в plate.ts). */
function edgeRows(t: number, b: number, lod: Lod): Row[] {
  if (b <= 0) {
    return [
      { d: 0, h: 0 },
      { d: 0, h: t },
    ]
  }
  const K = arcSegments(b, HALF_PI, lod, 1)
  const rows: Row[] = []
  for (let k = 0; k <= K; k++) {
    const psi = (HALF_PI * k) / K
    rows.push({ d: b - b * Math.sin(psi), h: b - b * Math.cos(psi) })
  }
  for (let k = 0; k <= K; k++) {
    const psi = (HALF_PI * k) / K
    rows.push({ d: b - b * Math.cos(psi), h: t - b + b * Math.sin(psi) })
  }
  return rows
}

/** Ряды кармана: скругление дна радиуса f (четверть окружности), стенка, скругление кромки радиуса b. */
function pocketRows(t: number, depth: number, f: number, b: number, lod: Lod): Row[] {
  const bottom = t - depth
  const rows: Row[] = []
  if (f > 0) {
    const Kf = arcSegments(f, HALF_PI, lod, 1)
    for (let k = 0; k <= Kf; k++) {
      const psi = (HALF_PI * k) / Kf
      rows.push({ d: -f + f * Math.sin(psi), h: bottom + f - f * Math.cos(psi) })
    }
  } else {
    rows.push({ d: 0, h: bottom })
  }
  if (b > 0) {
    const K = arcSegments(b, HALF_PI, lod, 1)
    for (let k = 0; k <= K; k++) {
      const psi = (HALF_PI * k) / K
      rows.push({ d: b - b * Math.cos(psi), h: t - b + b * Math.sin(psi) })
    }
  } else {
    rows.push({ d: 0, h: t })
  }
  return rows
}

interface SlabLoop {
  contour: ContourLike
  /** +1 — наружный контур (материал внутри), −1 — отверстие или карман. */
  sign: 1 | -1
  rows: Row[]
}

/**
 * Объём плиты по горизонтальным сечениям. Сечение на высоте h — контуры, смещённые эквидистантой
 * на d(h) в сторону материала; d линейна между рядами, площадь эквидистанты квадратична по d,
 * поэтому формула Симпсона на каждом участке между рядами точна.
 */
function slabVolume(loops: readonly SlabLoop[]): number {
  const heights = [...new Set(loops.flatMap((l) => l.rows.map((r) => r.h)))].sort((a, b) => a - b)
  const dAt = (rows: readonly Row[], h: number): number => {
    if (h <= rows[0]!.h) return rows[0]!.d
    for (let j = 1; j < rows.length; j++) {
      const a = rows[j - 1]!
      const b = rows[j]!
      if (h <= b.h) return b.h - a.h < 1e-15 ? b.d : a.d + ((b.d - a.d) * (h - a.h)) / (b.h - a.h)
    }
    return rows[rows.length - 1]!.d
  }
  let volume = 0
  for (let i = 1; i < heights.length; i++) {
    const h0 = heights[i - 1]!
    const h1 = heights[i]!
    if (h1 - h0 < 1e-15) continue
    const mid = (h0 + h1) / 2
    // Какие контуры есть на этом участке, решает его середина (дно кармана — граница участков).
    const live = loops.filter((l) => mid > l.rows[0]!.h && mid < l.rows[l.rows.length - 1]!.h)
    const area = (h: number) => {
      let a = 0
      for (const l of live) {
        const d = dAt(l.rows, h)
        const c = offsetContour(l.contour, l.sign > 0 ? -d : d)
        if (!c) throw new Error('эквидистанта выродилась')
        a += l.sign * Math.abs(contourArea(c))
      }
      return a
    }
    volume += ((h1 - h0) / 6) * (area(h0) + 4 * area(mid) + area(h1))
  }
  return volume
}

function sameMesh(a: MeshData, b: MeshData) {
  expect(a.positions).toEqual(b.positions)
  expect(a.normals).toEqual(b.normals)
  expect(a.uvs).toEqual(b.uvs)
  expect(a.indices).toEqual(b.indices)
}

const triangles = (mesh: MeshData) => mesh.indices.length / 3

describe('контуры', () => {
  it('площади простых контуров — точно как у вписанных многоугольников', () => {
    expect(contourArea(rectContour(0.3, 0.2))).toBeCloseTo(0.06, 15)
    expect(contourArea(ngonContour(6, 0.1, 0.3))).toBeCloseTo(3 * 0.01 * Math.sin(Math.PI / 3), 15)
    for (const lod of LODS) {
      const r = 0.02
      expect(contourArea(roundedRectContour(0.3, 0.2, r, lod))).toBeCloseTo(0.06 - 4 * cornerLoss(r, lod), 14)
      const n = circleSegments(0.05, lod)
      expect(circleContour(0.05, lod).length).toBe(n)
      expect(contourArea(circleContour(0.05, lod))).toBeCloseTo(0.5 * n * 0.0025 * Math.sin((2 * Math.PI) / n), 14)
      const rs = 0.01
      const ks = Math.max(2, Math.ceil(circleSegments(rs, lod) / 2))
      expect(contourArea(slotContour(0.1, 0.02, lod))).toBeCloseTo(0.08 * 0.02 + ks * rs * rs * Math.sin(Math.PI / ks), 14)
    }
    // Радиус скругления прямоугольника ограничен половиной меньшей стороны.
    expect(contourArea(roundedRectContour(0.1, 0.04, 1))).toBeCloseTo(0.004 - 4 * cornerLoss(0.02, 0), 14)
    expect(roundedRectContour(0.1, 0.04, 0)).toEqual(rectContour(0.1, 0.04))
  })

  it('кольцевой сектор и дуговой паз', () => {
    const o = { innerRadius: 0.05, outerRadius: 0.08, startAngle: 0.2, endAngle: 1.4 }
    const span = 1.2
    const ko = arcSegments(0.08, span, 0, 1)
    const ki = arcSegments(0.05, span, 0, 1)
    const sector = 0.5 * ko * 0.0064 * Math.sin(span / ko) - 0.5 * ki * 0.0025 * Math.sin(span / ki)
    expect(contourArea(arcContour(o))).toBeCloseTo(sector, 14)
    // Скруглённые концы добавляют по полумногоугольнику радиуса (R − r)/2.
    const rr = 0.015
    const k = Math.max(2, Math.ceil(circleSegments(rr, 0) / 2))
    expect(contourArea(arcContour({ ...o, roundEnds: true }))).toBeCloseTo(sector + k * rr * rr * Math.sin(Math.PI / k), 14)
    // Сектор круга (без внутреннего радиуса) — с вершиной в центре.
    const pie = arcContour({ innerRadius: 0, outerRadius: 0.1, startAngle: 0, endAngle: HALF_PI })
    expect(pie[pie.length - 1]).toEqual([0, 0])
    expect(() => arcContour({ ...o, endAngle: o.startAngle + 2 * Math.PI })).toThrow(/2π/)
    expect(() => arcContour({ ...o, innerRadius: 0.09 })).toThrow(/Внутренний радиус дуги/)
    expect(() => arcContour({ ...o, innerRadius: 0, roundEnds: true })).toThrow(/ненулевого внутреннего радиуса/)
  })

  it('скругление углов многоугольника: выпуклые срезаются, вогнутые заполняются', () => {
    for (const lod of LODS) {
      const r = 0.01
      expect(contourArea(filletContour(rectContour(0.1, 0.1), r, lod))).toBeCloseTo(0.01 - 4 * cornerLoss(r, lod), 14)
      // Г-образный контур: пять выпуклых углов и один вогнутый.
      const L: Contour = [
        [0, 0],
        [0.2, 0],
        [0.2, 0.1],
        [0.1, 0.1],
        [0.1, 0.2],
        [0, 0.2],
      ]
      expect(contourArea(filletContour(L, r, lod))).toBeCloseTo(0.03 - 4 * cornerLoss(r, lod), 14)
    }
    // Радиус уменьшается, чтобы касательные поместились в половины сторон.
    expect(contourArea(filletContour(rectContour(0.1, 0.1), 0.08))).toBeCloseTo(0.01 - 4 * cornerLoss(0.05, 0), 14)
    expect(() => filletContour(rectContour(1, 1), -1)).toThrow(/не может быть отрицательным/)
  })

  it('эквидистанта: прямоугольник остаётся прямоугольником, вырождение — null', () => {
    const rect = rectContour(0.3, 0.2)
    expect(contourArea(offsetContour(rect, 0.01)!)).toBeCloseTo(0.32 * 0.22, 15)
    expect(contourArea(offsetContour(rect, -0.01)!)).toBeCloseTo(0.28 * 0.18, 15)
    // Обход по часовой стрелке: смещение по-прежнему наружу, обход сохраняется.
    const cw = [...rect].reverse()
    expect(contourArea(offsetContour(cw, 0.01)!)).toBeCloseTo(-0.32 * 0.22, 15)
    expect(offsetContour(rect, -0.1)).toBeNull()
    expect(offsetContour(rect, -0.2)).toBeNull()
    // Срез углов «на ус»: A(d) = A + P·d + d²·Σtg(θ/2); у Г-образного контура Σtg(θ/2) = 5 − 1.
    const L: Contour = [
      [0, 0],
      [0.2, 0],
      [0.2, 0.1],
      [0.1, 0.1],
      [0.1, 0.2],
      [0, 0.2],
    ]
    for (const d of [-0.02, -0.005, 0.005, 0.03]) expect(contourArea(offsetContour(L, d)!)).toBeCloseTo(0.03 + 0.8 * d + 4 * d * d, 15)
    expect(() => offsetContour(rect, Number.NaN)).toThrow(/числом/)
  })

  it('окружность отверстий, сетка точек, сдвиг и поворот', () => {
    const bolts = boltCircle(6, 0.1, 0.3)
    expect(bolts.length).toBe(6)
    bolts.forEach(([x, y], i) => {
      expect(Math.hypot(x, y)).toBeCloseTo(0.1, 15)
      expect(Math.atan2(y, x)).toBeCloseTo(Math.atan2(Math.sin(0.3 + (i * Math.PI) / 3), Math.cos(0.3 + (i * Math.PI) / 3)), 12)
    })
    expect(gridPoints(3, 2, 0.1, 0.2).map(([x, y]) => [Number(x.toFixed(12)), Number(y.toFixed(12))])).toEqual([
      [-0.1, -0.1],
      [0, -0.1],
      [0.1, -0.1],
      [-0.1, 0.1],
      [0, 0.1],
      [0.1, 0.1],
    ])
    const slot = slotContour(0.1, 0.02)
    expect(contourArea(rotateContour(translateContour(slot, 0.3, -0.1), 1.1))).toBeCloseTo(contourArea(slot), 15)
    expect(translateContour([[1, 2]], 0.5, -1)).toEqual([[1.5, 1]])
    expect(() => boltCircle(0, 0.1)).toThrow(/целым/)
    expect(() => gridPoints(2, 0, 0.1, 0.1)).toThrow(/целыми/)
    expect(() => slotContour(0.01, 0.02)).toThrow(/Длина паза/)
    expect(() => ngonContour(2, 0.1)).toThrow(/не меньше трёх/)
    expect(() => rectContour(0, 1)).toThrow(/Ширина прямоугольника: нужно положительное число/)
  })
})

describe('плиты', () => {
  it('прямоугольная плита без скруглений: точные габариты и объём', () => {
    for (const lod of LODS) {
      const mesh = buildMesh((m) => plate(m, { contour: rectContour(0.3, 0.2), thickness: 0.004, bevel: 0, lod }))
      const r = expectSolid(mesh)
      expect(relError(r.volume, 0.3 * 0.2 * 0.004)).toBeLessThan(1e-6)
      const box = meshBounds(mesh)
      for (const [v, e] of [
        [box.min, [-0.15, 0, -0.1]],
        [box.max, [0.15, 0.004, 0.1]],
      ] as const) {
        expect(v.x).toBeCloseTo(e[0], 7)
        expect(v.y).toBeCloseTo(e[1], 7)
        expect(v.z).toBeCloseTo(e[2], 7)
      }
      expect(eulerCharacteristic(mesh)).toBe(2)
    }
    // Контур в плане: точка (x, y) — в (x, ·, −y), обход не важен.
    const tri: Contour = [
      [0, 0],
      [0, 0.1],
      [0.2, 0],
    ]
    const box = meshBounds(buildMesh((m) => plate(m, { contour: tri, thickness: 0.003 })))
    expect(box.min.z).toBeCloseTo(-0.1, 6)
    expect(box.max.z).toBeCloseTo(0, 6)
    expect(box.max.x).toBeCloseTo(0.2, 6)
  })

  it('скруглённые кромки: объём по сечениям точно совпадает с четвертью окружности на каждой кромке', () => {
    const outer = roundedRectContour(0.3, 0.2, 0.03)
    const holes = [translateContour(circleContour(0.02), -0.08, 0.03), translateContour(rotateContour(slotContour(0.07, 0.02), 0.4), 0.07, -0.02)]
    for (const lod of LODS) {
      for (const [t, bevel] of [
        [0.004, 0.0005],
        [0.006, 0.0025],
        [0.002, 0.005],
      ] as const) {
        const mesh = buildMesh((m) => plate(m, { contour: outer, holes, thickness: t, bevel, lod }))
        const r = expectSolid(mesh)
        const b = Math.min(bevel, 0.45 * t)
        const rows = edgeRows(t, b, lod)
        const expected = slabVolume([{ contour: outer, sign: 1, rows }, ...holes.map((h) => ({ contour: h, sign: -1 as const, rows }))])
        expect(relError(r.volume, expected)).toBeLessThan(1e-5)
        expect(eulerCharacteristic(mesh)).toBe(2 - 2 * holes.length)
        const box = meshBounds(mesh)
        expect(box.max.x).toBeCloseTo(0.15, 6)
        expect(box.min.y).toBeCloseTo(0, 7)
        expect(box.max.y).toBeCloseTo(t, 7)
      }
    }
  })

  it('отверстия и карманы: объём, топология, скругление дна кармана', () => {
    const t = 0.008
    const outer = rectContour(0.3, 0.2)
    const holes = [translateContour(circleContour(0.012), -0.1, 0.05), translateContour(circleContour(0.012), -0.1, -0.05)]
    const pocket = translateContour(roundedRectContour(0.12, 0.08, 0.012), 0.05, 0)
    for (const lod of LODS) {
      const sharp = buildMesh((m) => plate(m, { contour: outer, holes, pockets: [{ contour: pocket, depth: 0.005 }], thickness: t, bevel: 0, lod }))
      const exact = (0.06 - holes.reduce((s, h) => s + contourArea(h), 0)) * t - contourArea(pocket) * 0.005
      expect(relError(expectSolid(sharp).volume, exact)).toBeLessThan(1e-6)
      expect(eulerCharacteristic(sharp)).toBe(2 - 2 * holes.length)
      // Скругление дна радиусом 3 мм и кромок 0,5 мм.
      const f = 0.003
      const b = 0.0005
      const rounded = buildMesh((m) => plate(m, { contour: outer, holes, pockets: [{ contour: pocket, depth: 0.005, floorRadius: f }], thickness: t, bevel: b, lod }))
      const rows = edgeRows(t, b, lod)
      const expected = slabVolume([
        { contour: outer, sign: 1, rows },
        ...holes.map((h) => ({ contour: h, sign: -1 as const, rows })),
        { contour: pocket, sign: -1, rows: pocketRows(t, 0.005, f, Math.min(b, 0.45 * 0.005), lod) },
      ])
      expect(relError(expectSolid(rounded).volume, expected)).toBeLessThan(1e-5)
      expect(eulerCharacteristic(rounded)).toBe(2 - 2 * holes.length)
    }
  })

  it('слишком близкие отверстия: скругление их кромок пропускается, тело остаётся замкнутым', () => {
    // Перемычка 0,6 мм между отверстиями, скругление 0,5 мм: эквидистанты задели бы друг друга.
    const holes = [translateContour(circleContour(0.01), -0.0103, 0), translateContour(circleContour(0.01), 0.0103, 0)]
    for (const lod of LODS) {
      const mesh = buildMesh((m) => plate(m, { contour: rectContour(0.1, 0.06), holes, thickness: 0.004, bevel: 0.0005, lod }))
      const r = expectSolid(mesh)
      expect(eulerCharacteristic(mesh)).toBe(-2)
      const sharp = (0.006 - 2 * contourArea(holes[0]!)) * 0.004
      expect(r.volume).toBeLessThan(sharp)
      expect(r.volume).toBeGreaterThan(sharp * 0.98)
    }
  })

  it('плита: ошибки в контурах и параметрах', () => {
    const outer = rectContour(0.3, 0.2)
    const make = (o: Partial<Parameters<typeof plate>[1]>) => () => buildMesh((m) => plate(m, { contour: outer, thickness: 0.004, ...o }))
    expect(make({ holes: [translateContour(circleContour(0.01), 0.2, 0)] })).toThrow(/Отверстие 0 выходит за наружный контур/)
    expect(make({ holes: [translateContour(circleContour(0.01), 0.145, 0)] })).toThrow(/выходит за наружный контур/)
    expect(make({ holes: [circleContour(0.01), translateContour(circleContour(0.01), 0.015, 0)] })).toThrow(/Отверстие 0 и отверстие 1 пересекаются/)
    expect(make({ holes: [circleContour(0.03), circleContour(0.01)] })).toThrow(/вложены/)
    expect(make({ holes: [circleContour(0.02)], pockets: [{ contour: circleContour(0.03), depth: 0.001 }] })).toThrow(/Отверстие 0 и карман 0/)
    expect(
      make({
        contour: [
          [0, 0],
          [2, 2],
          [2, 0],
          [0, 1],
        ],
      }),
    ).toThrow(/пересекает сам себя/)
    expect(
      make({
        contour: [
          [0, 0],
          [1, 0],
          [2, 0],
        ],
      }),
    ).toThrow(/вырожден/)
    expect(make({ contour: [[0, 0]] })).toThrow(/не меньше трёх различных точек/)
    expect(make({ pockets: [{ contour: circleContour(0.02), depth: 0.004 }] })).toThrow(/Карман 0: глубина/)
    expect(make({ pockets: [{ contour: circleContour(0.02), depth: 0.002, floorRadius: -1 }] })).toThrow(/радиус скругления дна/)
    expect(make({ thickness: 0 })).toThrow(/Толщина плиты: нужно положительное число/)
    expect(make({ bevel: -0.001 })).toThrow(/Скругление кромок плиты/)
    expect(make({ contour: [[0, 0], [1, Number.NaN], [1, 1]] })).toThrow(/нечисловая координата/)
  })
})

describe('типовые плоские детали', () => {
  it('фланец: кадры болтов на верхней грани, отверстия сквозные', () => {
    const o = { innerRadius: 0.05, outerRadius: 0.1, thickness: 0.006, bolts: { count: 8, circleRadius: 0.075, holeRadius: 0.005, phase: 0.2 } }
    let res: ReturnType<typeof flange> | undefined
    const mesh = buildMesh((m) => {
      res = flange(m, o)
    })
    expectSolid(mesh)
    expect(eulerCharacteristic(mesh)).toBe(2 - 2 * 9)
    expect(res!.boltFrames.length).toBe(8)
    const p = new Vector3()
    res!.boltFrames.forEach((f, i) => {
      p.setFromMatrixPosition(f)
      const a = 0.2 + (i * Math.PI) / 4
      expect(p.distanceTo(new Vector3(0.075 * Math.cos(a), 0.006, -0.075 * Math.sin(a)))).toBeLessThan(1e-12)
      // Ось Y кадра — наружу от верхней грани.
      expect(new Vector3(0, 1, 0).applyMatrix4(f).sub(p).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-12)
    })
    const box = meshBounds(mesh)
    expect(box.max.x).toBeCloseTo(0.1, 6)
    expect(box.max.y).toBeCloseTo(0.006, 7)
    // Глухой фланец без центрального отверстия и болтов.
    const blank = buildMesh((m) => flange(m, { innerRadius: 0, outerRadius: 0.05, thickness: 0.004 }))
    expectSolid(blank)
    expect(eulerCharacteristic(blank)).toBe(2)
    expect(() => buildMesh((m) => flange(m, { ...o, bolts: { ...o.bolts, circleRadius: 0.098 } }))).toThrow(/не помещаются/)
    expect(() => buildMesh((m) => flange(m, { ...o, bolts: { ...o.bolts, count: 60 } }))).toThrow(/перекрывают/)
    expect(() => buildMesh((m) => flange(m, { ...o, innerRadius: 0.1 }))).toThrow(/Внутренний радиус фланца/)
  })

  it('перфорированная полоса: число и расстановка отверстий', () => {
    const o = { length: 0.4, width: 0.05, thickness: 0.003, holeRadius: 0.012, pitch: 0.05 }
    let res: ReturnType<typeof perforatedStrip> | undefined
    const mesh = buildMesh((m) => {
      res = perforatedStrip(m, o)
    })
    expectSolid(mesh)
    // Поля: (0,4 − 2·(0,012 + 0,013)) / 0,05 = 7 шагов — 8 отверстий, симметрично.
    expect(res!.holes.length).toBe(8)
    expect(eulerCharacteristic(mesh)).toBe(2 - 2 * 8)
    expect(res!.holes[0]!.x).toBeCloseTo(-0.175, 12)
    expect(res!.holes[0]!.x + res!.holes[7]!.x).toBeCloseTo(0, 12)
    const box = meshBounds(mesh)
    expect(box.max.x).toBeCloseTo(0.2, 6)
    expect(box.max.z).toBeCloseTo(0.025, 6)
    expect(() => buildMesh((m) => perforatedStrip(m, { ...o, holeRadius: 0.025 }))).toThrow(/шире полосы/)
    expect(() => buildMesh((m) => perforatedStrip(m, { ...o, pitch: 0.02 }))).toThrow(/Шаг отверстий/)
    expect(() => buildMesh((m) => perforatedStrip(m, { ...o, length: 0.04 }))).toThrow(/слишком коротка/)
    expect(() => buildMesh((m) => perforatedStrip(m, { ...o, cornerRadius: -0.001 }))).toThrow(/углов полосы/)
  })

  it('гофрированный лист: объём — толщина на длину средней линии, габариты от впадин до гребней', () => {
    const o = { width: 0.3, length: 0.4, pitch: 0.05, depth: 0.012, thickness: 0.001 }
    // Длина средней линии y = A(1 − cos kx) на ширине листа (численно).
    const A = o.depth / 2
    const k = (2 * Math.PI) / o.pitch
    let mid = 0
    const steps = 200000
    for (let i = 0; i < steps; i++) {
      const x = ((i + 0.5) / steps) * o.width
      mid += Math.hypot(1, A * k * Math.sin(k * x)) * (o.width / steps)
    }
    const errors: number[] = []
    for (const lod of LODS) {
      const mesh = buildMesh((m) => corrugatedSheet(m, { ...o, lod }))
      const r = expectSolid(mesh)
      // Толщина точная, объём меньше только на укорочение ломаной средней линии против кривой.
      const error = relError(r.volume, o.thickness * mid * o.length)
      errors.push(error)
      expect(r.volume).toBeLessThan(o.thickness * mid * o.length)
      expect(error).toBeLessThan(lod === 0 ? 3e-3 : 1e-2)
      const box = meshBounds(mesh)
      expect(box.min.x).toBeCloseTo(-0.2, 6)
      expect(box.max.x).toBeCloseTo(0.2, 6)
      expect(box.min.z).toBeCloseTo(-0.15, 6)
      expect(box.max.z).toBeCloseTo(0.15, 6)
      // Впадины на y = 0 и гребни на y = depth + thickness — с точностью до допуска разбиения.
      expect(Math.abs(box.min.y)).toBeLessThan(1e-4)
      expect(Math.abs(box.max.y - o.depth - o.thickness)).toBeLessThan(2e-4)
    }
    expect(errors[0]!).toBeLessThan(errors[3]!)
    expect(() => buildMesh((m) => corrugatedSheet(m, { ...o, depth: 0.05, pitch: 0.02 }))).toThrow(/Гофр слишком крутой/)
  })

  it('вафельная и изосеточная панели: замкнутые тела, рёбра на всю высоту', () => {
    const o = { length: 0.4, width: 0.3, skin: 0.002, ribHeight: 0.012, ribThickness: 0.003, pitchX: 0.08 }
    for (const pattern of ['orthogrid', 'isogrid'] as const) {
      for (const lod of [0, 2] as const) {
        const mesh = buildMesh((m) => ribbedPanel(m, { ...o, pattern, lod }))
        const r = expectSolid(mesh)
        expect(eulerCharacteristic(mesh)).toBe(2)
        const box = meshBounds(mesh)
        expect(box.min.y).toBeCloseTo(0, 7)
        expect(box.max.y).toBeCloseTo(0.014, 6)
        expect(box.max.x).toBeCloseTo(0.2, 6)
        expect(box.max.z).toBeCloseTo(0.15, 6)
        // Объём между полотном и сплошной плитой: рёбра занимают меньшую часть площади.
        expect(r.volume).toBeGreaterThan(0.4 * 0.3 * 0.002 * 1.2)
        expect(r.volume).toBeLessThan(0.4 * 0.3 * 0.014 * 0.5)
      }
    }
    expect(() => buildMesh((m) => ribbedPanel(m, { ...o, ribThickness: 0.07 }))).toThrow(/Рёбра слишком толстые/)
    expect(() => buildMesh((m) => ribbedPanel(m, { ...o, pattern: 'isogrid', ribThickness: 0.04 }))).toThrow(/Рёбра слишком толстые/)
    expect(() => buildMesh((m) => ribbedPanel(m, { ...o, edgeWidth: 0.2 }))).toThrow(/Окантовка шире панели/)
  })
})

describe('гнутые листовые детали', () => {
  /** Объём согнутого листа без скруглений кромок: прямые участки плюс многоугольные кольцевые секторы гибов. */
  function sheetVolume(width: number, t: number, flats: readonly number[], bends: readonly { angle: number; radius: number }[], lod: Lod): number {
    let area = t * flats.reduce((s, f) => s + f, 0)
    for (const b of bends) {
      const k = arcSegments(b.radius + t, Math.abs(b.angle), lod, 1)
      area += 0.5 * k * Math.sin(Math.abs(b.angle) / k) * t * (2 * b.radius + t)
    }
    return area * width
  }

  it('гнутый лист: объём равен объёму развёртки по средней линии, точки развёртки и кадры', () => {
    const t = 0.002
    const flats = [0.05, 0.04, 0.06]
    const bends = [
      { angle: HALF_PI, radius: 0.003 },
      { angle: -1.1, radius: 0.004 },
    ]
    for (const lod of LODS) {
      let res: ReturnType<typeof bentSheet> | undefined
      const mesh = buildMesh((m) => {
        res = bentSheet(m, { width: 0.03, flats, bends, thickness: t, bevel: 0, lod })
      })
      const r = expectSolid(mesh)
      expect(relError(r.volume, sheetVolume(0.03, t, flats, bends, lod))).toBeLessThan(1e-5)
      // Длина развёртки: прямые участки и гибы по средней линии.
      expect(res!.flatLength).toBeCloseTo(0.15 + (0.003 + t / 2) * HALF_PI + (0.004 + t / 2) * 1.1, 12)
      expect(res!.map(0, 0, 0).distanceTo(new Vector3())).toBeLessThan(1e-12)
      expect(res!.map(0.02, 0.01, t).distanceTo(new Vector3(0.02, t, -0.01))).toBeLessThan(1e-12)
      // Конец первого гиба на нижней (наружной) стороне: на (r + t) правее и выше линии касания.
      const u1 = 0.05 + (0.003 + t / 2) * HALF_PI
      expect(res!.map(u1, 0, 0).distanceTo(new Vector3(0.05 + 0.003 + t, 0.003 + t, 0))).toBeLessThan(1e-12)
      const x = new Vector3()
      const y = new Vector3()
      const z = new Vector3()
      for (const side of ['top', 'bottom'] as const) {
        const f = res!.frame(u1 + 0.01, 0.005, side)
        f.extractBasis(x, y, z)
        expect(f.determinant()).toBeCloseTo(1, 12)
        expect(x.distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-12)
        expect(y.distanceTo(new Vector3(side === 'top' ? -1 : 1, 0, 0))).toBeLessThan(1e-12)
      }
    }
  })

  it('гнутый лист с отверстиями и скруглёнными углами', () => {
    const o = {
      width: 0.04,
      flats: [0.05, 0.06],
      bends: [{ angle: 2.2, radius: 0.004 }],
      thickness: 0.0025,
      holes: [
        { u: 0.02, w: 0.01, radius: 0.004 },
        { u: 0.02, w: -0.01, radius: 0.004 },
        { u: 0.09, w: 0, radius: 0.005 },
      ],
      cornerRadius: 0.006,
    }
    for (const lod of LODS) {
      const mesh = buildMesh((m) => bentSheet(m, { ...o, lod }))
      expectSolid(mesh)
      expect(eulerCharacteristic(mesh)).toBe(2 - 2 * 3)
    }
    const make = (extra: object) => () => buildMesh((m) => bentSheet(m, { ...o, ...extra }))
    expect(make({ flats: [0.05] })).toThrow(/на один больше/)
    expect(make({ bends: [{ angle: Math.PI, radius: 0.004 }] })).toThrow(/по модулю меньше π/)
    expect(make({ holes: [{ u: 0.052, w: 0, radius: 0.004 }] })).toThrow(/Отверстие 0 заходит на зону гиба/)
    expect(make({ holes: [{ u: 0.02, w: 0.018, radius: 0.004 }] })).toThrow(/выходит за край листа/)
    expect(make({ holes: [o.holes[0]!, { u: 0.024, w: 0.008, radius: 0.004 }] })).toThrow(/Отверстия 0 и 1 пересекаются/)
    expect(make({ cornerRadius: 0.05 })).toThrow(/Крайние участки листа/)
    expect(make({ cornerRadius: 0.025, flats: [0.08, 0.08] })).toThrow(/больше половины его ширины/)
  })

  it('уголок-кронштейн: полки до наружной линии гиба, кадры отверстий на внутренней стороне', () => {
    const o = { width: 0.04, legA: 0.06, legB: 0.05, thickness: 0.003, bendRadius: 0.004, holes: { radius: 0.003, a: 2, b: [[0.03, 0]] as const } }
    const t = o.thickness
    const r = o.bendRadius
    const setback = r + t
    for (const lod of LODS) {
      let res: ReturnType<typeof bracketL> | undefined
      const mesh = buildMesh((m) => {
        res = bracketL(m, { ...o, lod })
      })
      expectSolid(mesh)
      expect(eulerCharacteristic(mesh)).toBe(2 - 2 * 3)
      const box = meshBounds(mesh)
      expect(box.min.x).toBeCloseTo(0, 6)
      expect(box.max.x).toBeCloseTo(o.legA, 6)
      expect(box.min.y).toBeCloseTo(0, 6)
      expect(box.max.y).toBeCloseTo(o.legB, 6)
      expect(box.max.z).toBeCloseTo(o.width / 2, 6)
      expect(box.min.z).toBeCloseTo(-o.width / 2, 6)
      expect(res!.flatLength).toBeCloseTo(o.legA + o.legB - 2 * setback + (r + t / 2) * HALF_PI, 12)
      const frames = res!.holeFrames
      expect(frames.length).toBe(3)
      const p = new Vector3()
      const y = new Vector3()
      // Полка A: два отверстия поперёк, посередине прямой части; ось Y — вверх (внутренняя сторона).
      for (const [i, w] of [
        [0, -0.01],
        [1, 0.01],
      ] as const) {
        p.setFromMatrixPosition(frames[i]!)
        expect(p.distanceTo(new Vector3((o.legA - setback) / 2, t, -w))).toBeLessThan(1e-12)
        y.setFromMatrixColumn(frames[i]!, 1)
        expect(y.distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-12)
      }
      // Полка B: отверстие в 30 мм от наружной линии гиба; внутренняя сторона смотрит к −X.
      p.setFromMatrixPosition(frames[2]!)
      expect(p.distanceTo(new Vector3(o.legA - t, 0.03, 0))).toBeLessThan(1e-12)
      y.setFromMatrixColumn(frames[2]!, 1)
      expect(y.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-12)
      // Без скруглений — точный объём: полки и многоугольный сектор гиба.
      const plain = expectSolid(buildMesh((m) => bracketL(m, { width: o.width, legA: o.legA, legB: o.legB, thickness: t, bendRadius: r, bevel: 0, cornerRadius: 0, lod })))
      expect(relError(plain.volume, sheetVolume(o.width, t, [o.legA - setback, o.legB - setback], [{ angle: HALF_PI, radius: r }], lod))).toBeLessThan(1e-5)
    }
    // Тупой уголок: длины полок — по-прежнему до пересечения наружных поверхностей.
    expectSolid(buildMesh((m) => bracketL(m, { width: 0.03, legA: 0.05, legB: 0.05, thickness: 0.002, angle: 2.0 })))
    expect(() => buildMesh((m) => bracketL(m, { ...o, legA: 0.01 }))).toThrow(/слишком коротки/)
    expect(() => buildMesh((m) => bracketL(m, { ...o, angle: Math.PI }))).toThrow(/\(0, π\)/)
    expect(() => buildMesh((m) => bracketL(m, { ...o, holes: { radius: 0.003, a: 1.5 } }))).toThrow(/целым неотрицательным/)
  })
})

describe('профили и вытягивание', () => {
  const lossE = (e: number, lod: Lod) => cornerLoss(e, lod)

  it('сечения прессованных профилей: обход по часовой стрелке, площадь с галтелями и притуплениями', () => {
    for (const lod of LODS) {
      const t = 0.004
      const e = 0.0005
      const rf = 0.5 * t
      const cases: [string, Profile, number][] = [
        ['уголок', angleProfile({ width: 0.04, height: 0.03, thickness: t, lod }), t * (0.04 + 0.03 - t) + cornerLoss(rf, lod) - 5 * lossE(e, lod)],
        ['швеллер', channelProfile({ width: 0.04, height: 0.08, thickness: t, flangeThickness: 0.005, lod }), 0.04 * 0.08 - (0.04 - t) * (0.08 - 0.01) + 2 * cornerLoss(rf, lod) - 6 * lossE(e, lod)],
        ['тавр', teeProfile({ width: 0.05, height: 0.04, thickness: 0.005, webThickness: t, lod }), 0.05 * 0.005 + t * (0.04 - 0.005) + 2 * cornerLoss(rf, lod) - 6 * lossE(e, lod)],
        ['двутавр', iBeamProfile({ width: 0.05, height: 0.1, flangeThickness: 0.006, webThickness: t, lod }), 2 * 0.05 * 0.006 + t * (0.1 - 0.012) + 4 * cornerLoss(rf, lod) - 8 * lossE(e, lod)],
        ['зет', zProfile({ width: 0.03, height: 0.06, thickness: t, lod }), 2 * 0.03 * t + t * (0.06 - 2 * t) + 2 * cornerLoss(rf, lod) - 6 * lossE(e, lod)],
      ]
      for (const [name, profile, area] of cases) {
        expect(profile.closed, name).toBe(true)
        expect(relError(sectionArea(profile), area), name).toBeLessThan(1e-9)
        // Обход по часовой стрелке: площадь по точкам отрицательна.
        const pts = profilePoints(profile)
        let twice = 0
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i]!
          const b = pts[(i + 1) % pts.length]!
          twice += a.x * b.y - b.x * a.y
        }
        expect(twice, name).toBeLessThan(0)
        // Вытянутое сечение — замкнутое тело объёмом площадь × длина.
        const mesh = buildMesh((m) => extrude(m, profile, 0.5))
        expect(relError(expectSolid(mesh).volume, area * 0.5), name).toBeLessThan(1e-5)
      }
    }
  })

  /** Площадь гнутого сечения: полоса по средней линии с острыми углами, поправки на гибы и притупления концов. */
  function formedArea(mid: readonly (readonly [number, number])[], t: number, r: number, e: number, lod: Lod): number {
    let length = 0
    for (let i = 1; i < mid.length; i++) length += Math.hypot(mid[i]![0] - mid[i - 1]![0], mid[i]![1] - mid[i - 1]![1])
    let area = t * length
    for (let i = 1; i < mid.length - 1; i++) {
      const a = Math.atan2(mid[i]![1] - mid[i - 1]![1], mid[i]![0] - mid[i - 1]![0])
      const b = Math.atan2(mid[i + 1]![1] - mid[i]![1], mid[i + 1]![0] - mid[i]![0])
      const turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))
      const sector = (radius: number) => {
        const k = arcSegments(radius, turn, lod, 1)
        return radius * radius * Math.tan(turn / 2) - 0.5 * k * radius * radius * Math.sin(turn / k)
      }
      // Наружная сторона гиба теряет угол радиуса r + t, внутренняя получает угол радиуса r.
      area += sector(r) - sector(r + t)
    }
    return area - 4 * cornerLoss(e, lod)
  }

  it('гнутые профили: площадь — полоса по средней линии с поправками на гибы', () => {
    for (const lod of LODS) {
      const t = 0.002
      const e = 0.0005
      const channel = channelProfile({ width: 0.03, height: 0.05, thickness: t, formed: true, lod })
      const channelMid = [
        [0.03, t / 2],
        [t / 2, t / 2],
        [t / 2, 0.05 - t / 2],
        [0.03, 0.05 - t / 2],
      ] as const
      expect(relError(sectionArea(channel), formedArea(channelMid, t, t, e, lod))).toBeLessThan(1e-9)
      const angle = angleProfile({ width: 0.03, height: 0.025, thickness: t, formed: true, filletRadius: 0.003, lod })
      expect(relError(sectionArea(angle), formedArea([[0.03, t / 2], [t / 2, t / 2], [t / 2, 0.025]], t, 0.003, e, lod))).toBeLessThan(1e-9)
      // Омега: отбортовки по 15 мм, верх 30 мм, наклонные стенки.
      const hat = hatProfile({ width: 0.09, height: 0.03, topWidth: 0.03, flange: 0.015, thickness: t, lod })
      const W = 0.045
      const run = W - 0.015 - 0.015
      const hatMid = [
        [-W, t / 2],
        [-0.015 - run, t / 2],
        [-0.015, 0.03 - t / 2],
        [0.015, 0.03 - t / 2],
        [0.015 + run, t / 2],
        [W, t / 2],
      ] as const
      expect(relError(sectionArea(hat), formedArea(hatMid, t, t, e, lod))).toBeLessThan(1e-9)
      for (const profile of [channel, angle, hat, zProfile({ width: 0.03, height: 0.05, thickness: t, formed: true, lod })]) {
        expect(relError(expectSolid(buildMesh((m) => extrude(m, profile, 0.3))).volume, sectionArea(profile) * 0.3)).toBeLessThan(1e-5)
      }
    }
  })

  it('прямоугольная труба: канал открыт насквозь, площадь — разность контуров', () => {
    for (const lod of LODS) {
      const t = 0.003
      const tube = rectTubeProfile({ width: 0.06, height: 0.04, thickness: t, lod })
      const ro = 1.5 * t
      const ri = ro - t
      const area = 0.06 * 0.04 - 4 * cornerLoss(ro, lod) - ((0.06 - 2 * t) * (0.04 - 2 * t) - 4 * cornerLoss(ri, lod))
      expect(relError(sectionArea(tube), area)).toBeLessThan(1e-9)
      const mesh = buildMesh((m) => extrude(m, tube, 0.4))
      expect(relError(expectSolid(mesh).volume, area * 0.4)).toBeLessThan(1e-5)
      expect(eulerCharacteristic(mesh)).toBe(0)
    }
    expect(() => rectTubeProfile({ width: 0.02, height: 0.04, thickness: 0.01 })).toThrow(/толще половины/)
  })

  it('вытягивание: оси, развёртка, открытые торцы', () => {
    const profile = angleProfile({ width: 0.04, height: 0.03, thickness: 0.004 })
    const box = meshBounds(buildMesh((m) => extrude(m, profile, 0.5)))
    // Сечение (x, y) — в плоскости YZ: (·, y, −x), вытягивание вдоль +X.
    const expectBox = (v: Vector3, x: number, y: number, z: number) => {
      expect(v.x).toBeCloseTo(x, 7)
      expect(v.y).toBeCloseTo(y, 7)
      expect(v.z).toBeCloseTo(z, 7)
    }
    expectBox(box.min, 0, 0, -0.04)
    expectBox(box.max, 0.5, 0.03, 0)
    const shifted = meshBounds(buildMesh((m) => extrude(m, profile, 0.5, {}, -0.25)))
    expect(shifted.min.x).toBeCloseTo(-0.25, 7)
    const open = analyzeMesh(buildMesh((m) => extrude(m, profile, 0.5, { capStart: false })))
    expect(open.openEdges).toBeGreaterThan(0)
    expect(open.flippedTriangles).toBe(0)
    // Развёртка в метрах: v вдоль вытягивания.
    const mesh = buildMesh((m) => extrude(m, profile, 0.5, { capStart: false, capEnd: false }))
    let vMax = 0
    for (let i = 1; i < mesh.uvs.length; i += 2) vMax = Math.max(vMax, mesh.uvs[i]!)
    expect(vMax).toBeCloseTo(0.5, 6)
    expect(() => buildMesh((m) => extrude(m, profile, 0))).toThrow(/Длина вытягивания/)
  })

  it('профили: ошибки в размерах', () => {
    expect(() => angleProfile({ width: 0.004, height: 0.03, thickness: 0.004 })).toThrow(/меньше его полок/)
    expect(() => angleProfile({ width: 0.04, height: 0.03, thickness: 0.004, filletRadius: 0.05 })).toThrow(/Галтель/)
    expect(() => channelProfile({ width: 0.04, height: 0.006, thickness: 0.004 })).toThrow(/не помещаются/)
    expect(() => channelProfile({ width: 0.04, height: 0.05, thickness: 0.004, flangeThickness: 0.005, formed: true })).toThrow(/одной толщины/)
    expect(() => iBeamProfile({ width: 0.05, height: 0.01, flangeThickness: 0.006, webThickness: 0.004 })).toThrow(/двутавра/)
    expect(() => teeProfile({ width: 0.003, height: 0.04, thickness: 0.004, webThickness: 0.004 })).toThrow(/тавра/)
    expect(() => zProfile({ width: 0.03, height: 0.006, thickness: 0.004 })).toThrow(/зета/)
    expect(() => hatProfile({ width: 0.05, height: 0.03, topWidth: 0.03, flange: 0.015, thickness: 0.002 })).toThrow(/меньше суммы/)
    expect(() => hatProfile({ width: 0.09, height: 0.003, topWidth: 0.03, flange: 0.015, thickness: 0.002 })).toThrow(/слишком мала/)
  })
})

describe('детализация, повторяемость, случайный перебор', () => {
  it('число треугольников не растёт от крупного плана к дальнему', () => {
    const makers: ((lod: Lod) => MeshData)[] = [
      (lod) => buildMesh((m) => plate(m, { contour: roundedRectContour(0.3, 0.2, 0.02, lod), holes: [circleContour(0.03, lod)], pockets: [{ contour: translateContour(circleContour(0.02, lod), 0.09, 0), depth: 0.002, floorRadius: 0.001 }], thickness: 0.004, lod })),
      (lod) => buildMesh((m) => flange(m, { innerRadius: 0.05, outerRadius: 0.1, thickness: 0.006, bolts: { count: 8, circleRadius: 0.075, holeRadius: 0.005 }, lod })),
      (lod) => buildMesh((m) => corrugatedSheet(m, { width: 0.3, length: 0.4, pitch: 0.05, depth: 0.012, thickness: 0.001, lod })),
      (lod) => buildMesh((m) => bracketL(m, { width: 0.04, legA: 0.06, legB: 0.05, thickness: 0.003, holes: { radius: 0.003, a: 2, b: 1 }, lod })),
      (lod) => buildMesh((m) => ribbedPanel(m, { length: 0.4, width: 0.3, skin: 0.002, ribHeight: 0.012, ribThickness: 0.003, pitchX: 0.08, lod })),
      (lod) => buildMesh((m) => extrude(m, rectTubeProfile({ width: 0.06, height: 0.04, thickness: 0.003, lod }), 0.4)),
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
        ribbedPanel(m, { length: 0.3, width: 0.2, skin: 0.002, ribHeight: 0.01, ribThickness: 0.003, pitchX: 0.07, pattern: 'isogrid', lod: 1 })
        bentSheet(m, { width: 0.04, flats: [0.05, 0.03, 0.05], bends: [{ angle: 1.2, radius: 0.004 }, { angle: -1.2, radius: 0.004 }], thickness: 0.002, holes: [{ u: 0.02, w: 0, radius: 0.004 }], lod: 0 })
        extrude(m, hatProfile({ width: 0.09, height: 0.03, topWidth: 0.03, flange: 0.015, thickness: 0.002 }), 0.3)
      })
    sameMesh(make(), make())
  })

  it('зеркальное преобразование построителя не выворачивает плиту', () => {
    const mirror = new Matrix4().makeScale(1, 1, -1)
    const mesh = buildMesh((m) => m.withTransform(mirror, () => plate(m, { contour: rectContour(0.2, 0.1), holes: [circleContour(0.02)], thickness: 0.004 })))
    expectSolid(mesh)
  })

  it('случайные плиты с отверстиями и карманами: замкнутость, топология и точный объём', () => {
    const rng = new Rng('kit-plate-sweep')
    for (let iter = 0; iter < 40; iter++) {
      const lod = rng.int(4) as Lod
      const W = rng.range(0.1, 0.5)
      const H = rng.range(0.1, 0.4)
      const t = rng.range(0.002, 0.012)
      const outer = rng.chance(0.5) ? rectContour(W, H) : roundedRectContour(W, H, rng.range(0, 0.3) * Math.min(W, H), lod)
      const nx = 1 + rng.int(4)
      const ny = 1 + rng.int(3)
      const cw = (W * 0.8) / nx
      const ch = (H * 0.8) / ny
      const cell = Math.min(cw, ch)
      const holes: Contour[] = []
      const pockets: { contour: Contour; depth: number; floorRadius: number }[] = []
      for (const [cx, cy] of gridPoints(nx, ny, cw, ch)) {
        const x = cx + rng.jitter(0.08 * cell)
        const y = cy + rng.jitter(0.08 * cell)
        const size = rng.range(0.15, 0.3) * cell
        let shape: Contour
        // Радиус вписанной окружности: скругление дна кармана меньше него не вырождает дно.
        let inradius: number
        switch (rng.int(4)) {
          case 0:
            shape = circleContour(size, lod)
            inradius = 0.9 * size
            break
          case 1:
            shape = rotateContour(slotContour(2 * size, size, lod), rng.range(0, Math.PI))
            inradius = 0.45 * size
            break
          case 2: {
            const sides = 3 + rng.int(6)
            shape = ngonContour(sides, size, rng.range(0, 1))
            inradius = size * Math.cos(Math.PI / sides)
            break
          }
          default:
            shape = roundedRectContour(2 * size, 1.4 * size, 0.3 * size, lod)
            inradius = 0.7 * size
        }
        shape = translateContour(shape, x, y)
        if (rng.chance(0.3)) {
          const depth = rng.range(0.2, 0.7) * t
          pockets.push({ contour: shape, depth, floorRadius: rng.chance(0.5) ? rng.range(0, 0.4) * Math.min(depth, inradius) : 0 })
        } else {
          holes.push(shape)
        }
      }
      // Перемычки не меньше 0,1 клетки: скругление кромок не больше их четверти — без пропуска скруглений.
      const bevel = rng.chance(0.3) ? 0 : Math.min(rng.range(0.05, 0.4) * t, 0.02 * cell)
      const mesh = buildMesh((m) => plate(m, { contour: outer, holes, pockets, thickness: t, bevel, lod }))
      const r = expectSolid(mesh)
      expect(eulerCharacteristic(mesh)).toBe(2 - 2 * holes.length)
      const b = Math.min(bevel, 0.45 * t)
      const rows = edgeRows(t, b, lod)
      const expected = slabVolume([
        { contour: outer, sign: 1, rows },
        ...holes.map((h) => ({ contour: h, sign: -1 as const, rows })),
        ...pockets.map((p) => {
          const pb = Math.min(b, 0.45 * p.depth)
          const f = Math.max(0, Math.min(p.floorRadius, p.depth - pb - 1e-6))
          return { contour: p.contour, sign: -1 as const, rows: pocketRows(t, p.depth, f > 1e-7 ? f : 0, pb, lod) }
        }),
      ])
      expect(relError(r.volume, expected)).toBeLessThan(1e-5)
    }
  })

  it('случайные гнутые листы: замкнутость и объём развёртки', () => {
    const rng = new Rng('kit-sheet-sweep')
    for (let iter = 0; iter < 30; iter++) {
      const lod = rng.int(4) as Lod
      const t = rng.range(0.0008, 0.004)
      const n = 1 + rng.int(3)
      const flats = Array.from({ length: n + 1 }, () => rng.range(0.02, 0.08))
      const bends = Array.from({ length: n }, () => ({ angle: (rng.chance(0.5) ? 1 : -1) * rng.range(0.2, 2.6), radius: rng.range(0.5, 3) * t }))
      const width = rng.range(0.02, 0.08)
      const mesh = buildMesh((m) => bentSheet(m, { width, flats, bends, thickness: t, bevel: 0, lod }))
      const r = expectSolid(mesh)
      let area = t * flats.reduce((s, f) => s + f, 0)
      for (const b of bends) {
        const k = arcSegments(b.radius + t, Math.abs(b.angle), lod, 1)
        area += 0.5 * k * Math.sin(Math.abs(b.angle) / k) * t * (2 * b.radius + t)
      }
      expect(relError(r.volume, area * width)).toBeLessThan(1e-5)
      // Со скруглениями кромок и углов — тоже замкнутое тело.
      expectSolid(buildMesh((m) => bentSheet(m, { width, flats, bends, thickness: t, cornerRadius: rng.range(0, 0.4) * Math.min(width, flats[0]!, flats[n]!) , lod })))
    }
  })
})
