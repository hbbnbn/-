/**
 * ВРЕМЕННЫЙ габаритный макет станции (этап M0), оформленный как настоящие детали с паспортами:
 * на нём проверяется весь путь от паспорта до сцены, включая присутствие по признакам ленты времени.
 * Обводы, батареи и дополнительные панели построены по опорным размерам `dims.ts` (досье 01);
 * подробностей нет. Заменяется настоящей моделью на этапе M2.
 */

import { DEG } from '../../core/constants'
import { lathe, outline, roundedBox } from '../../kit'
import { azimuthRotation, compose, translation } from '../place'
import type { MountDef, PartDef, SourceRef } from '../part'
import { S7_ADDON, S7_ADDON_OFFSET, S7_ARRAY, S7_ARRAY_ROOT_RADIUS, S7_RADIUS, S7_X } from './dims'

const SOURCES: SourceRef[] = [{ dossier: '01-salyut7-exterior', section: '2.2' }]

/** Азимуты батарей берутся из `dims.ts`: верхняя, плоскость II, плоскость IV. */
const [AZ_DORSAL, AZ_PORT, AZ_STARBOARD] = S7_ARRAY.azimuthsDeg

const ARRAYS = [
  {
    key: 'dorsal',
    azimuthDeg: AZ_DORSAL,
    ru: 'Солнечная батарея, верхняя (макет)',
    en: 'Solar array, dorsal (mock-up)',
    of: { ru: 'верхней батареи', en: 'dorsal array' },
  },
  // Азимут 90° (+Z) — левый борт для космонавта лицом вперёд и головой к верхней батарее, 270° — правый
  // (досье 03, «Conventions»; досье 04, раздел 1.2; решение Р6).
  {
    key: 'port',
    azimuthDeg: AZ_PORT,
    ru: 'Солнечная батарея, плоскость II, левый борт (макет)',
    en: 'Solar array, plane II, port (mock-up)',
    of: { ru: 'батареи плоскости II', en: 'plane II array' },
  },
  {
    key: 'starboard',
    azimuthDeg: AZ_STARBOARD,
    ru: 'Солнечная батарея, плоскость IV, правый борт (макет)',
    en: 'Solar array, plane IV, starboard (mock-up)',
    of: { ru: 'батареи плоскости IV', en: 'plane IV array' },
  },
] as const

/** Узлы приводов батарей: местная ось Y — вдоль панели от корпуса, она же ось поворота. */
export const mockMounts: MountDef[] = ARRAYS.map((a) => ({
  id: `salyut7.array.${a.key}`,
  parent: 'salyut7.hull',
  matrix: compose(azimuthRotation(a.azimuthDeg), translation(S7_ARRAY.x, S7_ARRAY_ROOT_RADIUS, 0)),
  joint: { kind: 'hinge', axis: [0, 1, 0], min: -Math.PI, max: Math.PI },
  name: { ru: a.ru, en: a.en },
}))

const hull: PartDef = {
  id: 'salyut7.mock.hull',
  name: { ru: 'Корпус станции (габаритный макет)', en: 'Station hull (dimensional mock-up)' },
  sources: SOURCES,
  confidence: 'D',
  fidelity: 'typical',
  mount: 'salyut7.hull',
  label: [8, 2.2, 0],
  bounds: [S7_X.frontPlane, -S7_RADIUS.large, -S7_RADIUS.large, S7_X.aftPlane, S7_RADIUS.large, S7_RADIUS.large],
  build(out, ctx) {
    const x = S7_X
    const r = S7_RADIUS
    lathe(
      out.surface('mock.hull'),
      outline(
        [
          { x: x.frontPlane, y: 0 },
          { x: x.frontPlane, y: r.dockingFlange, fillet: 0.02 },
          { x: x.frontUnitEnd, y: r.dockingFlange },
          { x: x.transferCylinder, y: r.transfer, fillet: 0.05 },
          { x: x.transferEnd, y: r.transfer, fillet: 0.05 },
          { x: x.smallStart, y: r.small, fillet: 0.05 },
          { x: x.smallEnd, y: r.small, fillet: 0.08 },
          { x: x.largeStart, y: r.large, fillet: 0.08 },
          { x: x.aftRim, y: r.large, fillet: 0.03 },
          { x: x.aftRim, y: r.intermediate },
          { x: x.aftRim + 0.1, y: r.aftDockingFace + 0.1 },
          { x: x.aftPlane, y: r.aftDockingFace, fillet: 0.02 },
          { x: x.aftPlane, y: 0 },
        ],
        { lod: ctx.lod },
      ),
      { lod: ctx.lod },
    )
  },
}

