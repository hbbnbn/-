/**
 * Сетка в типизированных массивах и её построитель.
 *
 * Генераторы геометрии — чистые функции, которые пишут в MeshBuilder. Они не зависят от браузера
 * и одинаково работают в фоновом потоке и в Node (в тестах размеров).
 *
 * Соглашения:
 *  - единицы — метры;
 *  - обход треугольников против часовой стрелки, если смотреть снаружи; нормали наружу;
 *  - развёртка (uv) в метрах: текстуры материалов накладываются в реальном масштабе.
 */
import { Matrix3, Matrix4, Vector3 } from 'three'

/** Готовая сетка: плоские массивы вершин и треугольники (обход против часовой стрелки при взгляде снаружи). */
export interface MeshData {
  /** Координаты вершин x, y, z подряд, м. */
  positions: Float32Array
  /** Единичные нормали вершин. */
  normals: Float32Array
  /** Развёртка u, v подряд, м. */
  uvs: Float32Array
  /** Тройки номеров вершин. */
  indices: Uint32Array
}

class GrowableF32 {
  data = new Float32Array(3072)
  length = 0
  reserve(extra: number): void {
    const need = this.length + extra
    if (need <= this.data.length) return
    let capacity = this.data.length * 2
    while (capacity < need) capacity *= 2
    const next = new Float32Array(capacity)
    next.set(this.data.subarray(0, this.length))
    this.data = next
  }
  trimmed(): Float32Array {
    return this.data.slice(0, this.length)
  }
}

class GrowableU32 {
  data = new Uint32Array(4096)
  length = 0
  reserve(extra: number): void {
    const need = this.length + extra
    if (need <= this.data.length) return
    let capacity = this.data.length * 2
    while (capacity < need) capacity *= 2
    const next = new Uint32Array(capacity)
    next.set(this.data.subarray(0, this.length))
    this.data = next
  }
  trimmed(): Uint32Array {
    return this.data.slice(0, this.length)
  }
}

const tmpV = new Vector3()

/**
 * Построитель сетки: вершины с нормалями и развёрткой, треугольники и четырёхугольники, вложенные
 * преобразования withTransform (зеркальное преобразование само меняет обход), вставка готовых сеток.
 */
export class MeshBuilder {
  private readonly pos = new GrowableF32()
  private readonly nrm = new GrowableF32()
  private readonly tex = new GrowableF32()
  private readonly idx = new GrowableU32()

  private matrix: Matrix4 | null = null
  private readonly normalMatrix = new Matrix3()
  private flipWinding = false
  private readonly stack: { matrix: Matrix4 | null; flip: boolean }[] = []

  get vertexCount(): number {
    return this.pos.length / 3
  }

  get triangleCount(): number {
    return this.idx.length / 3
  }

  /** Добавить вершину; возвращает её индекс. Текущее преобразование применяется к положению и нормали. */
  vertex(px: number, py: number, pz: number, nx: number, ny: number, nz: number, u: number, v: number): number {
    const index = this.pos.length / 3
    this.pos.reserve(3)
    this.nrm.reserve(3)
    this.tex.reserve(2)
    if (this.matrix) {
      tmpV.set(px, py, pz).applyMatrix4(this.matrix)
      px = tmpV.x
      py = tmpV.y
      pz = tmpV.z
      tmpV.set(nx, ny, nz).applyMatrix3(this.normalMatrix).normalize()
      nx = tmpV.x
      ny = tmpV.y
      nz = tmpV.z
    }
    const p = this.pos.data
    p[this.pos.length++] = px
    p[this.pos.length++] = py
    p[this.pos.length++] = pz
    const n = this.nrm.data
    n[this.nrm.length++] = nx
    n[this.nrm.length++] = ny
    n[this.nrm.length++] = nz
    const t = this.tex.data
    t[this.tex.length++] = u
    t[this.tex.length++] = v
    return index
  }

  /** Треугольник; порядок вершин — против часовой стрелки при взгляде снаружи. */
  tri(a: number, b: number, c: number): void {
    this.idx.reserve(3)
    const d = this.idx.data
    d[this.idx.length++] = a
    if (this.flipWinding) {
      d[this.idx.length++] = c
      d[this.idx.length++] = b
    } else {
      d[this.idx.length++] = b
      d[this.idx.length++] = c
    }
  }

