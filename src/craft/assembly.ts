/**
 * Аппарат в сцене: дерево узлов three.js, наполненное геометрией, построенной из паспортов деталей.
 *
 * Корневой объект имеет локальные оси связанной системы аппарата. Геометрию можно заменить
 * (другой уровень детализации, другой состав) без пересоздания узлов и без потери положений шарниров.
 */

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  type Object3D,
} from 'three'
import { toBufferGeometry } from '../kit/toThree'
import { getMaterial } from '../materials/library'
import { makePickable, releasePickable } from '../render/picker'
import type { BuiltCraft } from './build'
import { LOD_FEATURE_SIZE, type CraftDef, type MountDef, type PartDef } from './part'
import { getPrototype } from './prototypes'

const _axis = new Vector3()
const _q = new Quaternion()
const _joint = new Matrix4()

/** Подсветка выбранной детали: прибавляется к изображению, не зависит от освещения и экспозиции. */
const highlightMaterial = new MeshBasicMaterial({
  color: new Color(0.55, 0.3, 0.06),
  blending: AdditiveBlending,
  transparent: true,
  depthWrite: false,
  toneMapped: false,
})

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
  private readonly partDefs = new Map<string, PartDef>()
  private readonly highlights: Mesh[] = []

  constructor(readonly craft: CraftDef) {
    this.root.name = craft.id
    for (const part of craft.parts) this.partDefs.set(part.id, part)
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

  /** Паспорт детали по её номеру в построенной геометрии (номер приходит из выбора указателем). */
  partAt(index: number): PartDef | null {
    const id = this.partIds[index]
    return id === undefined ? null : (this.partDefs.get(id) ?? null)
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
      this.adopt(mesh, surface.mount)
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
      this.adopt(mesh, batch.mount)
      this.triangles += ((geometry.index?.count ?? 0) / 3) * count
    }
  }

  /**
   * Подсвечивает деталь с данным номером (null — снять подсветку). Поверх детали рисуется её же
   * геометрия полупрозрачным слоем: общие с оригиналом буферы вершин, свой список треугольников.
   */
  highlight(index: number | null): void {
    for (const mesh of this.highlights) {
      mesh.removeFromParent()
      // Буферы вершин принадлежат оригиналу; освобождаем только собственную оболочку геометрии.
      if (!(mesh instanceof InstancedMesh)) mesh.geometry.dispose()
    }
    this.highlights.length = 0
    if (index === null) return

    for (const object of this.owned) {
      const source = object as Mesh
      const partIndex = source.geometry.getAttribute('partIndex')
      let overlay: Mesh | null = null
      if (source instanceof InstancedMesh) {
        const picked: number[] = []
        for (let i = 0; i < source.count; i++) if (partIndex.getX(i) === index) picked.push(i)
        if (picked.length === 0) continue
        const instanced = new InstancedMesh(source.geometry, highlightMaterial, picked.length)
        picked.forEach((from, to) => {
          source.getMatrixAt(from, _joint)
          instanced.setMatrixAt(to, _joint)
        })
        instanced.instanceMatrix.needsUpdate = true
        instanced.computeBoundingSphere()
        overlay = instanced
      } else {
        const all = source.geometry.index
        if (!all) continue
        const kept: number[] = []
        for (let i = 0; i < all.count; i += 3) {
          const a = all.getX(i)
          if (partIndex.getX(a) === index) kept.push(a, all.getX(i + 1), all.getX(i + 2))
        }
        if (kept.length === 0) continue
        const geometry = new BufferGeometry()
        geometry.setAttribute('position', source.geometry.getAttribute('position'))
        geometry.setIndex(kept)
        geometry.boundingSphere = source.geometry.boundingSphere
        overlay = new Mesh(geometry, highlightMaterial)
      }
      overlay.renderOrder = 10
      source.parent?.add(overlay)
      this.highlights.push(overlay)
    }
  }

  private adopt(mesh: Mesh, mount: string): void {
    mesh.userData.craftView = this
    makePickable(mesh)
    this.mount(mount).add(mesh)
    this.owned.push(mesh)
  }

  private clear(): void {
    this.highlight(null)
    for (const object of this.owned) {
      releasePickable(object)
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
