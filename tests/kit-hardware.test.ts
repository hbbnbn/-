import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Rng } from '../src/core/random'
import {
  BUTT_HINGE_LENGTHS,
  DRAW_LATCH,
  FLUTED_KNOB_SIZES,
  HARDWARE,
  HW,
  PIANO_HINGE_LENGTHS,
  SKIRT_KNOB_SIZES,
  U_HANDLE_SPANS,
  alongEdge,
  boltGrid,
  boltLine,
  boltRing,
  edgeMatrices,
  frameAt,
  gridMatrices,
  hardwareSpec,
  lineMatrices,
  placeDrawLatch,
  placeFuseHolder,
  placeLamp,
  placePClamp,
  placePushButton,
  placeRectConnector,
  placeRoundConnector,
  placeStack,
  placeToggleSwitch,
  placeUHandle,
  registerHardware,
  ringMatrices,
  uHandleOptions,
} from '../src/craft/hardware'
import type { GrabSegment, PartOutput } from '../src/craft/part'
import { getPrototype, hasPrototype } from '../src/craft/prototypes'
import {
  BUNDLE_SIZES,
  type BundleSize,
  CLAMP_SIZES,
  type ClampSize,
  METRIC,
  METRIC_SIZES,
  RECT_CONNECTOR_SIZES,
  RIVETS,
  RIVET_SIZES,
  ROUND_CONNECTOR_SIZES,
  type RectConnectorSize,
  type RoundConnectorSize,
  TUBE_FITTING_SIZES,
  type TubeFittingSize,
  cableTieDims,
  captiveScrew,
  cheeseHeadSlot,
  controlKnob,
  countersunkSlot,
  domeRivet,
  drawLatch,
  flushRivet,
  hexBoltHead,
  hexNut,
  hinge,
  lacingDims,
  panHeadSlot,
  pClampDims,
  quarterTurnFastener,
  rectConnectorDims,
  rectPlugLayout,
  roundConnectorDims,
  roundSegments,
  socketCapHead,
  springWasher,
  toggleSwitch,
  tubeFittingDims,
  uHandle,
  uHandleGrip,
  washer,
  wingNut,
} from '../src/kit/hardware'
import { type MeshBuilder, type MeshData, analyzeMesh, buildMesh, meshBounds } from '../src/kit/mesh'
import { type Lod, arcSegments } from '../src/kit/tess'
import { isMaterialId } from '../src/materials/ids'

const LODS: readonly Lod[] = [0, 1, 2, 3]
const TAU = Math.PI * 2
const mm = (v: number) => v * 1e-3

/**
 * Замкнутая, согласованно ориентированная сетка: после склейки совпадающих вершин каждое
 * направленное ребро встречается ровно один раз и ровно один раз — в обратную сторону.
 */
function orientedEdgeDefects(mesh: MeshData): number {
  const p = mesh.positions
  const idx = mesh.indices
  const weld = new Map<string, number>()
  const ids = new Uint32Array(p.length / 3)
  for (let i = 0; i < ids.length; i++) {
    const key = `${Math.round(p[i * 3]! * 1e6)},${Math.round(p[i * 3 + 1]! * 1e6)},${Math.round(p[i * 3 + 2]! * 1e6)}`
    let id = weld.get(key)
    if (id === undefined) {
      id = weld.size
      weld.set(key, id)
    }
    ids[i] = id
  }
  const directed = new Map<number, number>()
  const n = weld.size
  for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = ids[idx[t + e]!]!
      const b = ids[idx[t + ((e + 1) % 3)]!]!
      if (a === b) continue
      const key = a * n + b
      directed.set(key, (directed.get(key) ?? 0) + 1)
    }
  }
  let defects = 0
  for (const [key, count] of directed) {
    const a = Math.floor(key / n)
    const b = key - a * n
    if (count !== 1 || directed.get(b * n + a) !== 1) defects++
  }
  return defects
}

function expectSolid(mesh: MeshData, what = '') {
  const r = analyzeMesh(mesh)
  expect(r.triangleCount, what).toBeGreaterThan(0)
  expect(r.degenerateTriangles, `${what}: вырожденные`).toBe(0)
  expect(r.flippedTriangles, `${what}: вывернутые`).toBe(0)
  expect(r.openEdges, `${what}: открытые рёбра`).toBe(0)
  expect(r.nonManifoldEdges, `${what}: неманифолдные рёбра`).toBe(0)
  expect(r.maxNormalLengthError, what).toBeLessThan(1e-5)
  expect(r.volume, `${what}: объём`).toBeGreaterThan(0)
  expect(orientedEdgeDefects(mesh), `${what}: ориентация`).toBe(0)
  let bad = 0
  for (const v of mesh.positions) if (!Number.isFinite(v)) bad++
  for (const v of mesh.normals) if (!Number.isFinite(v)) bad++
  for (const v of mesh.uvs) if (!Number.isFinite(v)) bad++
  expect(bad, `${what}: NaN`).toBe(0)
  return r
}

/**
 * Отношение площади треугольников в развёртке к их площади на поверхности. У развёртки в метрах
 * (окружная координата — дуга, продольная — длина образующей или пути) оно близко к единице;
 * у развёртки «в долях» мелкой детали — тысячи.
 */
function uvAreaRatio(mesh: MeshData): number {
  const p = mesh.positions
  const t = mesh.uvs
  const idx = mesh.indices
  let surface = 0
  let unwrapped = 0
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i]!
    const b = idx[i + 1]!
    const c = idx[i + 2]!
    const ax = p[b * 3]! - p[a * 3]!
    const ay = p[b * 3 + 1]! - p[a * 3 + 1]!
    const az = p[b * 3 + 2]! - p[a * 3 + 2]!
    const bx = p[c * 3]! - p[a * 3]!
    const by = p[c * 3 + 1]! - p[a * 3 + 1]!
    const bz = p[c * 3 + 2]! - p[a * 3 + 2]!
    surface += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2
    const du1 = t[b * 2]! - t[a * 2]!
    const dv1 = t[b * 2 + 1]! - t[a * 2 + 1]!
    const du2 = t[c * 2]! - t[a * 2]!
    const dv2 = t[c * 2 + 1]! - t[a * 2 + 1]!
    unwrapped += Math.abs(du1 * dv2 - du2 * dv1) / 2
  }
  return unwrapped / surface
}

function extent(mesh: MeshData): [number, number, number] {
  const b = meshBounds(mesh)
  return [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z]
}

/** Площадь правильного n-угольника, вписанного в окружность радиуса r. */
function polygonArea(n: number, r: number): number {
  return (n / 2) * Math.sin(TAU / n) * r * r
}

const FASTENER_FAMILIES = new Set(['bolt', 'nut', 'screw', 'washer', 'fastener', 'rivet'])

