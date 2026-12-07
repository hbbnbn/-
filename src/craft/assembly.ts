/**
 * Аппарат в сцене: дерево узлов three.js, наполненное геометрией, построенной из паспортов деталей.
 *
 * Корневой объект имеет локальные оси связанной системы аппарата. Геометрию можно заменить
 * (другой уровень детализации, другой состав) без пересоздания узлов и без потери положений шарниров.
 */

import {
  BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Object3D,
} from 'three'
import { toBufferGeometry } from '../kit/toThree'
import { getMaterial } from '../materials/library'
import type { BuiltCraft } from './build'
import { LOD_FEATURE_SIZE, type CraftDef, type MountDef } from './part'
import { getPrototype } from './prototypes'

const _axis = new Vector3()
const _q = new Quaternion()
const _joint = new Matrix4()

export class CraftView {
  /** Корень аппарата; локальные оси — связанная система. */
  readonly root = new Group()
  /** Номер детали в построенной геометрии → идентификатор. */
  partIds: string[] = []
  triangles = 0

  private readonly groups = new Map<string, Group>()
  private readonly defs = new Map<string, MountDef>()
  private readonly jointValues = new Map<string, number>()
  private readonly owned: Object3D[] = []
  private readonly prototypeGeometry = new Map<string, BufferGeometry>()

  constructor(readonly craft: CraftDef) {
    this.root.name = craft.id
    for (const mount of craft.mounts) {
      const group = new Group()
      group.name = mount.id
      group.matrixAutoUpdate = false
      group.matrix.copy(mount.matrix)
      this.groups.set(mount.id, group)
      this.defs.set(mount.id, mount)
    }
    for (const mount of craft.mounts) {
      const group = this.groups.get(mount.id)!
      const parent = mount.parent === null ? this.root : this.groups.get(mount.parent)
      if (!parent) throw new Error(`Узел ${mount.id}: нет родителя ${String(mount.parent)}`)
      parent.add(group)
    }
  }

  /** Объект three.js узла (для привязки камер, огней, дочерних аппаратов). */
  mount(id: string): Group {
    const group = this.groups.get(id)
    if (!group) throw new Error(`Нет узла ${id}`)
    return group
  }

  /** Текущее значение шарнира: угол в радианах для петли, смещение в метрах для ползуна. */
  joint(id: string): number {
    return this.jointValues.get(id) ?? 0
  }

  /** Устанавливает значение шарнира с ограничением по пределам из описания узла. */
  setJoint(id: string, value: number): void {
    const def = this.defs.get(id)
    const group = this.groups.get(id)
    if (!def || !group) throw new Error(`Нет узла ${id}`)
    const joint = def.joint
    if (joint.kind === 'fixed') return
    const clamped = Math.min(joint.max, Math.max(joint.min, value))
    if (this.jointValues.get(id) === clamped) return
    this.jointValues.set(id, clamped)
    _axis.fromArray(joint.axis).normalize()
    if (joint.kind === 'hinge') _joint.makeRotationFromQuaternion(_q.setFromAxisAngle(_axis, clamped))
    else _joint.makeTranslation(_axis.x * clamped, _axis.y * clamped, _axis.z * clamped)
    group.matrix.multiplyMatrices(def.matrix, _joint)
    group.matrixWorldNeedsUpdate = true
  }

  /** Заменяет геометрию аппарата построенной. */
  setBuilt(built: BuiltCraft): void {
    this.clear()
    this.partIds = built.parts
    this.triangles = built.triangles

    for (const surface of built.surfaces) {
      const geometry = toBufferGeometry(surface.mesh)
      geometry.setAttribute('partIndex', new BufferAttribute(new Float32Array(surface.partIndex), 1))
      const mesh = new Mesh(geometry, getMaterial(surface.material))
      mesh.name = `${surface.mount}:${surface.material}`
      mesh.castShadow = true
      mesh.receiveShadow = true
      this.mount(surface.mount).add(mesh)
      this.owned.push(mesh)
    }

    const minFeature = LOD_FEATURE_SIZE[built.lod]
    for (const batch of built.instances) {
      const prototype = getPrototype(batch.prototype)
      if (prototype.size < minFeature) continue
      const key = `${batch.prototype}@${built.lod}`
      let geometry = this.prototypeGeometry.get(key)
      if (!geometry) {
        geometry = toBufferGeometry(prototype.build(built.lod))
        this.prototypeGeometry.set(key, geometry)
      }
      const count = batch.partIndex.length
      // Геометрия прототипа общая, а атрибут с номером детали у каждого пакета свой.
      const own = geometry.clone()
      own.setAttribute('partIndex', new InstancedBufferAttribute(new Float32Array(batch.partIndex), 1))
      const mesh = new InstancedMesh(own, getMaterial(prototype.material), count)
      mesh.name = `${batch.mount}:${batch.prototype}`
      mesh.instanceMatrix.array.set(batch.matrices)
      mesh.instanceMatrix.needsUpdate = true
      mesh.castShadow = prototype.size >= 0.01
      mesh.receiveShadow = true
      mesh.computeBoundingSphere()
      this.mount(batch.mount).add(mesh)
      this.owned.push(mesh)
      this.triangles += ((geometry.index?.count ?? 0) / 3) * count
    }
  }

  private clear(): void {
    for (const object of this.owned) {
      object.removeFromParent()
      const mesh = object as Mesh
      mesh.geometry.dispose()
    }
    this.owned.length = 0
  }

  dispose(): void {
    this.clear()
    for (const geometry of this.prototypeGeometry.values()) geometry.dispose()
    this.prototypeGeometry.clear()
    this.root.removeFromParent()
  }
}
