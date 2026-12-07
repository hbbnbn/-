import { describe, expect, it } from 'vitest'
import {
  METRIC,
  METRIC_SIZES,
  RIVETS,
  RIVET_SIZES,
  captiveScrew,
  cheeseHeadSlot,
  countersunkSlot,
  domeRivet,
  flushRivet,
  hexBoltHead,
  hexNut,
  panHeadSlot,
  quarterTurnFastener,
  socketCapHead,
  springWasher,
  washer,
  wingNut,
} from '../src/kit/hardware'
import { type MeshData, analyzeMesh, buildMesh, meshBounds } from '../src/kit/mesh'
import type { Lod } from '../src/kit/tess'

const LODS: readonly Lod[] = [0, 1, 2, 3]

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
  const directed = new Map<string, number>()
  for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = ids[idx[t + e]!]!
      const b = ids[idx[t + ((e + 1) % 3)]!]!
      if (a === b) continue
      const key = `${a}>${b}`
      directed.set(key, (directed.get(key) ?? 0) + 1)
    }
  }
  let defects = 0
  for (const [key, count] of directed) {
    const [a, b] = key.split('>')
    if (count !== 1 || directed.get(`${b}>${a}`) !== 1) defects++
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
  for (const v of mesh.positions) expect(Number.isFinite(v)).toBe(true)
  return r
}

describe('крепёж: замкнутость на всех уровнях', () => {
  for (const size of METRIC_SIZES) {
    const t = METRIC[size]
    for (const lod of LODS) {
      it(`${size}, lod ${lod}`, () => {
        const m = (name: string, fn: Parameters<typeof buildMesh>[0]) => {
          const mesh = buildMesh(fn)
          const r = expectSolid(mesh, `${name} ${size} lod ${lod}`)
          return { mesh, r }
        }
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

describe('крепёж: размеры', () => {
  it('болт М6: под ключ, по рёбрам, высота', () => {
    const t = METRIC.M6
    const bounds = meshBounds(buildMesh((b) => hexBoltHead(b, { acrossFlats: t.hex.s, height: t.hex.k, lod: 0 })))
    expect(bounds.size.x).toBeCloseTo(t.hex.s, 6)
    expect(bounds.size.z).toBeCloseTo((2 * t.hex.s) / Math.sqrt(3), 6)
    expect(bounds.max.y).toBeCloseTo(t.hex.k, 6)
    expect(bounds.min.y).toBeCloseTo(0, 9)
  })
})