describe('крепёж: замкнутость на всех уровнях', () => {
  for (const size of METRIC_SIZES) {
    const t = METRIC[size]
    for (const lod of LODS) {
      it(`${size}, lod ${lod}`, () => {
        const m = (name: string, fn: Parameters<typeof buildMesh>[0]) => expectSolid(buildMesh(fn), `${name} ${size} lod ${lod}`)
        m('болт', (b) => hexBoltHead(b, { acrossFlats: t.hex.s, height: t.hex.k, washerFaceDiameter: t.hex.dw, washerFaceHeight: t.hex.c, lod }))
        m('гайка', (b) => hexNut(b, { acrossFlats: t.hex.s, height: t.hex.m, stud: { diameter: t.d, protrusion: 0.5 * t.d + t.pitch, pitch: t.pitch }, lod }))
        m('цилиндрическая с шестигранником', (b) => socketCapHead(b, { headDiameter: t.cap.dk, height: t.cap.k, keySize: t.cap.s, recessDepth: t.cap.t, lod }))
        m('пан', (b) => panHeadSlot(b, { headDiameter: t.pan.dk, height: t.pan.k, slotWidth: t.pan.n, slotDepth: t.pan.t, lod }))
        m('цилиндрическая шлиц', (b) => cheeseHeadSlot(b, { headDiameter: t.cheese.dk, height: t.cheese.k, slotWidth: t.cheese.n, slotDepth: t.cheese.t, lod }))
        m('потайная', (b) => countersunkSlot(b, { headDiameter: t.csk.dk, height: t.csk.h, slotWidth: t.csk.n, slotDepth: t.csk.t, lod }))
        m('шайба', (b) => washer(b, { innerDiameter: t.washer.d1, outerDiameter: t.washer.d2, thickness: t.washer.h, lod }))
        m('гровер', (b) => springWasher(b, { innerDiameter: t.spring.d1, width: t.spring.b, thickness: t.spring.s, lod }))
        m('барашек', (b) => wingNut(b, { span: t.wing.e, height: t.wing.h, bossDiameter: t.wing.d1, bossHeight: t.wing.m, wingThickness: t.wing.g, lod }))
        m('невыпадающий', (b) =>
          captiveScrew(b, { headDiameter: t.captive.dk, headHeight: t.captive.k, sleeveDiameter: t.captive.ds, sleeveHeight: t.captive.hs, slotWidth: t.captive.n, lod }),
        )
        m('замок', (b) =>
          quarterTurnFastener(b, {
            headDiameter: t.quarter.dk,
            headHeight: t.quarter.k,
            slotWidth: t.quarter.n,
            slotDepth: t.quarter.t,
            grommetDiameter: t.quarter.dg,
            grommetHeight: t.quarter.hg,
            lod,
          }),
        )
      })
    }
  }
  for (const d of RIVET_SIZES) {
    for (const lod of LODS) {
      it(`заклёпки ${d} мм, lod ${lod}`, () => {
        const r = RIVETS[d]
        expectSolid(buildMesh((b) => domeRivet(b, { headDiameter: r.dome.D, height: r.dome.H, lod })), 'полукруглая')
        expectSolid(buildMesh((b) => flushRivet(b, { headDiameter: r.flush.D, height: r.flush.h, lod })), 'потайная')
      })
    }
  }
})

describe('каталог фурнитуры: каждый прототип', () => {
  for (const spec of HARDWARE) {
    it(`${spec.key}: замкнут на всех уровнях, габарит по таблице, бюджет треугольников`, () => {
      const counts: number[] = []
      for (const lod of LODS) {
        const mesh = spec.build(lod)
        const r = expectSolid(mesh, `${spec.key} lod ${lod}`)
        counts.push(r.triangleCount)
        if (lod === 0) {
          const b = meshBounds(mesh)
          const got = [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]
          const tol = 0.02 * spec.size
          got.forEach((v, i) => expect(Math.abs(v - spec.bounds[i]!), `${spec.key}: габарит [${i}] ${v} против ${spec.bounds[i]}`).toBeLessThanOrEqual(tol))
          const uv = uvAreaRatio(mesh)
          expect(uv, `${spec.key}: развёртка в метрах`).toBeGreaterThan(0.7)
          expect(uv, `${spec.key}: развёртка в метрах`).toBeLessThan(1.4)
        }
        if (lod === 1) {
          const again = spec.build(1)
          expect(again.positions, `${spec.key}: повторная сборка`).toEqual(mesh.positions)
          expect(again.indices).toEqual(mesh.indices)
        }
      }
      for (let l = 1; l < LODS.length; l++) {
        expect(counts[l]!, `${spec.key}: lod ${l} не тяжелее lod ${l - 1}`).toBeLessThanOrEqual(counts[l - 1]!)
      }
      const [c0, c1, c2, c3] = counts as [number, number, number, number]
      expect(c0, `${spec.key}: lod 0`).toBeLessThanOrEqual(spec.size > 0.1 ? 5000 : 2500)
      expect(c1, `${spec.key}: lod 1`).toBeLessThanOrEqual(600)
      expect(c2, `${spec.key}: lod 2`).toBeLessThanOrEqual(300)
      expect(c3, `${spec.key}: lod 3`).toBeLessThanOrEqual(300)
      if (FASTENER_FAMILIES.has(spec.family)) {
        expect(c1, `${spec.key}: крепёж, lod 1`).toBeLessThanOrEqual(250)
        expect(c2, `${spec.key}: крепёж, lod 2`).toBeLessThanOrEqual(100)
      }
    })
  }

  it('головка болта на уровне 1 — 50–100 треугольников', () => {
    for (const M of METRIC_SIZES) {
      const n = hardwareSpec(HW.bolt(M)).build(1).indices.length / 3
      expect(n, M).toBeGreaterThanOrEqual(50)
      expect(n, M).toBeLessThanOrEqual(100)
    }
  })

  it('на уровне 2 нормали разделены по рёбрам: у шестигранной головки — только торцевые и боковые', () => {
    const mesh = hardwareSpec(HW.bolt('M8')).build(2)
    const n = mesh.normals
    for (let i = 0; i < n.length; i += 3) {
      const ny = Math.abs(n[i + 1]!)
      expect(ny > 0.9999 || ny < 1e-6, `нормаль ${i / 3}: ${n[i]}, ${n[i + 1]}, ${n[i + 2]}`).toBe(true)
    }
  })
})

