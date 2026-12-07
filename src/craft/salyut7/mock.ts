/**
 * ВРЕМЕННЫЙ габаритный макет станции (этап M0), оформленный как настоящие детали с паспортами:
 * на нём проверяется весь путь от паспорта до сцены. Размеры предварительные (общеизвестные
 * округлённые значения) и заменяются таблицей досье 01; макет не является источником чисел.
 */

import { lathe, outline, roundedBox } from '../../kit'
import { azimuthRotation, compose, translation } from '../place'
import type { MountDef, PartDef } from '../part'

/** Предварительные размеры, м. */
export const MOCK = {
  dockingRadius: 0.675,
  transferRadius: 1.0,
  smallRadius: 1.45,
  largeRadius: 2.075,
  /** Координаты X характерных сечений. */
  x: {
    frontPlane: 0,
    transferStart: 0.45,
    transferEnd: 3.0,
    smallStart: 3.4,
    smallEnd: 6.9,
    largeStart: 8.1,
    largeEnd: 13.8,
    aftPlane: 14.4,
  },
  /** Продольная координата оси поворота солнечных батарей. */
  arrayX: 5.3,
  arrayLength: 6.9,
  arrayWidth: 2.9,
  /** Зазор между корпусом и корнем панели. */
  arrayGap: 0.25,
} as const

const ARRAYS = [
  { key: 'dorsal', azimuthDeg: 0, ru: 'Солнечная батарея, верхняя (макет)', en: 'Solar array, dorsal (mock-up)' },
  { key: 'starboard', azimuthDeg: 90, ru: 'Солнечная батарея, боковая (макет)', en: 'Solar array, side (mock-up)' },
  { key: 'port', azimuthDeg: 270, ru: 'Солнечная батарея, боковая (макет)', en: 'Solar array, side (mock-up)' },
] as const

/** Узлы приводов батарей: местная ось Y — вдоль панели от корпуса, она же ось поворота. */
export const mockMounts: MountDef[] = ARRAYS.map((a) => ({
  id: `salyut7.array.${a.key}`,
  parent: 'salyut7.hull',
  matrix: compose(azimuthRotation(a.azimuthDeg), translation(MOCK.arrayX, MOCK.smallRadius + MOCK.arrayGap, 0)),
  joint: { kind: 'hinge', axis: [0, 1, 0], min: -Math.PI, max: Math.PI },
  name: { ru: a.ru, en: a.en },
}))

const hull: PartDef = {
  id: 'salyut7.mock.hull',
  name: { ru: 'Корпус станции (габаритный макет)', en: 'Station hull (dimensional mock-up)' },
  sources: [],
  confidence: 'D',
  fidelity: 'typical',
  mount: 'salyut7.hull',
  label: [8, 2.2, 0],
  bounds: [0, -2.1, -2.1, 14.4, 2.1, 2.1],
  build(out, ctx) {
    const d = MOCK
    lathe(
      out.surface('mock.hull'),
      outline(
        [
          { x: d.x.frontPlane, y: 0 },
          { x: d.x.frontPlane, y: d.dockingRadius, fillet: 0.02 },
          { x: d.x.transferStart, y: d.dockingRadius },
          { x: d.x.transferStart + 0.35, y: d.transferRadius, fillet: 0.05 },
          { x: d.x.transferEnd, y: d.transferRadius, fillet: 0.05 },
          { x: d.x.smallStart, y: d.smallRadius, fillet: 0.05 },
          { x: d.x.smallEnd, y: d.smallRadius, fillet: 0.08 },
          { x: d.x.largeStart, y: d.largeRadius, fillet: 0.08 },
          { x: d.x.largeEnd, y: d.largeRadius, fillet: 0.05 },
          { x: d.x.largeEnd + 0.15, y: d.dockingRadius + 0.2 },
          { x: d.x.aftPlane - 0.3, y: d.dockingRadius },
          { x: d.x.aftPlane, y: d.dockingRadius, fillet: 0.02 },
          { x: d.x.aftPlane, y: 0 },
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
  sources: [],
  confidence: 'D',
  fidelity: 'typical',
  mount: `salyut7.array.${a.key}`,
  label: [0, MOCK.arrayLength / 2, 0],
  build(out, ctx) {
    // Панель лежит в плоскости XY узла: длина вдоль Y, рабочая сторона смотрит по +Z.
    const b = out.surface('mock.solar')
    b.withTransform(translation(0, MOCK.arrayLength / 2, 0), () => {
      roundedBox(b, { size: [MOCK.arrayWidth, MOCK.arrayLength, 0.03], radius: 0.005, lod: ctx.lod })
    })
  },
}))

export const mockParts: PartDef[] = [hull, ...arrays]