  /** Четырёхугольник a-b-c-d (обход против часовой стрелки при взгляде снаружи). */
  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c)
    this.tri(a, c, d)
  }

  /**
   * Выполнить fn с дополнительным преобразованием. Преобразования вкладываются.
   * Зеркальные преобразования (отрицательный определитель) автоматически меняют обход треугольников.
   */
  withTransform(m: Matrix4, fn: () => void): this {
    this.stack.push({ matrix: this.matrix, flip: this.flipWinding })
    const combined = this.matrix ? this.matrix.clone().multiply(m) : m.clone()
    this.matrix = combined
    this.normalMatrix.getNormalMatrix(combined)
    this.flipWinding = combined.determinant() < 0
    try {
      fn()
    } finally {
      const prev = this.stack.pop()!
      this.matrix = prev.matrix
      this.flipWinding = prev.flip
      if (this.matrix) this.normalMatrix.getNormalMatrix(this.matrix)
    }
    return this
  }

  /** Добавить готовую сетку, при необходимости преобразовав её. */
  append(mesh: MeshData, m?: Matrix4): this {
    const run = () => {
      const base = this.vertexCount
      const count = mesh.positions.length / 3
      for (let i = 0; i < count; i++) {
        this.vertex(
          mesh.positions[i * 3]!,
          mesh.positions[i * 3 + 1]!,
          mesh.positions[i * 3 + 2]!,
          mesh.normals[i * 3]!,
          mesh.normals[i * 3 + 1]!,
          mesh.normals[i * 3 + 2]!,
          mesh.uvs[i * 2]!,
          mesh.uvs[i * 2 + 1]!,
        )
      }
      for (let i = 0; i < mesh.indices.length; i += 3) {
        this.tri(base + mesh.indices[i]!, base + mesh.indices[i + 1]!, base + mesh.indices[i + 2]!)
      }
    }
    if (m) this.withTransform(m, run)
    else run()
    return this
  }

  build(): MeshData {
    return {
      positions: this.pos.trimmed(),
      normals: this.nrm.trimmed(),
      uvs: this.tex.trimmed(),
      indices: this.idx.trimmed(),
    }
  }
}

/** Построить сетку функцией, которая пишет в построитель. */
export function buildMesh(fn: (b: MeshBuilder) => void): MeshData {
  const b = new MeshBuilder()
  fn(b)
  return b.build()
}

/** Копия сетки, преобразованная матрицей m (нормали — обратной транспонированной). */
export function transformMesh(mesh: MeshData, m: Matrix4): MeshData {
  return new MeshBuilder().append(mesh, m).build()
}

/** Объединить сетки в одну. */
export function mergeMeshes(meshes: readonly MeshData[]): MeshData {
  const b = new MeshBuilder()
  for (const mesh of meshes) b.append(mesh)
  return b.build()
}

/** Габарит сетки. */
export interface Bounds {
  /** Наименьшие координаты, м. */
  min: Vector3
  /** Наибольшие координаты, м. */
  max: Vector3
  /** Размер по осям, м. */
  size: Vector3
  /** Центр габарита, м. */
  center: Vector3
}

/** Габарит сетки: наименьшая и наибольшая точки, размер и центр. */
export function meshBounds(mesh: MeshData): Bounds {
  const min = new Vector3(Infinity, Infinity, Infinity)
  const max = new Vector3(-Infinity, -Infinity, -Infinity)
  const p = mesh.positions
  for (let i = 0; i < p.length; i += 3) {
    min.x = Math.min(min.x, p[i]!)
    min.y = Math.min(min.y, p[i + 1]!)
    min.z = Math.min(min.z, p[i + 2]!)
    max.x = Math.max(max.x, p[i]!)
    max.y = Math.max(max.y, p[i + 1]!)
    max.z = Math.max(max.z, p[i + 2]!)
  }
  return { min, max, size: max.clone().sub(min), center: max.clone().add(min).multiplyScalar(0.5) }
}

