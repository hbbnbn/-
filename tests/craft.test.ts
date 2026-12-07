import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { buildCraft, builtBounds } from '../src/craft/build'
import { type ComplexConfig, type CraftDef, validateCraft } from '../src/craft/part'
import { polar, surfaceFrame } from '../src/craft/place'
import { salyut7 } from '../src/craft/salyut7'
import { S7_ARRAY, S7_ARRAY_ROOT_RADIUS, S7_LENGTH, S7_RADIUS, S7_X } from '../src/craft/salyut7/dims'
import { analyzeMesh, roundedBox } from '../src/kit'

const config: ComplexConfig = { jd: 2445907, flags: new Set() }

describe('описание аппарата', () => {
  it('станция проходит проверку согласованности', () => {
    expect(validateCraft(salyut7)).toEqual([])
  })

  it('ошибки описания обнаруживаются', () => {
    const broken: CraftDef = {
      id: 'x',
      name: { ru: 'Икс', en: 'X' },
      mounts: [
        { id: 'x.a', parent: null, matrix: new Matrix4(), joint: { kind: 'fixed' } },
        { id: 'x.b', parent: 'x.nowhere', matrix: new Matrix4(), joint: { kind: 'fixed' } },
      ],
      parts: [
        { id: 'y.part', name: { ru: 'Деталь', en: '' }, sources: [], confidence: 'A', fidelity: 'exact', mount: 'x.c', build() {} },
      ],
    }
    const errors = validateCraft(broken).join('\n')
    expect(errors).toContain('нет родителя')
    expect(errors).toContain('должен начинаться')
    expect(errors).toContain('нет узла')
    expect(errors).toContain('на двух языках')
    expect(errors).toContain('требует источника')
  })
})

describe('сборка геометрии', () => {
  it('геометрия сливается по узлам и материалам, вершины помнят свою деталь', () => {
    const built = buildCraft(salyut7, config, 2)
    expect(built.parts.length).toBe(salyut7.parts.length)
    expect(built.surfaces.length).toBe(4) // корпус и три батареи на своих узлах
    for (const surface of built.surfaces) {
      expect(surface.partIndex.length).toBe(surface.mesh.positions.length / 3)
      const part = built.parts[surface.partIndex[0]!]!
      expect(part.startsWith('salyut7.mock.')).toBe(true)
      const report = analyzeMesh(surface.mesh)
      expect(report.openEdges).toBe(0)
      expect(report.flippedTriangles).toBe(0)
    }
    expect(built.triangles).toBeGreaterThan(100)
  })

  it('габариты макета корпуса совпадают с заданными', () => {
    const built = buildCraft(salyut7, config, 1)
    const b = builtBounds(built, 'salyut7.hull')
    expect(b.min[0]).toBeCloseTo(S7_X.frontPlane, 3)
    expect(b.max[0]).toBeCloseTo(S7_X.aftPlane, 3)
    expect(b.max[1]).toBeCloseTo(S7_RADIUS.large, 2)
    expect(b.min[2]).toBeCloseTo(-S7_RADIUS.large, 2)
  })

  it('опорные размеры станции образуют согласованную размерную цепочку', () => {
    const order = [
      S7_X.frontPlane,
      S7_X.frontUnitEnd,
      S7_X.transferCylinder,
      S7_X.transferEnd,
      S7_X.smallStart,
      S7_X.smallEnd,
      S7_X.largeStart,
      S7_X.serviceJoint,
      S7_X.aftRim,
      S7_X.aftPlane,
    ]
    for (let i = 1; i < order.length; i++) expect(order[i]!).toBeGreaterThan(order[i - 1]!)
    // Длины отсеков по официальному описанию (досье 01, таблица 2.2).
    expect(S7_X.transferEnd - S7_X.transferCylinder).toBeCloseTo(1.7, 6)
    expect(S7_X.smallEnd - S7_X.smallStart).toBeCloseTo(3.5, 6)
    expect(S7_X.largeStart - S7_X.smallEnd).toBeCloseTo(1.2, 6)
    expect(S7_X.serviceJoint - S7_X.largeStart).toBeCloseTo(2.7, 6)
    expect(S7_LENGTH).toBeCloseTo(13.4, 6)
    expect(S7_RADIUS.hatch).toBeLessThan(S7_RADIUS.dockingFlange)
    expect(S7_RADIUS.transfer).toBeLessThan(S7_RADIUS.small)
    expect(S7_RADIUS.small).toBeLessThan(S7_RADIUS.large)
    // Батареи стоят на зоне малого диаметра, корень панели — вне корпуса, размах по боковым 16,55 м.
    expect(S7_ARRAY.x).toBeGreaterThan(S7_X.smallStart)
    expect(S7_ARRAY.x).toBeLessThan(S7_X.smallEnd)
    expect(S7_ARRAY_ROOT_RADIUS).toBeGreaterThan(S7_RADIUS.small)
    expect(2 * S7_ARRAY.tipRadius).toBeCloseTo(16.55, 6)
  })

  it('чем грубее уровень детализации, тем меньше треугольников', () => {
    const counts = ([0, 1, 2, 3] as const).map((lod) => buildCraft(salyut7, config, lod).triangles)
    expect(counts[0]!).toBeGreaterThan(counts[1]!)
    expect(counts[1]!).toBeGreaterThan(counts[2]!)
    expect(counts[2]!).toBeGreaterThan(counts[3]!)
  })

  it('фильтр и условие присутствия отбирают детали; сборка детерминирована', () => {
    const craft: CraftDef = {
      id: 't',
      name: { ru: 'Тест', en: 'Test' },
      mounts: [{ id: 't.root', parent: null, matrix: new Matrix4(), joint: { kind: 'fixed' } }],
      parts: ['a', 'b', 'c'].map((key) => ({
        id: `t.${key}`,
        name: { ru: key, en: key },
        sources: [],
        confidence: 'D' as const,
        fidelity: 'typical' as const,
        mount: 't.root',
        when: key === 'c' ? (c: ComplexConfig) => c.flags.has('late') : undefined,
        build(out, ctx) {
          const rng = ctx.rng()
          const b = out.surface('mock.metal')
          b.withTransform(new Matrix4().makeTranslation(rng.range(-1, 1), 0, 0), () => roundedBox(b, { size: [0.1, 0.1, 0.1], lod: ctx.lod }))
          if (ctx.detail(0.01)) out.instance('bolt', new Matrix4().makeTranslation(0, rng.float(), 0))
          out.grab({ a: [0, 0, 0], b: [1, 0, 0], radius: 0.01 })
        },
      })),
    }
    const first = buildCraft(craft, config, 0)
    const second = buildCraft(craft, config, 0)
    expect(first.parts).toEqual(['t.a', 't.b'])
    expect(Array.from(first.surfaces[0]!.mesh.positions)).toEqual(Array.from(second.surfaces[0]!.mesh.positions))
    expect(first.instances[0]!.partIndex.length).toBe(2)
    expect(first.grabs.length).toBe(2)
    // Вершины двух деталей лежат в одном слитом массиве и различаются номером детали.
    const indices = new Set(first.surfaces[0]!.partIndex)
    expect(indices).toEqual(new Set([0, 1]))

    const late = buildCraft(craft, { jd: config.jd, flags: new Set(['late']) }, 0)
    expect(late.parts).toEqual(['t.a', 't.b', 't.c'])
    const onlyB = buildCraft(craft, config, 0, { filter: (p) => p.id === 't.b' })
    expect(onlyB.parts).toEqual(['t.b'])
    // На грубом уровне мелочь не строится.
    expect(buildCraft(craft, config, 2).instances.length).toBe(0)
  })
})

