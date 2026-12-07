/**
 * Станция «Салют-7»: дерево узлов и список деталей.
 *
 * Корневой узел `salyut7.hull` — корпус; его система координат — связанная система станции SF:
 * X от плоскости переднего стыковочного узла к корме, Y на «верхнюю» солнечную батарею.
 */

import { Matrix4 } from 'three'
import type { CraftDef } from '../part'
import { mockMounts, mockParts } from './mock'

export const salyut7: CraftDef = {
  id: 'salyut7',
  name: { ru: 'Орбитальная станция «Салют-7»', en: 'Salyut 7 space station' },
  mounts: [{ id: 'salyut7.hull', parent: null, matrix: new Matrix4(), joint: { kind: 'fixed' } }, ...mockMounts],
  parts: [...mockParts],
}

/** Узлы приводов солнечных батарей: ось поворота — местная Y, нормаль рабочей стороны при нулевом угле — местная Z. */
export const SALYUT7_ARRAY_MOUNTS = mockMounts.map((m) => m.id)
