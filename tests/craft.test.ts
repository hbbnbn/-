import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { type BuiltCraft, buildCraft, builtBounds } from '../src/craft/build'
import { type ComplexConfig, type CraftDef, validateCraft } from '../src/craft/part'
import { polar, surfaceFrame } from '../src/craft/place'
import { salyut7 } from '../src/craft/salyut7'
import {
  S7_ADDON,
  S7_ADDON_OFFSET,
  S7_ARRAY,
  S7_ARRAY_ROOT_RADIUS,
  S7_EVA_HATCH,
  S7_LENGTH,
  S7_RADIUS,
  S7_SCIENCE_BAY,
  S7_WASTE_AIRLOCKS,
  S7_X,
} from '../src/craft/salyut7/dims'
import { jdFromIso } from '../src/core/time'
import { analyzeMesh, roundedBox } from '../src/kit'
import { flagsAt } from '../src/sim/timeline'

const config: ComplexConfig = { jd: 2445907, flags: new Set() }

/** Состав станции на момент по ленте времени. */
function configAt(iso: string): ComplexConfig {
  const jd = jdFromIso(iso)
  return { jd, flags: flagsAt(jd) }
}

/** Габариты геометрии одной детали в системе её узла. */
function partBounds(built: BuiltCraft, partId: string): { min: [number, number, number]; max: [number, number, number] } {
  const index = built.parts.indexOf(partId)
  expect(index, `деталь ${partId} построена`).toBeGreaterThanOrEqual(0)
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const surface of built.surfaces) {
    const p = surface.mesh.positions
    for (let i = 0; i < surface.partIndex.length; i++) {
      if (surface.partIndex[i] !== index) continue
      for (let k = 0; k < 3; k++) {
        const v = p[3 * i + k]!
        if (v < min[k]!) min[k] = v
        if (v > max[k]!) max[k] = v
      }
    }
  }
  return { min, max }
}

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
    // Без признаков состава строятся корпус и три батареи; шесть дополнительных панелей ждут своего выхода.
    const built = buildCraft(salyut7, config, 2)
    expect(built.parts.length).toBe(4)
    expect(salyut7.parts.length).toBe(10)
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