describe('каталог фурнитуры: таблица и регистрация', () => {
  it('ключи уникальны и устроены как hw.<семейство>.<вид>[.<размер>]', () => {
    const keys = HARDWARE.map((s) => s.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const s of HARDWARE) {
      expect(s.key).toMatch(/^hw\.[a-z]+\.[a-zA-Z]+(\.[a-zA-Z0-9]+)*$/)
      expect(s.key.split('.')[1], s.key).toBe(s.family)
    }
  })

  it('объект HW даёт ключи всех типоразмеров, и все они есть в таблице', () => {
    const keys: string[] = [
      HW.contact,
      HW.jackpost,
      HW.jackscrew,
      HW.drawLatch,
      HW.latchKeeper,
      HW.toggleSwitch,
      HW.toggleGuard,
      HW.buttonBezel,
      HW.buttonCap,
      HW.lampBezel,
      HW.lampLens,
      HW.fuseCap,
      HW.panelNut,
    ]
    for (const M of METRIC_SIZES) {
      keys.push(HW.bolt(M), HW.nut(M), HW.capScrew(M), HW.panScrew(M), HW.cheeseScrew(M), HW.cskScrew(M), HW.washer(M))
      keys.push(HW.springWasher(M), HW.wingNut(M), HW.captiveScrew(M), HW.quarterTurn(M))
    }
    for (const d of RIVET_SIZES) keys.push(HW.domeRivet(d), HW.flushRivet(d))
    for (const s of ROUND_CONNECTOR_SIZES) keys.push(HW.roundReceptacle(s), HW.roundInsert(s), HW.roundPlug(s), HW.roundPlugAngled(s), HW.roundCap(s))
    for (const n of RECT_CONNECTOR_SIZES) keys.push(HW.rectReceptacle(n), HW.rectInsert(n), HW.rectPlug(n))
    for (const d of TUBE_FITTING_SIZES) keys.push(HW.union(d), HW.elbow(d), HW.tee(d), HW.bulkhead(d), HW.bulkheadCap(d))
    for (const d of CLAMP_SIZES) keys.push(HW.pClamp(d), HW.pClampCushion(d), HW.saddleClamp(d))
    for (const d of BUNDLE_SIZES) keys.push(HW.tie(d), HW.lacing(d))
    for (const l of PIANO_HINGE_LENGTHS) keys.push(HW.pianoHinge(l))
    for (const l of BUTT_HINGE_LENGTHS) keys.push(HW.buttHinge(l))
    for (const s of U_HANDLE_SPANS) keys.push(HW.uHandle(s))
    for (const d of FLUTED_KNOB_SIZES) keys.push(HW.flutedKnob(d))
    for (const d of SKIRT_KNOB_SIZES) keys.push(HW.skirtKnob(d))
    for (const k of keys) expect(hardwareSpec(k).key).toBe(k)
    expect(new Set(keys).size).toBe(HARDWARE.length)
  })

  it('габарит, характерный размер, размеры и материал согласованы', () => {
    for (const s of HARDWARE) {
      const b = s.bounds
      for (let i = 0; i < 3; i++) expect(b[i + 3]!, `${s.key} [${i}]`).toBeGreaterThan(b[i]!)
      expect(s.size).toBeCloseTo(Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]), 12)
      expect(s.size, s.key).toBeLessThan(0.5)
      expect(Object.keys(s.dims).length, s.key).toBeGreaterThan(0)
      for (const [k, v] of Object.entries(s.dims)) expect(Number.isFinite(v) && v >= 0, `${s.key}.${k} = ${v}`).toBe(true)
      expect(isMaterialId(s.material), `${s.key}: ${s.material}`).toBe(true)
      expect(Object.isFrozen(s) && Object.isFrozen(s.dims), s.key).toBe(true)
    }
  })

  it('прототипы зарегистрированы при загрузке модуля; повторная регистрация безопасна', () => {
    registerHardware()
    registerHardware()
    for (const s of HARDWARE) {
      expect(hasPrototype(s.key), s.key).toBe(true)
      const p = getPrototype(s.key)
      expect(p.material, s.key).toBe(s.material)
      expect(p.size, s.key).toBe(s.size)
      expect(p.build, s.key).toBe(s.build)
    }
  })

  it('один материал на прототип — по правилам каталога', () => {
    const mat = (key: string) => hardwareSpec(key).material
    expect(mat(HW.bolt('M6'))).toBe('metal.anodized.gold')
    expect(mat(HW.capScrew('M6'))).toBe('metal.steel')
    expect(mat(HW.domeRivet(4))).toBe('metal.aluminium.matte')
    expect(mat(HW.roundReceptacle(22))).toBe('metal.aluminium.matte')
    expect(mat(HW.rectPlug(15))).toBe('metal.aluminium.matte')
    expect(mat(HW.roundInsert(22))).toBe('polymer.black')
    expect(mat(HW.rectInsert(15))).toBe('polymer.black')
    expect(mat(HW.skirtKnob(30))).toBe('polymer.black')
    expect(mat(HW.lampLens)).toBe('glass.lens')
    expect(mat(HW.pClampCushion(12))).toBe('polymer.rubber')
  })

  it('таблица метрического крепежа: размеры по ГОСТ и рост с типоразмером', () => {
    expect(METRIC.M6.hex.s).toBeCloseTo(mm(10), 12)
    expect(METRIC.M8.hex.s).toBeCloseTo(mm(13), 12)
    expect(METRIC.M10.hex.s).toBeCloseTo(mm(17), 12)
    expect(METRIC.M12.hex.s).toBeCloseTo(mm(19), 12)
    expect(METRIC.M6.hex.k).toBeCloseTo(mm(4), 12)
    expect(METRIC.M6.hex.m).toBeCloseTo(mm(5), 12)
    expect(METRIC.M5.cap.dk).toBeCloseTo(mm(8.5), 12)
    expect(METRIC.M6.washer.d2).toBeCloseTo(mm(12), 12)
    expect(METRIC.M6.washer.h).toBeCloseTo(mm(1.6), 12)
    for (let i = 1; i < METRIC_SIZES.length; i++) {
      const a = METRIC[METRIC_SIZES[i - 1]!]
      const c = METRIC[METRIC_SIZES[i]!]
      expect(c.d).toBeGreaterThan(a.d)
      expect(c.hex.s).toBeGreaterThan(a.hex.s)
      expect(c.cap.dk).toBeGreaterThan(a.cap.dk)
      expect(c.washer.d2).toBeGreaterThan(a.washer.d2)
      expect(c.hex.s).toBeGreaterThan(c.d * 1.4)
      expect(c.washer.d1).toBeGreaterThan(c.d)
    }
  })
})

