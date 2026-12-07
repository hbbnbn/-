/**
 * Библиотека материалов: по идентификатору возвращает материал three.js.
 *
 * Только для стороны рендера (браузер). Материалы создаются по требованию и переиспользуются.
 * Полный каталог (ткань теплоизоляции, плёнка, эмали, металлы, солнечные элементы, стекло…)
 * появляется на этапе M1 по досье 07 и 08; пока здесь материалы габаритных макетов.
 */

import { MeshStandardNodeMaterial, type Material } from 'three/webgpu'
import type { MaterialId } from './ids'

type Factory = () => Material

const factories: Record<MaterialId, Factory> = {
  'mock.hull': () => new MeshStandardNodeMaterial({ color: 0xb9b6ad, roughness: 0.75, metalness: 0 }),
  'mock.solar': () => new MeshStandardNodeMaterial({ color: 0x14203a, roughness: 0.25, metalness: 0.1 }),
  'mock.metal': () => new MeshStandardNodeMaterial({ color: 0x9a9da3, roughness: 0.4, metalness: 1 }),
  'mock.dark': () => new MeshStandardNodeMaterial({ color: 0x1b1c1e, roughness: 0.6, metalness: 0 }),
}

const cache = new Map<MaterialId, Material>()

export function getMaterial(id: MaterialId): Material {
  let material = cache.get(id)
  if (!material) {
    material = factories[id]()
    material.name = id
    cache.set(id, material)
  }
  return material
}

export function disposeMaterials(): void {
  for (const material of cache.values()) material.dispose()
  cache.clear()
}