const arrays: PartDef[] = ARRAYS.map((a) => ({
  id: `salyut7.mock.array.${a.key}`,
  name: { ru: a.ru, en: a.en },
  sources: [{ dossier: '01-salyut7-exterior', section: '4.1' }],
  confidence: 'D',
  fidelity: 'typical',
  mount: `salyut7.array.${a.key}`,
  label: [0, S7_ARRAY.length / 2, 0],
  build(out, ctx) {
    // Панель лежит в плоскости XY узла: длина вдоль Y, рабочая сторона смотрит по +Z.
    const b = out.surface('mock.solar')
    b.withTransform(translation(0, S7_ARRAY.length / 2, 0), () => {
      roundedBox(b, { size: [S7_ARRAY.chord, S7_ARRAY.length, S7_ARRAY.thickness], radius: 0.005, lod: ctx.lod })
    })
  },
}))

/**
 * Сторона узла батареи (−1 — местная −X, +1 — местная +X), обращённая к носу, когда тыльная сторона
 * батареи смотрит на верхнюю сторону станции (+Y): так батареи стоят на снимке сверху 1985 г. Рабочая
 * сторона — местная +Z; при нулевом угле привода она смотрит по (0, −sin φ, cos φ), φ — азимут. У азимута 90°
 * тыльная сторона смотрит вверх уже при нуле, и передняя кромка — −X. У азимута 270° она смотрит вверх
 * только после поворота на 180° вокруг оси привода; он меняет ±X местами, и передняя кромка — +X.
 */
function forwardEdge(azimuthDeg: number): -1 | 1 {
  const s = Math.sin(azimuthDeg * DEG)
  if (Math.abs(s) < 0.5) throw new Error('Короткая панель стоит только на боковой батарее (азимут 90° или 270°)')
  return s > 0 ? -1 : 1
}

/**
 * Дополнительные панели: признак ленты времени `addon.<батарея>.<n>`; n = 1 — у кромки −X местной
 * системы узла (при нулевом угле привода передняя), n = 2 — у кромки +X (задней). Короткая панель 1985 г.
 * (`S7_ADDON.short`) стоит у кромки, которая обращена к носу, когда тыльная сторона батареи смотрит на
 * верхнюю сторону станции, как на снимке сверху: номер кромки выводится из азимута (`forwardEdge`).
 */
const addons: PartDef[] = ARRAYS.flatMap((a) =>
  ([1, 2] as const).map((n): PartDef => {
    const edge = n === 1 ? -1 : 1
    const short = a.azimuthDeg === S7_ADDON.short.azimuthDeg && edge === forwardEdge(a.azimuthDeg)
    const root = (short ? S7_ADDON.short.rootRadius : S7_ADDON.rootRadius) - S7_ARRAY_ROOT_RADIUS
    const tip = (short ? S7_ADDON.short.tipRadius : S7_ADDON.tipRadius) - S7_ARRAY_ROOT_RADIUS
    const flag = `addon.${a.key}.${n}`
    const side = n === 1 ? { ru: 'у передней кромки', en: 'forward edge' } : { ru: 'у задней кромки', en: 'aft edge' }
    return {
      id: `salyut7.mock.addon.${a.key}.${n}`,
      name: {
        ru: `Дополнительная панель ${a.of.ru}, ${side.ru} (макет)`,
        en: `Add-on panel of the ${a.of.en}, ${side.en} (mock-up)`,
      },
      sources: [
        { dossier: '01-salyut7-exterior', section: '4.2' },
        { dossier: '03-timeline-eva-orlan', section: '2.2' },
      ],
      confidence: 'D',
      fidelity: 'typical',
      mount: `salyut7.array.${a.key}`,
      when: (c) => c.flags.has(flag),
      label: [edge * S7_ADDON_OFFSET, (root + tip) / 2, 0],
      build(out, ctx) {
        const b = out.surface('mock.solar')
        b.withTransform(translation(edge * S7_ADDON_OFFSET, (root + tip) / 2, 0), () => {
          roundedBox(b, { size: [S7_ADDON.width, tip - root, S7_ARRAY.thickness], radius: 0.005, lod: ctx.lod })
        })
      },
    }
  }),
)

export const mockParts: PartDef[] = [hull, ...arrays, ...addons]