describe('объёмы', () => {
  it('головка болта на уровне 2 — шестигранная призма', () => {
    for (const M of METRIC_SIZES) {
      const t = METRIC[M]
      const v = analyzeMesh(hardwareSpec(HW.bolt(M)).build(2)).volume
      expect(v / ((Math.sqrt(3) / 2) * t.hex.s ** 2 * t.hex.k), M).toBeCloseTo(1, 5)
    }
  })

  it('гайка со шпилькой на уровне 2 — призма и цилиндр', () => {
    for (const M of METRIC_SIZES) {
      const t = METRIC[M]
      const prot = 0.5 * t.d + t.pitch
      const r = 0.49 * t.d
      const n = roundSegments(r, 2)
      const expected = (Math.sqrt(3) / 2) * t.hex.s ** 2 * t.hex.m + polygonArea(n, r) * (t.hex.m / 2 + prot)
      const v = analyzeMesh(hardwareSpec(HW.nut(M)).build(2)).volume
      expect(v / expected, M).toBeCloseTo(1, 5)
    }
  })

  it('шайба: многоугольное кольцо на уровне 2, кольцо со скруглениями на уровне 0', () => {
    for (const M of METRIC_SIZES) {
      const w = METRIC[M].washer
      const r1 = w.d1 / 2
      const r2 = w.d2 / 2
      const n = roundSegments(r2, 2)
      const v2 = analyzeMesh(hardwareSpec(HW.washer(M)).build(2)).volume
      expect(v2 / ((polygonArea(n, r2) - polygonArea(n, r1)) * w.h), M).toBeCloseTo(1, 5)
      // На уровне 0 — то же кольцо (сечение по окружности — вписанный многоугольник) без скруглений кромок.
      const n0 = roundSegments(r2, 0)
      const v0 = analyzeMesh(hardwareSpec(HW.washer(M)).build(0)).volume
      expect(Math.abs(v0 / ((polygonArea(n0, r2) - polygonArea(n0, r1)) * w.h) - 1), M).toBeLessThan(0.03)
    }
  })

  it('заклёпки: купол из усечённых пирамид и диск', () => {
    for (const d of RIVET_SIZES) {
      const { D, H } = RIVETS[d].dome
      const R = D / 2
      const Rs = (H * H + R * R) / (2 * H)
      const theta = Math.atan2(R, Rs - H)
      const smooth = (Math.PI * H * H * (3 * Rs - H)) / 3
      for (const lod of [0, 1] as const) {
        // Дуга купола делится поровну по углу (не грубее 4 отрезков на уровне 0 и 2 на уровне 1);
        // каждое горизонтальное сечение — вписанный n-угольник.
        const q = Math.max(lod === 0 ? 4 : 2, arcSegments(Rs, theta, lod, 1))
        let frusta = 0
        for (let i = 0; i < q; i++) {
          const p0 = theta * (1 - i / q)
          const p1 = theta * (1 - (i + 1) / q)
          const r0 = Rs * Math.sin(p0)
          const r1 = Rs * Math.sin(p1)
          frusta += (Rs * (Math.cos(p1) - Math.cos(p0)) * (r0 * r0 + r0 * r1 + r1 * r1)) / 3
        }
        const v = analyzeMesh(hardwareSpec(HW.domeRivet(d)).build(lod)).volume
        expect(v / (frusta * polygonArea(roundSegments(R, lod), 1)), `${d} мм, lod ${lod}`).toBeCloseTo(1, 4)
        if (lod === 0) expect((Math.PI * frusta) / smooth, `${d} мм: образующая близка к дуге`).toBeGreaterThan(0.96)
      }
      const f = RIVETS[d].flush
      const n = roundSegments(f.D / 2, 2)
      const v2 = analyzeMesh(hardwareSpec(HW.flushRivet(d)).build(2)).volume
      expect(v2 / (polygonArea(n, f.D / 2) * f.h), `${d}`).toBeCloseTo(1, 5)
    }
  })

  it('цилиндрические головки на уровне 2 — многоугольные призмы', () => {
    for (const M of METRIC_SIZES) {
      const t = METRIC[M]
      const n = roundSegments(t.cap.dk / 2, 2)
      const v = analyzeMesh(hardwareSpec(HW.capScrew(M)).build(2)).volume
      expect(v / (polygonArea(n, t.cap.dk / 2) * t.cap.k), M).toBeCloseTo(1, 5)
    }
  })
})

describe('случайные размеры (детерминированный перебор)', () => {
  interface Case {
    name: string
    lod: Lod
    build: (b: MeshBuilder) => void
    /** Ожидаемый размах по X, Y, Z, м. */
    size: [number, number, number]
  }
  const rng = new Rng('kit-hardware-sweep')
  const cases: Case[] = []
  for (let i = 0; i < 72; i++) {
    const lod = rng.int(4) as Lod
    const kind = i % 12
    const tag = `#${i}`
    if (kind === 0) {
      const s = mm(rng.range(3, 40))
      const k = s * rng.range(0.3, 0.75)
      const wf = rng.chance(0.3) ? 0 : s * rng.range(0.8, 0.98)
      const o = { acrossFlats: s, height: k, washerFaceDiameter: wf, washerFaceHeight: k * rng.range(0.02, 0.4), chamferRatio: rng.range(0.85, 0.97), lod }
      cases.push({ name: `болт ${tag}`, lod, build: (b) => hexBoltHead(b, o), size: [s, k, (2 * s) / Math.sqrt(3)] })
    } else if (kind === 1) {
      const s = mm(rng.range(4, 40))
      const m = s * rng.range(0.5, 0.95)
      const d = s * rng.range(0.35, 0.85)
      const stud = rng.chance(0.25) ? null : { diameter: d, protrusion: d * rng.range(0.15, 0.8), pitch: d * rng.range(0.1, 0.2) }
      const h = m + (stud && lod < 3 ? stud.protrusion : 0)
      cases.push({ name: `гайка ${tag}`, lod, build: (b) => hexNut(b, { acrossFlats: s, height: m, stud, lod }), size: [s, h, (2 * s) / Math.sqrt(3)] })
    } else if (kind === 2) {
      const dk = mm(rng.range(3, 30))
      const k = dk * rng.range(0.5, 1)
      const o = { headDiameter: dk, height: k, keySize: dk * rng.range(0.3, 0.6), recessDepth: k * rng.range(0.2, 0.8), lod }
      cases.push({ name: `винт с шестигранником ${tag}`, lod, build: (b) => socketCapHead(b, o), size: [dk, k, dk] })
    } else if (kind === 3 || kind === 4 || kind === 5) {
      const dk = mm(rng.range(kind === 5 ? 5 : 3, 30))
      const k = dk * (kind === 3 ? rng.range(0.25, 0.45) : kind === 4 ? rng.range(0.3, 0.6) : rng.range(0.03, 0.1))
      const o = { headDiameter: dk, height: k, slotWidth: dk * rng.range(0.08, 0.18), slotDepth: k * rng.range(0.3, 0.6), lod }
      const fn = kind === 3 ? panHeadSlot : kind === 4 ? cheeseHeadSlot : countersunkSlot
      cases.push({ name: `винт со шлицем ${kind} ${tag}`, lod, build: (b) => fn(b, o), size: [dk, k, dk] })
    } else if (kind === 6) {
      const d1 = mm(rng.range(2, 30))
      const d2 = d1 * rng.range(1.3, 2.6)
      const h = mm(rng.range(0.3, 3))
      cases.push({ name: `шайба ${tag}`, lod, build: (b) => washer(b, { innerDiameter: d1, outerDiameter: d2, thickness: h, lod }), size: [d2, h, d2] })
    } else if (kind === 7) {
      const D = mm(rng.range(2, 14))
      const H = (D / 2) * rng.range(0.2, 1)
      cases.push({ name: `заклёпка ${tag}`, lod, build: (b) => domeRivet(b, { headDiameter: D, height: H, lod }), size: [D, H, D] })
    } else if (kind === 8) {
      const D = mm(rng.range(2, 14))
      const h = mm(rng.range(0.05, 0.4))
      cases.push({ name: `потайная заклёпка ${tag}`, lod, build: (b) => flushRivet(b, { headDiameter: D, height: h, lod }), size: [D, h, D] })
    } else if (kind === 9) {
      const D = mm(rng.range(8, 40))
      const H = D * rng.range(0.4, 1.2)
      const skirt = rng.chance(0.4) ? D * rng.range(1.2, 2) : 0
      const w = Math.max(D, skirt)
      cases.push({
        name: `ручка ${tag}`,
        lod,
        build: (b) => controlKnob(b, { diameter: D, height: H, skirtDiameter: skirt, lod }),
        size: [w, H + (lod <= 1 ? mm(0.4) : 0), w],
      })
    } else if (kind === 10) {
      const span = mm(rng.range(40, 300))
      const d = mm(rng.range(4, 12))
      const h = d * rng.range(3.2, 6)
      cases.push({ name: `скоба ${tag}`, lod, build: (b) => uHandle(b, { span, height: h, diameter: d, lod }), size: [span + 2 * d, h, 2 * d] })
    } else {
      const L = mm(rng.range(20, 200))
      const kd = mm(rng.range(3, 8))
      const t = (kd / 2) * rng.range(0.2, 0.8)
      const leaf = kd * rng.range(2, 6)
      const pinHeads = rng.chance(0.5)
      const knuckles = rng.chance(0.5) ? undefined : 1 + 2 * rng.int(4)
      const ends = pinHeads && lod <= 1 ? 2 * (0.3 * kd - mm(0.2)) : 0
      const o = { length: L, leafWidth: leaf, thickness: t, knuckleDiameter: kd, pinHeads, lod, ...(knuckles ? { knuckles } : {}) }
      cases.push({ name: `петля ${tag}`, lod, build: (b) => hinge(b, o), size: [L + ends, kd, 2 * leaf] })
    }
  }

  for (const c of cases) {
    it(`${c.name}, lod ${c.lod}`, () => {
      const mesh = buildMesh(c.build)
      expectSolid(mesh, c.name)
      const got = extent(mesh)
      const tol = 0.03 * Math.max(...c.size)
      got.forEach((v, i) => expect(Math.abs(v - c.size[i]!), `${c.name}: размах [${i}] ${v} против ${c.size[i]}`).toBeLessThanOrEqual(tol))
    })
  }
})

