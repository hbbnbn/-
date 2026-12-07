/** Переход от сетки набора моделирования к геометрии three.js. */
import { BufferAttribute, BufferGeometry } from 'three'
import type { MeshData } from './mesh'

/** Сетка набора → BufferGeometry three.js (позиции, нормали, развёртка, индексы; габариты посчитаны). */
export function toBufferGeometry(mesh: MeshData): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(mesh.normals, 3))
  geometry.setAttribute('uv', new BufferAttribute(mesh.uvs, 2))
  const vertexCount = mesh.positions.length / 3
  geometry.setIndex(new BufferAttribute(vertexCount > 65535 ? mesh.indices : new Uint16Array(mesh.indices), 1))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}