// Числа ниже — проверенные значения досье 01 (раздел 17, журнал проверки). Рядом названо старое значение,
// на котором проверка должна падать: так видно, что сверка с досье действительно что-то ловит.
describe('размеры станции по проверенному досье 01', () => {
  it('основная батарея: ось на 5,4 м, хорда 2,95, длина 6,55, внутренняя кромка на радиусе около 1,7', () => {
    expect(S7_ARRAY.x).toBe(5.4) // было 5,3: чертёж «Салюта-4», не «Салюта-7»
    expect(S7_ARRAY.chord).toBe(2.95) // было 2,75: тоже чертёж «Салюта-4»
    expect(S7_ARRAY.length).toBe(6.55) // было 6,3
    expect(S7_ARRAY_ROOT_RADIUS).toBeGreaterThan(1.6) // было 1,975
    expect(S7_ARRAY_ROOT_RADIUS).toBeLessThan(1.8)
    expect(S7_ARRAY.tipRadius).toBe(8.275) // размах боковых батарей 2 × 8,275 = 16,55 [B]
    expect(S7_ARRAY.azimuthsDeg).toEqual([0, 90, 270])
    // Площадь трёх панелей по габариту ≈58 м² (досье 01, раздел 2.1; раздел 17, № 12); литературные 51 и 60 м² спорны.
    const area = S7_ARRAY.azimuthsDeg.length * S7_ARRAY.chord * S7_ARRAY.length
    expect(area).toBeGreaterThan(57.5)
    expect(area).toBeLessThan(58.5)
    // Хорда целиком лежит на зоне Ø2,9 между двумя конусами.
    expect(S7_ARRAY.x - S7_ARRAY.chord / 2).toBeGreaterThan(S7_X.smallStart)
    expect(S7_ARRAY.x + S7_ARRAY.chord / 2).toBeLessThan(S7_X.smallEnd)
  })

  it('дополнительные панели: 1,17 × 4,6 от радиуса 3,1, зазор 0,1–0,25, короткая 3,6 на батарее азимута 90°', () => {
    expect(S7_ADDON.width).toBe(1.17) // было 1,3 (рекомендация без измерения)
    expect(S7_ADDON.rootRadius).toBe(3.1) // было 2,5
    expect(S7_ADDON.tipRadius - S7_ADDON.rootRadius).toBeCloseTo(4.6, 6) // было 4,2
    expect(S7_ADDON.gap).toBeGreaterThanOrEqual(0.1)
    expect(S7_ADDON.gap).toBeLessThanOrEqual(0.25)
    // Средняя линия панели в ≈2,2 м от оси батареи (таблица деталей, строка A3).
    expect(S7_ADDON_OFFSET).toBeGreaterThan(2.15)
    expect(S7_ADDON_OFFSET).toBeLessThan(2.25)
    // Внутренняя кромка на ≈1,4 м дальше от корпуса, чем у основной панели; внешняя не доходит до законцовки на 0,5–0,6 м.
    expect(S7_ADDON.rootRadius - S7_ARRAY_ROOT_RADIUS).toBeGreaterThan(1.3)
    expect(S7_ADDON.rootRadius - S7_ARRAY_ROOT_RADIUS).toBeLessThan(1.5)
    expect(S7_ARRAY.tipRadius - S7_ADDON.tipRadius).toBeGreaterThan(0.5)
    expect(S7_ARRAY.tipRadius - S7_ADDON.tipRadius).toBeLessThan(0.6)
    expect(S7_ADDON.short.azimuthDeg).toBe(90)
    expect(S7_ADDON.short.rootRadius).toBe(3.8)
    expect(S7_ADDON.short.tipRadius - S7_ADDON.short.rootRadius).toBeCloseTo(3.6, 6)
  })

  it('агрегатный отсек 2,2 м; длина между плоскостями стыков 13,4 м, а не 14,4', () => {
    // Спорно: текст Гэтленда даёт АО 3,5 м и длину 14,4 м (досье 01, раздел 2.1; docs/accuracy.md).
    expect(S7_X.aftRim - S7_X.serviceJoint).toBeCloseTo(2.2, 6)
    expect(S7_X.aftPlane - S7_X.aftRim).toBeCloseTo(0.4, 6)
    expect(S7_LENGTH).toBeCloseTo(13.4, 6)
    expect(Math.abs(S7_LENGTH - 14.4)).toBeGreaterThan(0.5)
    // Начало цилиндра Ø2,9 — по чертежу «Салюта-4»: [C], а не [B].
    expect(S7_X.smallStart).toBe(3.4)
  })

  it('радиусы переходного отсека и стыковочного узла', () => {
    expect(2 * S7_RADIUS.transfer).toBe(2) // Ø2,0 [A]
    expect(2 * S7_RADIUS.small).toBeCloseTo(2.9, 6)
    expect(2 * S7_RADIUS.large).toBeCloseTo(4.15, 6)
    expect(2 * S7_RADIUS.hatch).toBeCloseTo(0.8, 6)
    expect(2 * S7_RADIUS.dockingFlange).toBeGreaterThanOrEqual(1.3)
    expect(2 * S7_RADIUS.dockingFlange).toBeLessThanOrEqual(1.35)
  })

  it('люк выхода: на конусе переходного отсека, сторона плоскости IV, наклон по образующей', () => {
    expect(S7_EVA_HATCH.x).toBeGreaterThanOrEqual(0.7) // 1,0 ± 0,3 [B]
    expect(S7_EVA_HATCH.x).toBeLessThanOrEqual(1.3)
    expect(S7_EVA_HATCH.x).toBeGreaterThan(S7_X.frontUnitEnd)
    expect(S7_EVA_HATCH.x).toBeLessThan(S7_X.transferCylinder) // центр на конусе, а не на цилиндре
    // Образующая конуса от фланца Ø1,35 к цилиндру Ø2,0: наклон ≈18°.
    const cone = (Math.atan((S7_RADIUS.transfer - S7_RADIUS.dockingFlange) / (S7_X.transferCylinder - S7_X.frontUnitEnd)) * 180) / Math.PI
    expect(Math.abs(S7_EVA_HATCH.tiltDeg - cone)).toBeLessThan(0.5)
    // Азимут 270° (−Z, правый борт); у WtO «по левому борту» (90°) — спорный вариант, не выбранный.
    expect(S7_EVA_HATCH.azimuthDeg).toBe(270)
    expect(polar(S7_EVA_HATCH.x, S7_EVA_HATCH.azimuthDeg, S7_RADIUS.transfer).z).toBeLessThan(-0.9)
    expect(S7_EVA_HATCH.clearRadius).toBe(0.4) // проход Ø0,8
    expect(S7_EVA_HATCH.flangeRadius).toBeGreaterThanOrEqual(0.5)
    expect(S7_EVA_HATCH.flangeRadius).toBeLessThanOrEqual(0.525)
    expect(S7_EVA_HATCH.flangeRadius).toBeGreaterThan(S7_EVA_HATCH.clearRadius)
  })

  it('шлюзы для отходов: вверху у кормового конца зоны Ø4,15; проём научной аппаратуры внизу', () => {
    const a = S7_WASTE_AIRLOCKS
    expect(a.x).toBeGreaterThanOrEqual(9.8) // 10,2 ± 0,4
    expect(a.x).toBeLessThanOrEqual(10.6)
    expect(a.x).toBeGreaterThan(S7_X.largeStart)
    expect(a.x).toBeLessThan(S7_X.serviceJoint)
    expect(a.azimuthsDeg).toEqual([330, 30])
    for (const az of a.azimuthsDeg) expect(Math.cos((az * Math.PI) / 180)).toBeGreaterThan(0.8) // со стороны верхней батареи
    const bay = S7_SCIENCE_BAY
    expect(Math.abs(bay.x - 9.2)).toBeLessThanOrEqual(0.3)
    expect(bay.azimuthDeg).toBe(180)
    expect(bay.radius).toBeGreaterThanOrEqual(1)
    expect(bay.radius).toBeLessThanOrEqual(1.05)
    // Проём внизу, крышки вверху: между ними почти вся окружность.
    expect(polar(bay.x, bay.azimuthDeg, S7_RADIUS.large).y).toBeLessThan(0)
    expect(polar(a.x, a.azimuthsDeg[0], S7_RADIUS.large).y).toBeGreaterThan(0)
  })
})