describe('ошибки входа', () => {
  const run = (fn: (b: MeshBuilder) => void) => () => buildMesh(fn)

  it('крепёж', () => {
    expect(run((b) => hexBoltHead(b, { acrossFlats: -0.01, height: 0.005 }))).toThrow(/Размер под ключ: нужно положительное число/)
    expect(run((b) => hexBoltHead(b, { acrossFlats: 0.01, height: 0.005, washerFaceDiameter: 0.011 }))).toThrow(/бурт не может быть шире/)
    expect(run((b) => hexBoltHead(b, { acrossFlats: 0.01, height: 0.005, chamferRatio: 1.2 }))).toThrow(/между 0 и 1/)
    expect(run((b) => hexNut(b, { acrossFlats: 0.01, height: 0.005, stud: { diameter: 0.0095, protrusion: 0.002 } }))).toThrow(/Шпилька толще гайки/)
    expect(run((b) => socketCapHead(b, { headDiameter: 0.01, height: 0.006, keySize: 0.008, recessDepth: 0.003 }))).toThrow(/Углубление под ключ/)
    expect(run((b) => panHeadSlot(b, { headDiameter: 0.01, height: 0.003, slotWidth: 0.006, slotDepth: 0.001 }))).toThrow(/Ширина шлица/)
    expect(run((b) => cheeseHeadSlot(b, { headDiameter: 0.01, height: 0.003, slotWidth: 0.002, slotDepth: 0.004 }))).toThrow(/Глубина шлица/)
    expect(run((b) => washer(b, { innerDiameter: 0.01, outerDiameter: 0.0102, thickness: 0.001 }))).toThrow(/Наружный диаметр шайбы/)
    expect(run((b) => wingNut(b, { span: 0.01, height: 0.008, bossDiameter: 0.01, bossHeight: 0.004, wingThickness: 0.002 }))).toThrow(/Крылья барашка/)
    expect(run((b) => domeRivet(b, { headDiameter: 0.004, height: 0.003 }))).toThrow(/выше полусферы/)
  })

  it('таблицы типоразмеров', () => {
    expect(() => roundConnectorDims(20 as RoundConnectorSize)).toThrow(/Нет круглого разъёма типоразмера 20/)
    expect(() => rectConnectorDims(25 as RectConnectorSize)).toThrow(/Нет прямоугольного разъёма на 25 контактов/)
    expect(() => tubeFittingDims(7 as TubeFittingSize)).toThrow(/Нет штуцера под трубку 7/)
    expect(() => pClampDims(7 as ClampSize)).toThrow(/Нет хомута под трубу 7/)
    expect(() => cableTieDims(7 as BundleSize)).toThrow(/Нет стяжки под жгут 7/)
    expect(() => lacingDims(7 as BundleSize)).toThrow(/Нет бандажа под жгут 7/)
    expect(() => hardwareSpec('hw.bolt.hex.m7')).toThrow(/Нет фурнитуры hw\.bolt\.hex\.m7/)
  })

  it('петли, замки, ручки, органы управления', () => {
    expect(run((b) => hinge(b, { length: 0.1, leafWidth: 0.02, thickness: 0.003, knuckleDiameter: 0.004 }))).toThrow(/створка толще радиуса втулок/)
    expect(run((b) => drawLatch(b, { length: 0.03, width: 0.02, height: 0.01 }))).toThrow(/Замок: нужны длина больше двух ширин/)
    expect(run((b) => uHandle(b, { span: 0.1, height: 0.012, diameter: 0.01 }))).toThrow(/Ручка слишком низкая/)
    expect(run((b) => controlKnob(b, { diameter: 0.02, height: 0.015, skirtDiameter: 0.021 }))).toThrow(/Юбка ручки должна быть шире/)
    expect(run((b) => toggleSwitch(b, { leverAngle: Math.PI / 3 }))).toThrow(/не больше 40°/)
  })

  it('расстановка', () => {
    const I = new Matrix4()
    expect(() => ringMatrices({ center: I, count: 0, radius: 0.05 })).toThrow(/Число элементов кольца: нужно целое число не меньше 1, получено 0/)
    expect(() => ringMatrices({ center: I, count: 2.5, radius: 0.05 })).toThrow(/целое число/)
    expect(() => ringMatrices({ center: I, count: 4, radius: -0.05 })).toThrow(/Радиус кольца должен быть неотрицательным/)
    expect(() => ringMatrices({ center: I, count: 4, radius: 0.05, spin: 'random' })).toThrow(/нужен генератор rng/)
    expect(() => gridMatrices({ base: I, countX: 0, countZ: 2, pitchX: 0.01, pitchZ: 0.01 })).toThrow(/Число элементов сетки по X/)
    expect(() => lineMatrices(new Vector3(), new Vector3(1, 0, 0), 0)).toThrow(/Число элементов ряда/)
    expect(() => edgeMatrices([new Vector3()], { pitch: 0.01 })).toThrow(/не меньше двух точек/)
    expect(() => edgeMatrices([new Vector3(), new Vector3(0.1, 0, 0)], { pitch: 0 })).toThrow(/Шаг расстановки должен быть положительным/)
    expect(() => edgeMatrices([new Vector3(), new Vector3()], { pitch: 0.01 })).toThrow(/нулевую длину/)
    expect(() => edgeMatrices([new Vector3(), new Vector3(0.1, 0, 0)], { pitch: 0.01, margin: 0.06 })).toThrow(/Отступы от концов длиннее ломаной/)
    const sq = [new Vector3(0, 0, 0), new Vector3(0.1, 0, 0), new Vector3(0.1, 0, -0.1), new Vector3(0, 0, -0.1)]
    expect(() => edgeMatrices(sq, { pitch: 0.01, closed: true, inset: 0.06 })).toThrow(/больше, чем позволяет участок/)
    const spike = [new Vector3(0, 0, 0), new Vector3(0.1, 0, 0), new Vector3(0, 0, -0.01)]
    expect(() => edgeMatrices(spike, { pitch: 0.01, inset: 0.002 })).toThrow(/Слишком острый угол ломаной у вершины 2/)
    expect(() => edgeMatrices([new Vector3(), new Vector3(0, 0.1, 0)], { pitch: 0.01, inset: 0.002 })).toThrow(/параллелен нормали/)
    expect(() => frameAt(I, new Vector3(), new Vector3(), new Vector3(1, 0, 0))).toThrow(/Нормаль фурнитуры не задана/)
    expect(() => placeStack(recorder().out, I, [HW.nut('M6'), HW.washer('M6')])).toThrow(/На hw\.nut\.hex\.m6 нельзя ставить/)
  })
})