/** Отчёт analyzeMesh(): число вершин и треугольников, брак сетки, объём и площадь. */
export interface MeshReport {
  /** Число вершин. */
  vertexCount: number
  /** Число треугольников. */
  triangleCount: number
  /** Треугольники нулевой площади. */
  degenerateTriangles: number
  /** Треугольники, у которых геометрическая нормаль смотрит против вершинных. */
  flippedTriangles: number
  /** Наибольшее отклонение длины нормали от единицы. */
  maxNormalLengthError: number
  /** Рёбра, принадлежащие ровно одному треугольнику (после склейки совпадающих вершин). */
  openEdges: number
  /** Рёбра, принадлежащие более чем двум треугольникам. */
  nonManifoldEdges: number
  /** Площадь поверхности, м². */
  area: number
  /** Объём со знаком, м³ (положителен для замкнутой сетки с нормалями наружу). */
  volume: number
}

/** Проверка сетки: используется в тестах генераторов. */
export function analyzeMesh(mesh: MeshData, weldTolerance = 1e-6): MeshReport {
  const p = mesh.positions
  const n = mesh.normals
  const idx = mesh.indices
  const vertexCount = p.length / 3

  let maxNormalLengthError = 0
  for (let i = 0; i < n.length; i += 3) {
    const len = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!)
    maxNormalLengthError = Math.max(maxNormalLengthError, Math.abs(len - 1))
  }

  // Склейка совпадающих по положению вершин.
  const weld = new Uint32Array(vertexCount)
  const seen = new Map<string, number>()
  const inv = 1 / weldTolerance
  for (let i = 0; i < vertexCount; i++) {
    const key = `${Math.round(p[i * 3]! * inv)},${Math.round(p[i * 3 + 1]! * inv)},${Math.round(p[i * 3 + 2]! * inv)}`
    let id = seen.get(key)
    if (id === undefined) {
      id = seen.size
      seen.set(key, id)
    }
    weld[i] = id
  }

  const edges = new Map<number, number>()
  const weldedCount = seen.size
  const addEdge = (a: number, b: number) => {
    const lo = Math.min(a, b)
    const hi = Math.max(a, b)
    const key = lo * weldedCount + hi
    edges.set(key, (edges.get(key) ?? 0) + 1)
  }

  let degenerateTriangles = 0
  let flippedTriangles = 0
  let area = 0
  let volume = 0
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  const ab = new Vector3()
  const ac = new Vector3()
  const face = new Vector3()
  const avg = new Vector3()
  for (let t = 0; t < idx.length; t += 3) {
    const ia = idx[t]!
    const ib = idx[t + 1]!
    const ic = idx[t + 2]!
    a.fromArray(p, ia * 3)
    b.fromArray(p, ib * 3)
    c.fromArray(p, ic * 3)
    face.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a))
    const doubleArea = face.length()
    if (doubleArea < 1e-14 || weld[ia] === weld[ib] || weld[ib] === weld[ic] || weld[ia] === weld[ic]) {
      degenerateTriangles++
      continue
    }
    area += doubleArea / 2
    volume += a.dot(face) / 6
    avg.set(n[ia * 3]! + n[ib * 3]! + n[ic * 3]!, n[ia * 3 + 1]! + n[ib * 3 + 1]! + n[ic * 3 + 1]!, n[ia * 3 + 2]! + n[ib * 3 + 2]! + n[ic * 3 + 2]!)
    if (face.dot(avg) <= 0) flippedTriangles++
    addEdge(weld[ia]!, weld[ib]!)
    addEdge(weld[ib]!, weld[ic]!)
    addEdge(weld[ic]!, weld[ia]!)
  }

  let openEdges = 0
  let nonManifoldEdges = 0
  for (const count of edges.values()) {
    if (count === 1) openEdges++
    else if (count > 2) nonManifoldEdges++
  }

  return {
    vertexCount,
    triangleCount: idx.length / 3,
    degenerateTriangles,
    flippedTriangles,
    maxNormalLengthError,
    openEdges,
    nonManifoldEdges,
    area,
    volume,
  }
}