describe('размещение', () => {
  it('точка по азимуту и радиусу: азимут от +Y к +Z', () => {
    expect(polar(3, 0, 2).toArray()).toEqual([3, 2, 0])
    const p = polar(3, 90, 2)
    expect(p.y).toBeCloseTo(0, 12)
    expect(p.z).toBeCloseTo(2, 12)
  })

  it('местная система на корпусе: Y наружу, X вдоль оси, правая тройка', () => {
    const m = surfaceFrame(5, 90, 1.45)
    const origin = new Vector3().setFromMatrixPosition(m)
    expect(origin.distanceTo(new Vector3(5, 0, 1.45))).toBeLessThan(1e-12)
    const x = new Vector3(1, 0, 0).transformDirection(m)
    const y = new Vector3(0, 1, 0).transformDirection(m)
    const z = new Vector3(0, 0, 1).transformDirection(m)
    expect(x.distanceTo(new Vector3(1, 0, 0))).toBeLessThan(1e-12)
    expect(y.distanceTo(new Vector3(0, 0, 1))).toBeLessThan(1e-12)
    expect(new Vector3().crossVectors(x, y).distanceTo(z)).toBeLessThan(1e-12)
    expect(m.determinant()).toBeCloseTo(1, 12)
  })

  it('на конусе нормаль отклоняется от радиуса к носу', () => {
    const m = surfaceFrame(7.5, 0, 1.7, { coneDeg: 30 })
    const y = new Vector3(0, 1, 0).transformDirection(m)
    expect(y.x).toBeCloseTo(-0.5, 9)
    expect(y.y).toBeCloseTo(Math.cos(Math.PI / 6), 9)
    expect(m.determinant()).toBeCloseTo(1, 12)
  })
})