describe('макет станции построен по размерам dims.ts', () => {
  const addonFlags = (['dorsal', 'port', 'starboard'] as const).flatMap((key) => [1, 2].map((n) => `addon.${key}.${n}`))
  const full = buildCraft(salyut7, { jd: config.jd, flags: new Set(addonFlags) }, 1)
  const arrayAzimuth = { dorsal: 0, port: 90, starboard: 270 } as const

  /**
   * Номер дополнительной панели боковой батареи, стоящей у носа станции, когда тыльная сторона батареи
   * смотрит на верхнюю сторону (+Y), а рабочая — вниз: так батареи на снимке сверху 1985 г. Считается
   * по матрице узла и построенной геометрии, а не по номерам кромок, чтобы не повторять устройство макета.
   */
  function forwardAddon(key: 'port' | 'starboard'): { n: number; x: number } {
    const mount = salyut7.mounts.find((m) => m.id === `salyut7.array.${key}`)!
    const pose = [0, Math.PI]
      .map((theta) => mount.matrix.clone().multiply(new Matrix4().makeRotationY(theta)))
      .find((m) => new Vector3(0, 0, 1).transformDirection(m).y < 0)!
    const panels = [1, 2].map((n) => {
      const b = partBounds(full, `salyut7.mock.addon.${key}.${n}`)
      const centre = new Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, 0).applyMatrix4(pose)
      return { n, x: centre.x }
    })
    return panels[0]!.x < panels[1]!.x ? panels[0]! : panels[1]!
  }

  it('узлы батарей: корень на радиусе внутренней кромки, законцовка на радиусе 8,275', () => {
    const azimuths = new Map([
      ['salyut7.array.dorsal', 0],
      ['salyut7.array.port', 90],
      ['salyut7.array.starboard', 270],
    ])
    for (const [id, az] of azimuths) {
      const mount = salyut7.mounts.find((m) => m.id === id)!
      const root = new Vector3().setFromMatrixPosition(mount.matrix)
      const tip = new Vector3(0, S7_ARRAY.length, 0).applyMatrix4(mount.matrix)
      expect(root.x).toBeCloseTo(5.4, 9)
      expect(Math.hypot(root.y, root.z)).toBeCloseTo(S7_ARRAY_ROOT_RADIUS, 9)
      expect(Math.hypot(tip.y, tip.z)).toBeCloseTo(8.275, 9)
      expect(Math.atan2(tip.z, tip.y)).toBeCloseTo(((az > 180 ? az - 360 : az) * Math.PI) / 180, 9)
    }
  })

  it('основная панель: хорда 2,95, длина 6,55, толщина по паспорту', () => {
    for (const key of ['dorsal', 'port', 'starboard']) {
      const b = partBounds(full, `salyut7.mock.array.${key}`)
      expect(b.min[0]).toBeCloseTo(-S7_ARRAY.chord / 2, 3)
      expect(b.max[0]).toBeCloseTo(S7_ARRAY.chord / 2, 3)
      expect(b.min[1]).toBeCloseTo(0, 3)
      expect(b.max[1]).toBeCloseTo(S7_ARRAY.length, 3)
      expect(b.max[2] - b.min[2]).toBeCloseTo(S7_ARRAY.thickness, 3)
    }
  })

  it('дополнительные панели: ширина 1,17, длина 4,6, у своей кромки; короткая — передняя на азимуте 90°', () => {
    for (const key of ['dorsal', 'port', 'starboard'] as const) {
      for (const n of [1, 2]) {
        const b = partBounds(full, `salyut7.mock.addon.${key}.${n}`)
        const short = key !== 'dorsal' && arrayAzimuth[key] === S7_ADDON.short.azimuthDeg && n === forwardAddon(key).n
        const edge = n === 1 ? -1 : 1
        const root = (short ? S7_ADDON.short.rootRadius : S7_ADDON.rootRadius) - S7_ARRAY_ROOT_RADIUS
        const tip = (short ? S7_ADDON.short.tipRadius : S7_ADDON.tipRadius) - S7_ARRAY_ROOT_RADIUS
        expect(b.max[0] - b.min[0], `${key}.${n}: ширина`).toBeCloseTo(1.17, 3)
        expect((b.min[0] + b.max[0]) / 2, `${key}.${n}: середина`).toBeCloseTo(edge * S7_ADDON_OFFSET, 3)
        expect(b.min[1], `${key}.${n}: от радиуса`).toBeCloseTo(root, 3)
        expect(b.max[1], `${key}.${n}: до радиуса`).toBeCloseTo(tip, 3)
        expect(b.max[1] - b.min[1], `${key}.${n}: длина`).toBeCloseTo(short ? 3.6 : 4.6, 3)
        // Между основной панелью и дополнительной остаётся зазор 0,1–0,25 м.
        const gap = (edge === 1 ? b.min[0] : -b.max[0]) - S7_ARRAY.chord / 2
        expect(gap, `${key}.${n}: зазор`).toBeGreaterThanOrEqual(0.1)
        expect(gap, `${key}.${n}: зазор`).toBeLessThanOrEqual(0.25)
        // Внутри габарита, который занимает основная панель: по длине не дальше её законцовки.
        expect(b.max[1], `${key}.${n}: не за законцовкой`).toBeLessThan(S7_ARRAY.length)
      }
    }
    // Передняя кромка — местный −X узла: передняя панель стоит у носа станции.
    expect(partBounds(full, 'salyut7.mock.addon.dorsal.1').max[0]).toBeLessThan(0)
    expect(partBounds(full, 'salyut7.mock.addon.dorsal.2').min[0]).toBeGreaterThan(0)
  })

  it('короткая панель — у кромки, обращённой к носу, когда тыльная сторона батареи смотрит на верхнюю сторону', () => {
    // Батарея азимута 90° лежит тыльной стороной вверх уже при нулевом угле привода, и её передняя кромка —
    // местный −X (панель 1). Батарея азимута 270° ложится так после поворота на 180°, который меняет
    // ±X местами, и её передняя кромка — местный +X (панель 2): если решение по K1 перевернётся и
    // короткая панель окажется на азимуте 270°, макет поставит её на панель 2.
    expect(forwardAddon('port').n).toBe(1)
    expect(forwardAddon('starboard').n).toBe(2)
    for (const key of ['port', 'starboard'] as const) {
      const front = forwardAddon(key)
      const lengthOf = (n: number): number => {
        const b = partBounds(full, `salyut7.mock.addon.${key}.${n}`)
        return b.max[1] - b.min[1]
      }
      expect(front.x, `${key}: передняя панель стоит впереди оси батареи`).toBeLessThan(S7_ARRAY.x)
      expect(lengthOf(front.n), `${key}: передняя панель`).toBeCloseTo(arrayAzimuth[key] === S7_ADDON.short.azimuthDeg ? 3.6 : 4.6, 3)
      expect(lengthOf(3 - front.n), `${key}: задняя панель`).toBeCloseTo(4.6, 3)
    }
  })

  it('корпус: длина 13,4 м, радиусы по паспорту', () => {
    const hull = partBounds(full, 'salyut7.mock.hull')
    expect(hull.min[0]).toBeCloseTo(0, 3)
    expect(hull.max[0]).toBeCloseTo(13.4, 3) // не 14,4
    expect(hull.max[1]).toBeCloseTo(2.075, 2)
    expect(hull.max[2]).toBeCloseTo(2.075, 2)
  })

  it('добавление панелей не меняет число поверхностей и не нарушает замкнутость', () => {
    expect(full.surfaces.length).toBe(4)
    expect(full.parts.length).toBe(10)
    for (const surface of full.surfaces) {
      const report = analyzeMesh(surface.mesh)
      expect(report.openEdges).toBe(0)
      expect(report.flippedTriangles).toBe(0)
    }
  })
})

