/**
 * Прототипы повторяющейся мелочи: болты, заклёпки, разъёмы и подобное.
 *
 * Деталь не строит каждую такую вещь заново, а ставит экземпляр прототипа (PartOutput.instance).
 * На видеокарте все экземпляры одного прототипа рисуются одним вызовом.
 *
 * Прототип строится в своей системе: начало на посадочной поверхности, ось Y — наружу от неё.
 */

import type { MeshData } from '../kit/mesh'
import type { Lod } from '../kit/tess'
import type { MaterialId } from '../materials/ids'

export interface PrototypeDef {
  /** Ключ вида `bolt.m6.hex`. */
  key: string
  material: MaterialId
  /** Характерный размер, м: экземпляры мельче порога уровня детализации не рисуются. */
  size: number
  build(lod: Lod): MeshData
}

const registry = new Map<string, PrototypeDef>()

export function registerPrototype(def: PrototypeDef): void {
  if (registry.has(def.key)) throw new Error(`Прототип ${def.key} уже зарегистрирован`)
  registry.set(def.key, def)
}

export function getPrototype(key: string): PrototypeDef {
  const def = registry.get(key)
  if (!def) throw new Error(`Нет прототипа ${key}`)
  return def
}

export function hasPrototype(key: string): boolean {
  return registry.has(key)
}

export function allPrototypes(): PrototypeDef[] {
  return [...registry.values()]
}
