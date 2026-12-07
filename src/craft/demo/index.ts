/**
 * Витрина набора моделирования — служебный «аппарат» из образцов всех генераторов набора.
 *
 * Нужна, чтобы каждую возможность набора можно было увидеть глазами и снять контрольным кадром:
 * `?craft=kitdemo&sky=studio&fit=1` (всё сразу) или `&only=demo.shell` (одна группа). Группы:
 * shell, paths, plates, hardware и recipes (рецепты из docs/kit.md). Образцы каждой группы стоят
 * в своей полосе вдоль оси Z, чтобы группы не пересекались.
 */

import { Matrix4 } from 'three'
import type { CraftDef, MountDef } from '../part'
import { parts as hardware } from './hardware'
import { parts as paths } from './paths'
import { parts as plates } from './plates'
import { mounts as recipeMounts, parts as recipes } from './recipes'
import { parts as shell } from './shell'

/** Узлы групп: каждая группа строит образцы вокруг начала своего узла, вдоль оси X с шагом по своему усмотрению. */
const GROUPS = ['shell', 'paths', 'plates', 'hardware', 'recipes'] as const

const mounts: MountDef[] = [
  { id: 'demo.root', parent: null, matrix: new Matrix4(), joint: { kind: 'fixed' } },
  ...GROUPS.map(
    (g, i): MountDef => ({
      id: `demo.${g}`,
      parent: 'demo.root',
      matrix: new Matrix4().makeTranslation(0, 0, i * 4),
      joint: { kind: 'fixed' },
    }),
  ),
  ...recipeMounts,
]

/** Аппарат-витрина: открывается адресом ?craft=kitdemo. */
export const kitdemo: CraftDef = {
  id: 'kitdemo',
  name: { ru: 'Витрина набора моделирования', en: 'Modelling kit gallery' },
  mounts,
  parts: [...shell, ...paths, ...plates, ...hardware, ...recipes],
}
