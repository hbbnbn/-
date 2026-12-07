/**
 * ВРЕМЕННЫЙ габаритный макет станции (этап M0), оформленный как настоящие детали с паспортами:
 * на нём проверяется весь путь от паспорта до сцены. Обводы и батареи построены по опорным
 * размерам `dims.ts` (досье 01); подробностей нет. Заменяется настоящей моделью на этапе M2.
 */

import { lathe, outline, roundedBox } from '../../kit'
import { azimuthRotation, compose, translation } from '../place'
import type { MountDef, PartDef, SourceRef } from '../part'
import { S7_ARRAY, S7_ARRAY_ROOT_RADIUS, S7_RADIUS, S7_X } from './dims'

const SOURCES: SourceRef[] = [{ dossier: '01-salyut7-exterior', section: '2.2' }]

const ARRAYS = [
  { key: 'dorsal', azimuthDeg: 0, ru: 'Солнечная батарея, верхняя (макет)', en: 'Solar array, dorsal (mock-up)' },
  // Азимут 90° (+Z) — левый борт для космонавта лицом вперёд и головой к верхней батарее, 270° — правый
  // (досье 03, «Conventions»; решение Р6).
  { key: 'port', azimuthDeg: 90, ru: 'Солнечная батарея, плоскость II, левый борт (макет)', en: 'Solar array, plane II, port (mock-up)' },
  { key: 'starboard', azimuthDeg: 270, ru: 'Солнечная батарея, плоскость IV, правый борт (макет)', en: 'Solar array, plane IV, starboard (mock-up)' },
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

export const mockParts: PartDef[] = [hull, ...arrays]