describe('макет по ленте времени', () => {
  /** Номера дополнительных панелей, построенных на момент: `батарея.кромка`. */
  const addonsAt = (iso: string): string[] =>
    buildCraft(salyut7, configAt(iso), 0)
      .parts.filter((p) => p.startsWith('salyut7.mock.addon.'))
      .map((p) => p.slice('salyut7.mock.addon.'.length))
      .sort()

  it('до выхода 2 дополнительных панелей нет', () => {
    expect(addonsAt('1982-05-01T00:00:00Z')).toEqual([])
    expect(addonsAt('1983-11-01T05:00:00Z')).toEqual([]) // выход 2 идёт, первая панель ещё не закреплена
  })

  it('после выхода 2 — одна панель на верхней батарее; после выхода 3 — обе', () => {
    expect(addonsAt('1983-11-02T00:00:00Z')).toEqual(['dorsal.1'])
    expect(addonsAt('1983-11-04T00:00:00Z')).toEqual(['dorsal.1', 'dorsal.2'])
  })

  it('25 июля 1984 г. на верхней батарее и батарее азимута 270° по две панели, на батарее азимута 90° ни одной', () => {
    // Состав на снимках tools/shots (досье 03, раздел 2.2; K1): май 1984 г. — азимут 270°, август 1985 г. — азимут 90°.
    expect(addonsAt('1984-07-25T15:10:00Z')).toEqual(['dorsal.1', 'dorsal.2', 'starboard.1', 'starboard.2'])
    expect(addonsAt('1984-05-17T00:00:00Z')).toEqual(['dorsal.1', 'dorsal.2'])
    expect(addonsAt('1984-05-19T00:00:00Z')).toEqual(['dorsal.1', 'dorsal.2', 'starboard.1', 'starboard.2'])
  })

  it('с августа 1985 г. шесть панелей, включая короткую у передней кромки батареи азимута 90°', () => {
    expect(addonsAt('1985-08-01T00:00:00Z')).toEqual(['dorsal.1', 'dorsal.2', 'starboard.1', 'starboard.2'])
    const late = addonsAt('1985-09-20T00:00:00Z')
    expect(late).toEqual(['dorsal.1', 'dorsal.2', 'port.1', 'port.2', 'starboard.1', 'starboard.2'])
    const built = buildCraft(salyut7, configAt('1985-09-20T00:00:00Z'), 1)
    const lengthOf = (id: string): number => {
      const b = partBounds(built, id)
      return b.max[1] - b.min[1]
    }
    expect(lengthOf('salyut7.mock.addon.port.1')).toBeCloseTo(3.6, 3)
    expect(lengthOf('salyut7.mock.addon.port.2')).toBeCloseTo(4.6, 3)
    expect(lengthOf('salyut7.mock.addon.starboard.1')).toBeCloseTo(4.6, 3)
  })

  it('и в конце ленты, в 1991 г., на станции те же шесть панелей', () => {
    expect(addonsAt('1991-02-07T00:00:00Z')).toHaveLength(6)
  })
})
