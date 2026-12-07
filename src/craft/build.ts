/**
 * Сборка геометрии аппарата из паспортов деталей.
 *
 * Чистая функция без зависимости от рендерера: на входе описание аппарата, состав комплекса и уровень
 * детализации; на выходе типизированные массивы, слитые по узлам и материалам. Работает в браузере,
 * в фоновом потоке и в Node.
 */

import { Matrix4 } from 'three'
import { rngFor } from '../core/random'
import { MeshBuilder, type MeshData } from '../kit/mesh'
import type { Lod } from '../kit/tess'
import type { MaterialId } from '../materials/ids'
import {
  LOD_FEATURE_SIZE,
  type BuildContext,
  type Collider,
  type ComplexConfig,
  type CraftDef,
  type GrabSegment,
  type PartDef,
  type PartOutput,
} from './part'

export interface BuiltSurface {
  mount: string
  material: MaterialId
  mesh: MeshData
  /** Для каждой вершины — номер детали в `BuiltCraft.parts`. */
  partIndex: Uint16Array
}

export interface BuiltInstances {
  mount: string
  prototype: string
  /** Матрицы экземпляров подряд, по 16 чисел, в системе узла. */
  matrices: Float32Array
  /** Для каждого экземпляра — номер детали в `BuiltCraft.parts`. */
  partIndex: Uint16Array
}

export interface BuiltGrab {
  part: number
  mount: string
  segment: GrabSegment
}

export interface BuiltCollider {
  part: number
  mount: string
  collider: Collider
}

export interface BuiltCraft {
  craft: string
  lod: Lod
  /** Идентификаторы построенных деталей; номер в этом списке записан в вершинах. */
  parts: string[]
  surfaces: BuiltSurface[]
  instances: BuiltInstances[]
  grabs: BuiltGrab[]
  colliders: BuiltCollider[]
  triangles: number
  vertices: number
}

interface SurfaceAccumulator {
  mount: string
  material: MaterialId
  builder: MeshBuilder
  /** Отрезки вершин, записанные каждой деталью: [номер детали, начало, конец). */
  ranges: [number, number, number][]
}

interface InstanceAccumulator {
  mount: string
  prototype: string
  matrices: number[]
  parts: number[]
}

export interface BuildOptions {
  /** Строить только детали, для которых функция вернула true (например, детали одного участка). */
  filter?: (part: PartDef) => boolean
}

/** Строит геометрию аппарата на заданном уровне детализации. */
export function buildCraft(craft: CraftDef, config: ComplexConfig, lod: Lod, options: BuildOptions = {}): BuiltCraft {
  const surfaces = new Map<string, SurfaceAccumulator>()
  const instances = new Map<string, InstanceAccumulator>()
  const grabs: BuiltGrab[] = []
  const colliders: BuiltCollider[] = []
  const parts: string[] = []
  const minFeature = LOD_FEATURE_SIZE[lod]

  for (const part of craft.parts) {
    if (part.when && !part.when(config)) continue
    if (options.filter && !options.filter(part)) continue
    const index = parts.length
    if (index > 0xffff) throw new Error(`Слишком много деталей в аппарате ${craft.id}: больше 65536`)
    parts.push(part.id)

    // Для каждой поверхности, которой коснулась деталь, запоминается число вершин до начала её работы.
    const touched = new Map<SurfaceAccumulator, number>()
    const out: PartOutput = {
      surface(material) {
        const key = `${part.mount}\u0000${material}`
        let acc = surfaces.get(key)
        if (!acc) {
          acc = { mount: part.mount, material, builder: new MeshBuilder(), ranges: [] }
          surfaces.set(key, acc)
        }
        if (!touched.has(acc)) touched.set(acc, acc.builder.vertexCount)
        return acc.builder
      },
      instance(prototype, matrix: Matrix4) {
        const key = `${part.mount}\u0000${prototype}`
        let acc = instances.get(key)
        if (!acc) {
          acc = { mount: part.mount, prototype, matrices: [], parts: [] }
          instances.set(key, acc)
        }
        for (let i = 0; i < 16; i++) acc.matrices.push(matrix.elements[i]!)
        acc.parts.push(index)
      },
      grab(segment) {
        grabs.push({ part: index, mount: part.mount, segment })
      },
      collider(collider) {
        colliders.push({ part: index, mount: part.mount, collider })
      },
    }
    const ctx: BuildContext = {
      lod,
      config,
      rng: (salt = 0) => rngFor(part.id, salt),
      detail: (size) => size >= minFeature,
    }
    part.build(out, ctx)
    for (const [acc, start] of touched) {
      const end = acc.builder.vertexCount
      if (end > start) acc.ranges.push([index, start, end])
    }
  }

  const built: BuiltCraft = { craft: craft.id, lod, parts, surfaces: [], instances: [], grabs, colliders, triangles: 0, vertices: 0 }
  for (const acc of surfaces.values()) {
    if (acc.builder.triangleCount === 0) continue
    const mesh = acc.builder.build()
    const partIndex = new Uint16Array(mesh.positions.length / 3)
    for (const [index, start, end] of acc.ranges) partIndex.fill(index, start, end)
    built.surfaces.push({ mount: acc.mount, material: acc.material, mesh, partIndex })
    built.triangles += mesh.indices.length / 3
    built.vertices += partIndex.length
  }
  for (const acc of instances.values()) {
    built.instances.push({
      mount: acc.mount,
      prototype: acc.prototype,
      matrices: new Float32Array(acc.matrices),
      partIndex: new Uint16Array(acc.parts),
    })
  }
  return built
}

/** Габариты всей построенной геометрии узла (без экземпляров), в системе узла. */
export function builtBounds(built: BuiltCraft, mount?: string): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const s of built.surfaces) {
    if (mount !== undefined && s.mount !== mount) continue
    const p = s.mesh.positions
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = p[i + k]!
        if (v < min[k]!) min[k] = v
        if (v > max[k]!) max[k] = v
      }
    }
  }
  return { min, max }
}
