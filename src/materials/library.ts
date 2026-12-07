/**
 * Библиотека материалов: по идентификатору из каталога возвращает материал three.js.
 *
 * Только для стороны рендера (браузер). Материалы создаются по требованию и переиспользуются.
 * Сейчас каждый материал — простое физически корректное покрытие с параметрами из каталога;
 * рецепты по родам (стежка и складки ткани ЭВТИ, сетка солнечных элементов, стекло с
 * отражением) добавляются по досье 07 и 08.
 */

import { Color, MeshPhysicalNodeMaterial, type Material } from 'three/webgpu'
import { exposureFromEv100 } from '../render/exposure'
import { type MaterialId, type MaterialSpec, materialSpec } from './ids'

/**
 * Экспозиция, под которую пересчитываются светящиеся материалы: освещение сцены уже умножено на
 * экспозицию кадра, поэтому и собственное свечение должно быть в тех же единицах.
 */
let exposure = exposureFromEv100(14.7)

const cache = new Map<MaterialId, Material>()
const lights: { material: MeshPhysicalNodeMaterial; spec: MaterialSpec }[] = []

function create(id: MaterialId): Material {
  const spec = materialSpec(id)
  const material = new MeshPhysicalNodeMaterial({ color: spec.color, roughness: spec.roughness, metalness: spec.metalness })
  material.name = id
  switch (spec.kind) {
    case 'glass':
      // Иллюминатор снаружи: тёмная глубина за стеклом и зеркальное отражение на поверхности.
      material.clearcoat = 1
      material.clearcoatRoughness = 0.02
      break
    case 'solar':
      material.clearcoat = 1
      material.clearcoatRoughness = 0.08
      break
    case 'blanket':
    case 'fabric':
      material.sheen = spec.metalness > 0 ? 0 : 0.4
      material.sheenRoughness = 0.6
      break
    case 'light':
      material.emissive = new Color(spec.color)
      material.emissiveIntensity = (spec.luminance ?? 0) * exposure
      lights.push({ material, spec })
      break
    default:
      break
  }
  return material
}

export function getMaterial(id: MaterialId): Material {
  let material = cache.get(id)
  if (!material) {
    material = create(id)
    cache.set(id, material)
  }
  return material
}

/** Сообщает библиотеке экспозицию кадра (множитель из `exposureFromEv100`): от неё зависит видимая яркость огней. */
export function setMaterialExposure(value: number): void {
  if (value === exposure) return
  exposure = value
  for (const { material, spec } of lights) material.emissiveIntensity = (spec.luminance ?? 0) * exposure
}

export function disposeMaterials(): void {
  for (const material of cache.values()) material.dispose()
  cache.clear()
  lights.length = 0
}