/** Запись вызовов PartOutput для проверки расстановки. */
function recorder() {
  const inst: { key: string; m: Matrix4 }[] = []
  const grabs: GrabSegment[] = []
  const out: PartOutput = {
    surface: () => {
      throw new Error('расстановка фурнитуры не строит поверхностей')
    },
    instance: (key, m) => inst.push({ key, m: m.clone() }),
    grab: (g) => grabs.push(g),
    collider: () => {},
  }
  const pos = (i: number) => new Vector3().setFromMatrixPosition(inst[i]!.m)
  const axes = (i: number) => {
    const x = new Vector3()
    const y = new Vector3()
    const z = new Vector3()
    inst[i]!.m.extractBasis(x, y, z)
    return { x, y, z }
  }
  return { out, inst, grabs, pos, axes, keys: () => inst.map((e) => e.key) }
}

function expectVec(v: Vector3, x: number, y: number, z: number, what = '', digits = 9) {
  expect(v.x, `${what} x`).toBeCloseTo(x, digits)
  expect(v.y, `${what} y`).toBeCloseTo(y, digits)
  expect(v.z, `${what} z`).toBeCloseTo(z, digits)
}

describe('расстановка', () => {
  it('кольцо: элементы на окружности в плоскости XZ центра, +X — от центра, +Y — как у центра', () => {
    const center = new Matrix4().makeRotationX(Math.PI / 2).setPosition(1, 2, 3)
    const r = recorder()
    const ms = boltRing(r.out, HW.bolt('M6'), { center, count: 6, radius: 0.05, phase: 0.3, lift: 0.002 })
    expect(ms).toHaveLength(6)
    expect(r.inst).toHaveLength(6)
    const inv = center.clone().invert()
    ms.forEach((m, k) => {
      const local = inv.clone().multiply(m)
      const p = new Vector3().setFromMatrixPosition(local)
      const a = 0.3 + (k * TAU) / 6
      expectVec(p, 0.05 * Math.cos(a), 0.002, -0.05 * Math.sin(a), `элемент ${k}`)
      const x = new Vector3()
      const y = new Vector3()
      const z = new Vector3()
      local.extractBasis(x, y, z)
      expect(x.dot(new Vector3(p.x, 0, p.z).normalize())).toBeCloseTo(1, 9)
      expectVec(y, 0, 1, 0, 'ось Y')
      // В мировой системе +Y элемента — это +Y центра, повёрнутый вокруг X: (0, 0, 1).
      const wy = new Vector3()
      m.extractBasis(new Vector3(), wy, new Vector3())
      expectVec(wy, 0, 0, 1, 'мировая ось Y')
    })
  })

  it('кольцо со случайным поворотом детерминировано и не меняет положений', () => {
    const o = { center: new Matrix4(), count: 8, radius: 0.04 }
    const a = ringMatrices({ ...o, spin: 'random', rng: new Rng(7) })
    const b = ringMatrices({ ...o, spin: 'random', rng: new Rng(7) })
    const c = ringMatrices(o)
    a.forEach((m, i) => {
      expect(m.elements).toEqual(b[i]!.elements)
      expectVec(new Vector3().setFromMatrixPosition(m), ...new Vector3().setFromMatrixPosition(c[i]!).toArray(), `элемент ${i}`)
    })
  })

  it('сетка: число, центр и периметр', () => {
    const base = new Matrix4().makeTranslation(0, 0.5, 0)
    const r = recorder()
    boltGrid(r.out, HW.flushRivet(4), { base, countX: 4, countZ: 3, pitchX: 0.02, pitchZ: 0.03 })
    expect(r.inst).toHaveLength(12)
    const xs = new Set<number>()
    const zs = new Set<number>()
    const sum = new Vector3()
    r.inst.forEach((_, i) => {
      const p = r.pos(i)
      sum.add(p)
      expect(p.y).toBeCloseTo(0.5, 12)
      xs.add(Math.round(p.x * 1e6))
      zs.add(Math.round(p.z * 1e6))
    })
    expect([...xs].sort((a, b) => a - b)).toEqual([-30000, -10000, 10000, 30000])
    expect([...zs].sort((a, b) => a - b)).toEqual([-30000, 0, 30000])
    expectVec(sum.divideScalar(12), 0, 0.5, 0, 'центр')
    expect(gridMatrices({ base, countX: 5, countZ: 4, pitchX: 0.02, pitchZ: 0.02, perimeter: true })).toHaveLength(14)
    expect(gridMatrices({ base, countX: 1, countZ: 1, pitchX: 0.02, pitchZ: 0.02, perimeter: true })).toHaveLength(1)
  })

  it('ряд: концы включены, +X вдоль ряда, +Y по нормали', () => {
    const r = recorder()
    boltLine(r.out, HW.capScrew('M4'), new Vector3(0, 0, 0), new Vector3(0.3, 0, 0), 4, { normal: new Vector3(0, 0, 1) })
    expect(r.inst).toHaveLength(4)
    r.inst.forEach((_, i) => {
      expectVec(r.pos(i), 0.1 * i, 0, 0, `элемент ${i}`)
      const { x, y, z } = r.axes(i)
      expectVec(x, 1, 0, 0, 'X')
      expectVec(y, 0, 0, 1, 'Y')
      expectVec(z, 0, -1, 0, 'Z')
    })
    const one = lineMatrices(new Vector3(0, 0, 0), new Vector3(0.3, 0.1, 0), 1)
    expectVec(new Vector3().setFromMatrixPosition(one[0]!), 0.15, 0.05, 0, 'один элемент')
  })

  it('вдоль ломаной: отступы от концов, шаг и направление', () => {
    const pts = [new Vector3(0, 0, 0), new Vector3(0.1, 0, 0), new Vector3(0.1, 0, -0.1)]
    const r = recorder()
    alongEdge(r.out, HW.domeRivet(3), pts, { pitch: 0.03, margin: 0.01 })
    expect(r.inst).toHaveLength(7)
    expectVec(r.pos(0), 0.01, 0, 0, 'первый')
    expectVec(r.axes(0).x, 1, 0, 0, 'первый X')
    expectVec(r.pos(6), 0.1, 0, -0.09, 'последний')
    expectVec(r.axes(6).x, 0, 0, -1, 'последний X')
    for (let i = 0; i < 7; i++) expectVec(r.axes(i).y, 0, 1, 0, 'Y')
  })

  it('по замкнутому контуру с отступом внутрь: все элементы, и угловые, отстоят от кромок на inset', () => {
    const sq = [new Vector3(0, 0, 0), new Vector3(0.1, 0, 0), new Vector3(0.1, 0, -0.1), new Vector3(0, 0, -0.1)]
    const inset = 0.005
    const ms = edgeMatrices(sq, { pitch: 0.03, closed: true, inset })
    // Смещённый контур — квадрат 0,09: периметр 0,36 при шаге 0,03 — 12 элементов, первый в углу.
    expect(ms).toHaveLength(12)
    expectVec(new Vector3().setFromMatrixPosition(ms[0]!), inset, 0, -inset, 'первый — в углу')
    for (const m of ms) {
      const p = new Vector3().setFromMatrixPosition(m)
      expect(Math.min(p.x, 0.1 - p.x, -p.z, p.z + 0.1)).toBeCloseTo(inset, 12)
    }
    // Тот же контур, записанный с повтором первой точки, и обход по часовой стрелке с отрицательным
    // отступом дают те же места.
    const again = edgeMatrices([...sq, sq[0]!.clone()], { pitch: 0.03, closed: true, inset })
    expect(again.map((m) => m.elements)).toEqual(ms.map((m) => m.elements))
    const cw = edgeMatrices([sq[0]!, sq[3]!, sq[2]!, sq[1]!], { pitch: 0.03, closed: true, inset: -inset })
    for (const m of cw) {
      const p = new Vector3().setFromMatrixPosition(m)
      expect(Math.min(p.x, 0.1 - p.x, -p.z, p.z + 0.1)).toBeCloseTo(inset, 12)
    }
  })

  it('с элементами в вершинах: каждый участок делится поровну', () => {
    const sq = [new Vector3(0, 0, 0), new Vector3(0.1, 0, 0), new Vector3(0.1, 0, -0.1), new Vector3(0, 0, -0.1)]
    const at = (ms: Matrix4[]) => ms.map((m) => new Vector3().setFromMatrixPosition(m))
    // Сторона 0,1 при шаге не больше 0,03 — 4 промежутка по 0,025: 16 элементов, все углы заняты.
    const pos = at(edgeMatrices(sq, { pitch: 0.03, closed: true, corners: true }))
    expect(pos).toHaveLength(16)
    for (const c of sq) expect(pos.some((p) => p.distanceTo(c) < 1e-12)).toBe(true)
    pos.forEach((p, i) => expect(p.distanceTo(pos[(i + 1) % pos.length]!)).toBeCloseTo(0.025, 12))
    // С отступом: квадрат 0,09 — по 3 промежутка; углы — на биссектрисах.
    const inner = at(edgeMatrices(sq, { pitch: 0.03, closed: true, corners: true, inset: 0.005 }))
    expect(inner).toHaveLength(12)
    for (const [x, z] of [
      [0.005, -0.005],
      [0.095, -0.005],
      [0.095, -0.095],
      [0.005, -0.095],
    ] as const)
      expect(inner.some((p) => Math.hypot(p.x - x, p.z - z) < 1e-12)).toBe(true)
    // Незамкнутая: промежутки 0,09 (3 по 0,03) и 0,04 (2 по 0,02); вершина — тоже место элемента.
    const open = at(edgeMatrices([new Vector3(0, 0, 0), new Vector3(0.1, 0, 0), new Vector3(0.1, 0, -0.05)], { pitch: 0.03, margin: 0.01, corners: true }))
    expect(open).toHaveLength(6)
    expectVec(open[0]!, 0.01, 0, 0, 'первый')
    expectVec(open[3]!, 0.1, 0, 0, 'вершина')
    expectVec(open[4]!, 0.1, 0, -0.02, 'после вершины')
    expectVec(open[5]!, 0.1, 0, -0.04, 'последний')
  })

  it('вдоль незамкнутой ломаной с отступом: излом — на биссектрисе, концы — по нормали к участку', () => {
    const pts = [new Vector3(0, 0, 0), new Vector3(0.1, 0, 0), new Vector3(0.1, 0, -0.1)]
    const ms = edgeMatrices(pts, { pitch: 0.03, margin: 0.01, inset: 0.01 })
    // Смещённая ломаная (0; −0,01) → (0,09; −0,01) → (0,09; −0,1): 0,18 м, с отступами 0,16 — 7 элементов.
    expect(ms).toHaveLength(7)
    expectVec(new Vector3().setFromMatrixPosition(ms[0]!), 0.01, 0, -0.01, 'первый')
    expectVec(new Vector3().setFromMatrixPosition(ms[6]!), 0.09, 0, -0.09, 'последний')
    for (const m of ms) {
      const p = new Vector3().setFromMatrixPosition(m)
      // Каждый элемент — на смещённой ломаной: либо z = −0,01, либо x = 0,09.
      expect(Math.min(Math.abs(p.z + 0.01), Math.abs(p.x - 0.09))).toBeLessThan(1e-12)
    }
  })

  it('стопка: шайба, гровер, гайка', () => {
    const r = recorder()
    const keys = [HW.washer('M6'), HW.springWasher('M6'), HW.nut('M6')]
    const base = new Matrix4().makeRotationZ(Math.PI / 2)
    const lift = placeStack(r.out, base, keys)
    expect(lift).toBeCloseTo(METRIC.M6.washer.h + METRIC.M6.spring.s, 12)
    expect(r.keys()).toEqual(keys)
    // Ось +Y стопки повёрнута к −X: гайка сдвинута по −X на высоту шайб.
    expectVec(r.pos(2), -lift, 0, 0, 'гайка')
    expectVec(r.pos(1), -METRIC.M6.washer.h, 0, 0, 'гровер')
  })

  it('круглый разъём: розетка, изолятор, винты фланца и ответная часть', () => {
    for (const size of ROUND_CONNECTOR_SIZES) {
      const d = roundConnectorDims(size)
      const m = new Matrix4().makeTranslation(1, 0, 0)
      const open = recorder()
      expect(placeRoundConnector(open.out, m, size, { mate: 'none' })).toBeNull()
      expect(open.keys().filter((k) => k === HW.contact)).toHaveLength(d.contacts)
      expect(open.keys().filter((k) => k === HW.panScrew(d.screw))).toHaveLength(4)
      open.inst.forEach((e, i) => {
        expect(hasPrototype(e.key), e.key).toBe(true)
        const p = open.pos(i)
        if (e.key === HW.contact) expect(Math.hypot(p.x - 1, p.z) + 0.5 * d.contactPitch, `контакт ${size}`).toBeLessThanOrEqual(d.bore / 2)
        if (e.key === HW.panScrew(d.screw)) {
          expect(Math.abs(p.x - 1)).toBeCloseTo(d.holePitch / 2, 12)
          expect(Math.abs(p.z)).toBeCloseTo(d.holePitch / 2, 12)
          expect(p.y).toBeCloseTo(d.flangeThickness, 12)
        }
      })
      const straight = recorder()
      const e1 = placeRoundConnector(straight.out, m, size)
      expect(straight.inst).toHaveLength(7)
      expect(straight.keys()).toContain(HW.roundPlug(size))
      expectVec(e1!.direction, 0, 1, 0, 'прямой хвостовик')
      expect(e1!.position.y).toBeCloseTo(hardwareSpec(HW.roundPlug(size)).bounds[4], 9)
      expect(e1!.plug).toBe(HW.roundPlug(size))
      expect(e1!.diameter).toBe(d.cable)
      const angled = recorder()
      const e2 = placeRoundConnector(angled.out, m, size, { mate: 'plugAngled', screws: false })
      expect(angled.inst).toHaveLength(3)
      expectVec(e2!.direction, 1, 0, 0, 'угловой хвостовик')
      expect(e2!.position.x - 1).toBeCloseTo(hardwareSpec(HW.roundPlugAngled(size)).bounds[3], 9)
      expect(e2!.plug).toBe(HW.roundPlugAngled(size))
      const capped = recorder()
      expect(placeRoundConnector(capped.out, m, size, { mate: 'cap' })).toBeNull()
      expect(capped.keys()).toContain(HW.roundCap(size))
    }
  })

  it('прямоугольный разъём: стойки, вилка и винты-барашки', () => {
    for (const n of RECT_CONNECTOR_SIZES) {
      const d = rectConnectorDims(n)
      const mated = recorder()
      const exit = placeRectConnector(mated.out, new Matrix4(), n)
      expect(mated.keys().sort()).toEqual(
        [HW.rectReceptacle(n), HW.rectInsert(n), HW.jackpost, HW.jackpost, HW.rectPlug(n), HW.jackscrew, HW.jackscrew].sort(),
      )
      expect(exit!.position.y).toBeCloseTo(rectPlugLayout(d).cableExit, 12)
      expectVec(exit!.direction, 0, 1, 0, 'кабель')
      expect(exit!.plug).toBe(HW.rectPlug(n))
      expect(exit!.diameter).toBe(d.cable)
      const open = recorder()
      expect(placeRectConnector(open.out, new Matrix4(), n, { mated: false })).toBeNull()
      expect(open.keys().filter((k) => k === HW.contact)).toHaveLength(n)
      for (const e of [...mated.inst, ...open.inst]) expect(hasPrototype(e.key), e.key).toBe(true)
    }
  })

  it('органы управления, хомут, замок', () => {
    const r = recorder()
    placeToggleSwitch(r.out, new Matrix4(), { on: false, guard: true })
    expect(r.keys()).toEqual([HW.toggleSwitch, HW.toggleGuard])
    expectVec(r.axes(0).x, -1, 0, 0, 'выключенный тумблер')
    placePushButton(r.out, new Matrix4())
    placeLamp(r.out, new Matrix4())
    placeFuseHolder(r.out, new Matrix4())
    placePClamp(r.out, new Matrix4(), 12)
    placeDrawLatch(r.out, new Matrix4())
    expect(r.keys().slice(2)).toEqual([
      HW.buttonBezel,
      HW.buttonCap,
      HW.lampBezel,
      HW.lampLens,
      HW.panelNut,
      HW.fuseCap,
      HW.pClamp(12),
      HW.pClampCushion(12),
      HW.drawLatch,
      HW.latchKeeper,
    ])
    expectVec(r.pos(r.inst.length - 1), 0.6 * DRAW_LATCH.length, 0, 0, 'ответная часть')
    for (const e of r.inst) expect(hasPrototype(e.key), e.key).toBe(true)
  })

  it('скоба-ручка: прототип и отрезок захвата в системе узла', () => {
    for (const span of U_HANDLE_SPANS) {
      const o = uHandleOptions(span)
      const g = uHandleGrip(o)
      const r = recorder()
      const m = new Matrix4().makeScale(2, 2, 2).setPosition(0, 0, 1)
      placeUHandle(r.out, m, span)
      expect(r.keys()).toEqual([HW.uHandle(span)])
      expect(r.grabs).toHaveLength(1)
      const s = r.grabs[0]!
      expect(s.radius).toBeCloseTo(o.diameter, 12)
      expect(s.a[1]).toBeCloseTo(2 * (o.height - o.diameter / 2), 12)
      expect(s.b[0] - s.a[0]).toBeCloseTo(2 * (g.b[0] - g.a[0]), 12)
      expect(s.a[2]).toBeCloseTo(1, 12)
      // Захват — внутри прямого участка: короче пролёта, длиннее половины его.
      expect(g.b[0] - g.a[0]).toBeLessThan(o.span)
      expect(g.b[0] - g.a[0]).toBeGreaterThan(0.5 * o.span)
    }
  })

  it('кадр по нормали и касательной: правая тройка, касательная проецируется на плоскость', () => {
    const m = frameAt(new Matrix4(), new Vector3(1, 2, 3), new Vector3(0, 0, 2), new Vector3(1, 0, 1), 0, 0.01)
    const x = new Vector3()
    const y = new Vector3()
    const z = new Vector3()
    m.extractBasis(x, y, z)
    expectVec(y, 0, 0, 1, 'Y')
    expectVec(x, 1, 0, 0, 'X')
    expectVec(new Vector3().crossVectors(x, y), z.x, z.y, z.z, 'Z = X × Y')
    expectVec(new Vector3().setFromMatrixPosition(m), 1, 2, 3.01, 'подъём по нормали')
    // Касательная вдоль нормали — берётся любая перпендикулярная.
    const n = frameAt(new Matrix4(), new Vector3(), new Vector3(1, 0, 0), new Vector3(1, 0, 0))
    n.extractBasis(x, y, z)
    expect(Math.abs(x.dot(y))).toBeLessThan(1e-12)
    expect(x.length()).toBeCloseTo(1, 12)
  })
})
