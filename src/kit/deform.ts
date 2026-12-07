/**
 * Деформации готовых сеток и служебные измерения.
 *
 * Деформации принимают MeshData и возвращают новую MeshData, не меняя входную. Сетка может
 * содержать совпадающие по положению вершины с разными нормалями или развёрткой (жёсткие рёбра,
 * швы развёртки): функции, которым важна связность, склеивают вершины по положению с допуском.
 *
 * Измерения:
 *   meshArea   — площадь поверхности, м²;
 *   meshVolume — объём со знаком по теореме о дивергенции, м³ (положителен для замкнутой сетки
 *                с нормалями наружу; для незамкнутой — величина без геометрического смысла).
 *
 * Измельчение (сетка остаётся согласованной, без Т-образных стыков):
 *   refineMesh     — деление рёбер пополам по условию на концы ребра;
 *   sliceTriangles — разрез треугольников (троек номеров вершин) по линиям уровня поля; работает
 *                    со своими массивами вершин генератора, так bendMesh режет деталь поперёк изгиба;
 *   splitTriangle  — один шаг деления треугольника по серединам рёбер (общий для refineMesh и bentPlate).
 */
import type { MeshData } from './mesh'
import { type Lod, chordTolerance } from './tess'

const TAU = Math.PI * 2

/** Площадь поверхности сетки, м² (сумма площадей треугольников). */
export function meshArea(mesh: MeshData): number {
  const p = mesh.positions
  const idx = mesh.indices
  let area = 0
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3
    const b = idx[t + 1]! * 3
    const c = idx[t + 2]! * 3
    const abx = p[b]! - p[a]!
    const aby = p[b + 1]! - p[a + 1]!
    const abz = p[b + 2]! - p[a + 2]!
    const acx = p[c]! - p[a]!
    const acy = p[c + 1]! - p[a + 1]!
    const acz = p[c + 2]! - p[a + 2]!
    const cx = aby * acz - abz * acy
    const cy = abz * acx - abx * acz
    const cz = abx * acy - aby * acx
    area += Math.sqrt(cx * cx + cy * cy + cz * cz) / 2
  }
  return area
}

/**
 * Объём со знаком, м³: сумма объёмов тетраэдров «начало координат — треугольник».
 * Для замкнутой сетки с обходом против часовой стрелки снаружи — объём тела.
 */
export function meshVolume(mesh: MeshData): number {
  const p = mesh.positions
  const idx = mesh.indices
  let volume = 0
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3
    const b = idx[t + 1]! * 3
    const c = idx[t + 2]! * 3
    const ax = p[a]!
    const ay = p[a + 1]!
    const az = p[a + 2]!
    const bx = p[b]!
    const by = p[b + 1]!
    const bz = p[b + 2]!
    const cx = p[c]!
    const cy = p[c + 1]!
    const cz = p[c + 2]!
    volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6
  }
  return volume
}

/** Результат weldByPosition(): номер общей вершины для каждой вершины сетки и число общих вершин. */
export interface WeldResult {
  /** Для каждой вершины — номер группы совпадающих по положению вершин. */
  ids: Uint32Array
  /** Число групп. */
  count: number
}

/**
 * Склейка вершин по положению: вершины, координаты которых после округления до `tolerance`
 * совпадают, получают один номер. Открытая адресация в типизированных массивах — без строковых ключей.
 */
export function weldByPosition(positions: Float32Array, tolerance = 1e-6): WeldResult {
  if (!(tolerance > 0)) throw new Error('Допуск склейки вершин должен быть положительным')
  const n = positions.length / 3
  const ids = new Uint32Array(n)
  let size = 16
  while (size < n * 2) size *= 2
  const mask = size - 1
  const slots = new Int32Array(size).fill(-1)
  const qx = new Float64Array(n)
  const qy = new Float64Array(n)
  const qz = new Float64Array(n)
  const reps: number[] = []
  const inv = 1 / tolerance
  for (let i = 0; i < n; i++) {
    const x = Math.round(positions[i * 3]! * inv)
    const y = Math.round(positions[i * 3 + 1]! * inv)
    const z = Math.round(positions[i * 3 + 2]! * inv)
    qx[i] = x
    qy[i] = y
    qz[i] = z
    let h = Math.imul((x % 2147483647) | 0, 0x9e3779b1) ^ Math.imul((y % 2147483647) | 0, 0x85ebca77) ^ Math.imul((z % 2147483647) | 0, 0xc2b2ae3d)
    h ^= h >>> 15
    h = Math.imul(h, 0x2c1b3c6d)
    h ^= h >>> 12
    let slot = h & mask
    for (;;) {
      const owner = slots[slot]!
      if (owner < 0) {
        slots[slot] = i
        ids[i] = reps.length
        reps.push(i)
        break
      }
      if (qx[owner] === x && qy[owner] === y && qz[owner] === z) {
        ids[i] = ids[owner]!
        break
      }
      slot = (slot + 1) & mask
    }
  }
  return { ids, count: reps.length }
}

/** Параметры recomputeNormals(). */
export interface RecomputeNormalsOptions {
  /**
   * Угол между гранями, начиная с которого ребро считается жёстким, рад (по умолчанию 30°).
   * Через жёсткое ребро нормали не сглаживаются: вершина на нём получает разные нормали с каждой стороны.
   */
  creaseAngle?: number
  /** Допуск склейки вершин по положению, м (по умолчанию 1 мкм). */
  weldTolerance?: number
}

/**
 * Пересчитать нормали сетки.
 *
 * Вершины склеиваются по положению; рёбра, на которых угол между гранями больше `creaseAngle`,
 * а также края и неманифолдные рёбра считаются жёсткими. Вокруг каждой склеенной вершины грани
 * собираются в «веера», разделённые жёсткими рёбрами; нормаль веера — сумма нормалей его граней,
 * взвешенных углом при вершине. Сглаживание не переходит через жёсткое ребро, даже если соседние
 * грани по обе стороны от него соединены цепочкой пологих граней в обход.
 *
 * Положение и развёртка вершин сохраняются; вершина, попавшая в несколько вееров, размножается.
 */
export function recomputeNormals(mesh: MeshData, options: RecomputeNormalsOptions = {}): MeshData {
  const crease = options.creaseAngle ?? Math.PI / 6
  if (!(crease >= 0)) throw new Error('Угол жёсткого ребра не может быть отрицательным')
  const cosCrease = Math.cos(Math.min(Math.PI, crease))
  const p = mesh.positions
  const idx = mesh.indices
  const triCount = idx.length / 3
  const { ids: weld, count: weldCount } = weldByPosition(p, options.weldTolerance ?? 1e-6)

  // Нормали граней и углы при вершинах.
  const fn = new Float64Array(triCount * 3)
  const cornerAngle = new Float64Array(triCount * 3)
  for (let t = 0; t < triCount; t++) {
    const ia = idx[t * 3]! * 3
    const ib = idx[t * 3 + 1]! * 3
    const ic = idx[t * 3 + 2]! * 3
    const abx = p[ib]! - p[ia]!
    const aby = p[ib + 1]! - p[ia + 1]!
    const abz = p[ib + 2]! - p[ia + 2]!
    const acx = p[ic]! - p[ia]!
    const acy = p[ic + 1]! - p[ia + 1]!
    const acz = p[ic + 2]! - p[ia + 2]!
    const bcx = p[ic]! - p[ib]!
    const bcy = p[ic + 1]! - p[ib + 1]!
    const bcz = p[ic + 2]! - p[ib + 2]!
    let nx = aby * acz - abz * acy
    let ny = abz * acx - abx * acz
    let nz = abx * acy - aby * acx
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (len > 0) {
      nx /= len
      ny /= len
      nz /= len
    }
    fn[t * 3] = nx
    fn[t * 3 + 1] = ny
    fn[t * 3 + 2] = nz
    cornerAngle[t * 3] = angleBetween(abx, aby, abz, acx, acy, acz)
    cornerAngle[t * 3 + 1] = angleBetween(-abx, -aby, -abz, bcx, bcy, bcz)
    cornerAngle[t * 3 + 2] = angleBetween(-acx, -acy, -acz, -bcx, -bcy, -bcz)
  }

  // Рёбра по склеенным вершинам: для каждого — список (грань, номер угла начала ребра).
  const edgeFaces = new Map<number, number[]>()
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const a = weld[idx[t * 3 + k]!]!
      const b = weld[idx[t * 3 + ((k + 1) % 3)]!]!
      if (a === b) continue
      const key = a < b ? a * weldCount + b : b * weldCount + a
      let list = edgeFaces.get(key)
      if (!list) {
        list = []
        edgeFaces.set(key, list)
      }
      list.push(t * 3 + k)
    }
  }

  // Объединение углов граней через гладкие рёбра (система непересекающихся множеств).
  const parent = new Int32Array(triCount * 3)
  for (let i = 0; i < parent.length; i++) parent[i] = i
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!
      i = parent[i]!
    }
    return i
  }
  const union = (a: number, b: number): void => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[ra] = rb
  }
  for (const list of edgeFaces.values()) {
    if (list.length !== 2) continue
    const c0 = list[0]!
    const c1 = list[1]!
    const t0 = (c0 / 3) | 0
    const t1 = (c1 / 3) | 0
    const dot = fn[t0 * 3]! * fn[t1 * 3]! + fn[t0 * 3 + 1]! * fn[t1 * 3 + 1]! + fn[t0 * 3 + 2]! * fn[t1 * 3 + 2]!
    if (dot < cosCrease) continue
    // Ребро a→b в грани t0 идёт b→a в грани t1 (согласованная ориентация).
    const a0 = c0
    const b0 = t0 * 3 + ((c0 - t0 * 3 + 1) % 3)
    const a1 = c1
    const b1 = t1 * 3 + ((c1 - t1 * 3 + 1) % 3)
    const wa0 = weld[idx[a0]!]!
    const wa1 = weld[idx[a1]!]!
    if (wa0 === wa1) {
      // Ориентация граней не согласована: всё равно объединяем углы при одинаковых вершинах.
      union(a0, a1)
      union(b0, b1)
    } else {
      union(a0, b1)
      union(b0, a1)
    }
  }

  // Нормали групп.
  const groupNormal = new Float64Array(triCount * 9)
  for (let c = 0; c < triCount * 3; c++) {
    const g = find(c)
    const t = (c / 3) | 0
    const w = cornerAngle[c]!
    groupNormal[g * 3] = groupNormal[g * 3]! + fn[t * 3]! * w
    groupNormal[g * 3 + 1] = groupNormal[g * 3 + 1]! + fn[t * 3 + 1]! * w
    groupNormal[g * 3 + 2] = groupNormal[g * 3 + 2]! + fn[t * 3 + 2]! * w
  }

  // Вершины результата: исходная вершина × группа.
  const vertexCount = p.length / 3
  const outIndex = new Int32Array(triCount * 3)
  const firstGroup = new Int32Array(vertexCount).fill(-1)
  const extra = new Map<number, number>()
  const srcOf: number[] = []
  const groupOf: number[] = []
  for (let c = 0; c < triCount * 3; c++) {
    const v = idx[c]!
    const g = find(c)
    if (firstGroup[v] === -1) {
      firstGroup[v] = g
      outIndex[c] = srcOf.length
      srcOf.push(v)
      groupOf.push(g)
      extra.set(v * (triCount * 3) + g, outIndex[c]!)
    } else {
      const key = v * (triCount * 3) + g
      let o = extra.get(key)
      if (o === undefined) {
        o = srcOf.length
        srcOf.push(v)
        groupOf.push(g)
        extra.set(key, o)
      }
      outIndex[c] = o
    }
  }

  const n = srcOf.length
  const positions = new Float32Array(n * 3)
  const normals = new Float32Array(n * 3)
  const uvs = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    const v = srcOf[i]!
    const g = groupOf[i]!
    positions[i * 3] = p[v * 3]!
    positions[i * 3 + 1] = p[v * 3 + 1]!
    positions[i * 3 + 2] = p[v * 3 + 2]!
    uvs[i * 2] = mesh.uvs[v * 2]!
    uvs[i * 2 + 1] = mesh.uvs[v * 2 + 1]!
    let nx = groupNormal[g * 3]!
    let ny = groupNormal[g * 3 + 1]!
    let nz = groupNormal[g * 3 + 2]!
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (len > 1e-20) {
      nx /= len
      ny /= len
      nz /= len
    } else {
      nx = mesh.normals[v * 3]!
      ny = mesh.normals[v * 3 + 1]!
      nz = mesh.normals[v * 3 + 2]!
    }
    normals[i * 3] = nx
    normals[i * 3 + 1] = ny
    normals[i * 3 + 2] = nz
  }
  const indices = new Uint32Array(triCount * 3)
  for (let c = 0; c < triCount * 3; c++) indices[c] = outIndex[c]!
  return { positions, normals, uvs, indices }
}

function angleBetween(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const cx = ay * bz - az * by
  const cy = az * bx - ax * bz
  const cz = ax * by - ay * bx
  return Math.atan2(Math.sqrt(cx * cx + cy * cy + cz * cz), ax * bx + ay * by + az * bz)
}

/** Смещение вершины: положение, нормаль и развёртка → расстояние вдоль нормали, м. */
export type DisplaceFn = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) => number

/** Параметры displaceAlongNormals(). */
export interface DisplaceOptions {
  /**
   * Склеить совпадающие по положению вершины (по умолчанию да): все копии смещаются одинаково вдоль
   * средней нормали, поэтому жёсткие рёбра и швы развёртки не расходятся трещинами.
   * Функция смещения вызывается один раз на группу — с атрибутами первой вершины группы.
   */
  weld?: boolean
  /** Пересчитать нормали после смещения (по умолчанию да). */
  recompute?: boolean
  /** Угол жёсткого ребра при пересчёте нормалей, рад (по умолчанию 30°). */
  creaseAngle?: number
  /** Допуск склейки, м (по умолчанию 1 мкм). */
  weldTolerance?: number
}

/**
 * Сместить вершины вдоль нормалей на величину fn(…). Возвращает новую сетку; нормали по умолчанию
 * пересчитываются (recomputeNormals с creaseAngle). Подробность смещения ограничена плотностью
 * исходной сетки: мелкий рельеф требует мелкой сетки.
 */
export function displaceAlongNormals(mesh: MeshData, fn: DisplaceFn, options: DisplaceOptions = {}): MeshData {
  const weld = options.weld ?? true
  const p = mesh.positions
  const nrm = mesh.normals
  const uv = mesh.uvs
  const count = p.length / 3
  const positions = new Float32Array(p)
  if (weld) {
    const { ids, count: groups } = weldByPosition(p, options.weldTolerance ?? 1e-6)
    const dir = new Float64Array(groups * 3)
    const first = new Int32Array(groups).fill(-1)
    for (let i = 0; i < count; i++) {
      const g = ids[i]!
      dir[g * 3] = dir[g * 3]! + nrm[i * 3]!
      dir[g * 3 + 1] = dir[g * 3 + 1]! + nrm[i * 3 + 1]!
      dir[g * 3 + 2] = dir[g * 3 + 2]! + nrm[i * 3 + 2]!
      if (first[g] === -1) first[g] = i
    }
    const amount = new Float64Array(groups)
    for (let g = 0; g < groups; g++) {
      let x = dir[g * 3]!
      let y = dir[g * 3 + 1]!
      let z = dir[g * 3 + 2]!
      const len = Math.sqrt(x * x + y * y + z * z)
      const i = first[g]!
      if (len > 1e-12) {
        x /= len
        y /= len
        z /= len
      } else {
        x = nrm[i * 3]!
        y = nrm[i * 3 + 1]!
        z = nrm[i * 3 + 2]!
      }
      dir[g * 3] = x
      dir[g * 3 + 1] = y
      dir[g * 3 + 2] = z
      amount[g] = fn(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, x, y, z, uv[i * 2]!, uv[i * 2 + 1]!)
      if (!Number.isFinite(amount[g]!)) throw new Error('Функция смещения вернула не число')
    }
    for (let i = 0; i < count; i++) {
      const g = ids[i]!
      const d = amount[g]!
      positions[i * 3] = p[i * 3]! + dir[g * 3]! * d
      positions[i * 3 + 1] = p[i * 3 + 1]! + dir[g * 3 + 1]! * d
      positions[i * 3 + 2] = p[i * 3 + 2]! + dir[g * 3 + 2]! * d
    }
  } else {
    for (let i = 0; i < count; i++) {
      const nx = nrm[i * 3]!
      const ny = nrm[i * 3 + 1]!
      const nz = nrm[i * 3 + 2]!
      const d = fn(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, nx, ny, nz, uv[i * 2]!, uv[i * 2 + 1]!)
      if (!Number.isFinite(d)) throw new Error('Функция смещения вернула не число')
      positions[i * 3] = p[i * 3]! + nx * d
      positions[i * 3 + 1] = p[i * 3 + 1]! + ny * d
      positions[i * 3 + 2] = p[i * 3 + 2]! + nz * d
    }
  }
  const moved: MeshData = { positions, normals: new Float32Array(nrm), uvs: new Float32Array(uv), indices: new Uint32Array(mesh.indices) }
  if (options.recompute === false) return moved
  return recomputeNormals(moved, { creaseAngle: options.creaseAngle, weldTolerance: options.weldTolerance })
}

/** Нужно ли делить ребро: по положениям его концов (в мировых координатах сетки). */
export type SplitTest = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean

/**
 * Измельчение сетки делением рёбер пополам до тех пор, пока `needsSplit` требует деления.
 *
 * Середины рёбер хранятся в общем кэше по паре вершин, а решение зависит только от положения концов,
 * поэтому соседние треугольники делят общее ребро одинаково — сетка остаётся согласованной, без
 * Т-образных стыков (в том числе через швы развёртки, где вершины совпадают по положению).
 * Атрибуты середины — среднее концов (нормаль нормируется).
 *
 * Деление анизотропно (делятся только рёбра, которым это нужно), но у длинной узкой полосы число
 * треугольников растёт как (длина / шаг)^1,58: если направление измельчения известно заранее,
 * дешевле сначала разрезать сетку линиями уровня (sliceTriangles), как это делает bendMesh.
 */
export function refineMesh(mesh: MeshData, needsSplit: SplitTest, maxPasses = 16): MeshData {
  const pos: number[] = Array.from(mesh.positions)
  const nrm: number[] = Array.from(mesh.normals)
  const uv: number[] = Array.from(mesh.uvs)
  let tris: number[] = Array.from(mesh.indices)
  const mid = new Map<number, number>()
  const midpoint = (a: number, b: number): number => {
    const lo = a < b ? a : b
    const hi = a < b ? b : a
    const key = lo * EDGE_STRIDE + hi
    const cached = mid.get(key)
    if (cached !== undefined) return cached
    const ax = pos[a * 3]!
    const ay = pos[a * 3 + 1]!
    const az = pos[a * 3 + 2]!
    const bx = pos[b * 3]!
    const by = pos[b * 3 + 1]!
    const bz = pos[b * 3 + 2]!
    if (!needsSplit(ax, ay, az, bx, by, bz)) {
      mid.set(key, -1)
      return -1
    }
    const m = pos.length / 3
    if (m >= EDGE_STRIDE) throw new Error('Измельчение сетки: слишком много вершин')
    pos.push((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2)
    pushAverage(nrm, uv, a, b, 0.5)
    mid.set(key, m)
    return m
  }
  for (let pass = 0; pass < maxPasses; pass++) {
    const next: number[] = []
    let changed = false
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t]!
      const b = tris[t + 1]!
      const c = tris[t + 2]!
      const ab = midpoint(a, b)
      const bc = midpoint(b, c)
      const ca = midpoint(c, a)
      if (ab < 0 && bc < 0 && ca < 0) {
        next.push(a, b, c)
        continue
      }
      changed = true
      splitTriangle(next, a, b, c, ab, bc, ca, pos)
    }
    tris = next
    if (!changed) break
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nrm),
    uvs: new Float32Array(uv),
    indices: new Uint32Array(tris),
  }
}

/** Множитель ключа ребра: номера вершин меньше 2²⁶, ключ lo·2²⁶ + hi точен в double. */
const EDGE_STRIDE = 67108864

/** Дописать нормаль (нормированную) и развёртку точки a + t·(b − a). */
function pushAverage(nrm: number[], uv: number[], a: number, b: number, t: number): void {
  let nx = nrm[a * 3]! + (nrm[b * 3]! - nrm[a * 3]!) * t
  let ny = nrm[a * 3 + 1]! + (nrm[b * 3 + 1]! - nrm[a * 3 + 1]!) * t
  let nz = nrm[a * 3 + 2]! + (nrm[b * 3 + 2]! - nrm[a * 3 + 2]!) * t
  const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
  if (len > 1e-12) {
    nx /= len
    ny /= len
    nz /= len
  } else {
    nx = nrm[a * 3]!
    ny = nrm[a * 3 + 1]!
    nz = nrm[a * 3 + 2]!
  }
  nrm.push(nx, ny, nz)
  uv.push(uv[a * 2]! + (uv[b * 2]! - uv[a * 2]!) * t, uv[a * 2 + 1]! + (uv[b * 2 + 1]! - uv[a * 2 + 1]!) * t)
}

/**
 * Разбить треугольник a-b-c (обход сохраняется) по серединам рёбер ab, bc, ca (−1 — ребро не делится).
 * При двух делёных рёбрах оставшийся четырёхугольник режется по более короткой диагонали.
 */
export function splitTriangle(out: number[], a: number, b: number, c: number, ab: number, bc: number, ca: number, pos: ArrayLike<number>, stride = 3): void {
  if (ab >= 0 && bc >= 0 && ca >= 0) {
    out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
    return
  }
  // Поворачиваем так, чтобы разбор случаев шёл от ребра a-b.
  if (ab < 0 && bc < 0) {
    out.push(c, ca, b, ca, a, b)
    return
  }
  if (bc < 0 && ca < 0) {
    out.push(a, ab, c, ab, b, c)
    return
  }
  if (ab < 0 && ca < 0) {
    out.push(b, bc, a, bc, c, a)
    return
  }
  // Два делёных ребра: треугольник у общей вершины и четырёхугольник.
  const d2 = (i: number, j: number) => {
    let s = 0
    for (let k = 0; k < stride; k++) {
      const d = pos[i * stride + k]! - pos[j * stride + k]!
      s += d * d
    }
    return s
  }
  if (ab >= 0 && bc >= 0) {
    // Вершина b отрезана; четырёхугольник a-ab-bc-c.
    out.push(ab, b, bc)
    if (d2(a, bc) <= d2(ab, c)) out.push(a, ab, bc, a, bc, c)
    else out.push(a, ab, c, ab, bc, c)
  } else if (bc >= 0 && ca >= 0) {
    // Вершина c отрезана; четырёхугольник a-b-bc-ca.
    out.push(bc, c, ca)
    if (d2(a, bc) <= d2(b, ca)) out.push(a, b, bc, a, bc, ca)
    else out.push(a, b, ca, b, bc, ca)
  } else {
    // ab и ca: вершина a отрезана; четырёхугольник ab-b-c-ca.
    out.push(a, ab, ca)
    if (d2(ab, c) <= d2(b, ca)) out.push(ab, b, c, ab, c, ca)
    else out.push(ab, b, ca, b, c, ca)
  }
}

/**
 * Разрезать треугольники линиями уровня скалярного поля f = k·step (k целое), проходящими строго
 * внутри треугольника. Поле задано в вершинах и считается линейным вдоль рёбер; каждая часть —
 * выпуклый многоугольник между соседними уровнями — режется веером на треугольники с тем же обходом.
 *
 * Так измельчают сетку поперёк одного направления: полоса длиной L при шаге h даёт O(L/h)
 * треугольников, тогда как деление рёбер пополам (refineMesh) — O((L/h)^1,58). Новые вершины
 * появляются только на исходных рёбрах; точка разреза зависит лишь от концов ребра (упорядоченных
 * по значению поля) и уровня, поэтому соседние треугольники режут общее ребро в одной точке, а по
 * обе стороны шва, где вершины продублированы с разными нормалями, точки совпадают по положению.
 * Вершины ближе 0,01·step к уровню считаются лежащими на нём: игл у вершин не бывает, а часть
 * может оказаться шире шага не больше чем на 1 %.
 *
 * @param tris тройки номеров вершин
 * @param f значения поля в вершинах; дополняется значениями в новых вершинах
 * @param step шаг уровней, больше нуля
 * @param cut создать вершину на ребре lo–hi в доле t ∈ (0, 1) от lo (f[lo] < f[hi]) и вернуть её
 *   номер; вызывается один раз на ребро и уровень
 * @returns новые тройки номеров вершин
 */
export function sliceTriangles(tris: ArrayLike<number>, f: number[], step: number, cut: (lo: number, hi: number, t: number) => number): number[] {
  if (!(step > 0) || !Number.isFinite(step)) throw new Error('Разрез сетки: шаг уровней должен быть положительным')
  if (f.length >= EDGE_STRIDE) throw new Error('Разрез сетки: слишком много вершин')
  const snap = 0.01 * step
  // Первый уровень строго выше value и последний строго ниже — с тем же допуском, что и в разборе сторон.
  const firstAbove = (value: number): number => {
    let k = Math.floor((value + snap) / step) - 1
    while (!(value - k * step < -snap)) k++
    return k
  }
  const lastBelow = (value: number): number => {
    let k = Math.ceil((value - snap) / step) + 1
    while (!(value - k * step > snap)) k--
    return k
  }
  // Точки разреза ребра на всех его уровнях создаются разом и лежат подряд в cuts;
  // base.get(ребро) + k — место точки уровня k.
  const base = new Map<number, number>()
  const cuts: number[] = []
  const cutPoint = (p: number, q: number, k: number): number => {
    const lo = f[p]! <= f[q]! ? p : q
    const hi = lo === p ? q : p
    const key = lo * EDGE_STRIDE + hi
    let b = base.get(key)
    if (b === undefined) {
      const fl = f[lo]!
      const fh = f[hi]!
      const first = firstAbove(fl)
      const last = lastBelow(fh)
      b = cuts.length - first
      base.set(key, b)
      for (let j = first; j <= last; j++) {
        const level = j * step
        const v = cut(lo, hi, (level - fl) / (fh - fl))
        f[v] = level
        cuts.push(v)
      }
    }
    const v = cuts[b + k]
    if (v === undefined) throw new Error('Разрез сетки: внутренняя ошибка — уровень вне ребра')
    return v
  }
  const out: number[] = []
  // Текущий многоугольник: вершины V и для каждой стороны V[i] → V[i+1] — исходное ребро EP[i]–EQ[i]
  // (у сторон по линии разреза метка не используется: следующие уровни их не пересекают).
  let V = new Int32Array(8)
  let EP = new Int32Array(8)
  let EQ = new Int32Array(8)
  let Va = new Int32Array(8)
  let EPa = new Int32Array(8)
  let EQa = new Int32Array(8)
  const Vb = new Int32Array(8)
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t]!
    const b = tris[t + 1]!
    const c = tris[t + 2]!
    const k0 = firstAbove(Math.min(f[a]!, f[b]!, f[c]!))
    const k1 = lastBelow(Math.max(f[a]!, f[b]!, f[c]!))
    if (k0 > k1) {
      out.push(a, b, c)
      continue
    }
    V[0] = a
    V[1] = b
    V[2] = c
    EP[0] = a
    EQ[0] = b
    EP[1] = b
    EQ[1] = c
    EP[2] = c
    EQ[2] = a
    let n = 3
    for (let k = k0; k <= k1; k++) {
      const level = k * step
      let nb = 0
      let na = 0
      for (let i = 0; i < n; i++) {
        const v = V[i]!
        const w = V[i + 1 < n ? i + 1 : 0]!
        const sv = f[v]! - level
        const sw = f[w]! - level
        const cv = sv < -snap ? -1 : sv > snap ? 1 : 0
        const cw = sw < -snap ? -1 : sw > snap ? 1 : 0
        if (cv <= 0) Vb[nb++] = v
        if (cv >= 0) {
          Va[na] = v
          EPa[na] = EP[i]!
          EQa[na] = EQ[i]!
          na++
        }
        if (cv * cw < 0) {
          const x = cutPoint(EP[i]!, EQ[i]!, k)
          Vb[nb++] = x
          Va[na] = x
          EPa[na] = cv < 0 ? EP[i]! : -1
          EQa[na] = cv < 0 ? EQ[i]! : -1
          na++
        }
      }
      for (let i = 1; i < nb - 1; i++) out.push(Vb[0]!, Vb[i]!, Vb[i + 1]!)
      let swap = V
      V = Va
      Va = swap
      swap = EP
      EP = EPa
      EPa = swap
      swap = EQ
      EQ = EQa
      EQa = swap
      n = na
    }
    for (let i = 1; i < n - 1; i++) out.push(V[0]!, V[i]!, V[i + 1]!)
  }
  return out
}

/** Параметры bendMesh(): изгиб плоской детали вокруг оси X. */
export interface BendOptions {
  /**
   * Радиус цилиндра, на который ложится плоскость y = 0, м. Ось цилиндра — ось X станции.
   * Деталь моделируется «на столе» в местной системе place.ts (+Y наружу, +X вдоль оси, +Z по
   * росту азимута) и после изгиба оказывается на азимуте 0: точка (x, y, z) переходит в точку
   * на азимуте φ = z / radius и радиусе radius + y, то есть (x, (R + y)·cos φ, (R + y)·sin φ).
   */
  radius: number
  /** Уровень детализации: деталь режется поперёк изгиба, пока хорда отходит от дуги больше допуска. */
  lod?: Lod
  /** Допуск отклонения хорды, м; по умолчанию — допуск уровня детализации. */
  tolerance?: number
}

/**
 * Изгиб плоской детали вокруг оси X: плоская заготовка (кронштейн, накладка, ребро, хомут) ложится
 * на цилиндр корпуса. Сначала деталь разрезается плоскостями z = const (sliceTriangles) с шагом, при
 * котором дуга на наибольшем радиусе отходит от хорды не больше 0,8 допуска, — длинная полоса даёт
 * число треугольников, пропорциональное длине; затем рёбра, которые всё ещё отходят от своего образа
 * больше допуска (наклонные к радиусу грани толстых деталей), делятся пополам (refineMesh).
 * Длины вдоль z сохраняются на радиусе `radius`, толщины по y — точно; нормали переносятся по
 * якобиану отображения. Деталь не должна быть длиннее окружности (иначе наложится сама на себя).
 */
export function bendMesh(mesh: MeshData, o: BendOptions): MeshData {
  const R = o.radius
  if (!(R > 0)) throw new Error('Радиус изгиба должен быть положительным')
  const tol = o.tolerance ?? chordTolerance(o.lod ?? 0)
  if (!(tol > 0)) throw new Error('Допуск изгиба должен быть положительным')
  const p0 = mesh.positions
  let zMin = Infinity
  let zMax = -Infinity
  let yMax = 0
  for (let i = 1; i < p0.length; i += 3) {
    if (R + p0[i]! <= 0) throw new Error(`Изгиб: точка с y = ${p0[i]} лежит за осью цилиндра радиуса ${R}`)
    yMax = Math.max(yMax, p0[i]!)
    zMin = Math.min(zMin, p0[i + 1]!)
    zMax = Math.max(zMax, p0[i + 1]!)
  }
  if (zMax - zMin > TAU * R) throw new Error(`Изгиб: деталь длиннее окружности радиуса ${R} м и наложилась бы сама на себя`)
  // Разрез плоскостями z = const: равный шаг по всей длине, плоскости по краям совпадают с торцами.
  const pos: number[] = Array.from(p0)
  const nrm: number[] = Array.from(mesh.normals)
  const uv: number[] = Array.from(mesh.uvs)
  let tris: number[] = Array.from(mesh.indices)
  const span = zMax - zMin
  const dphi = 2 * Math.acos(Math.max(-1, 1 - (0.8 * tol) / (R + yMax)))
  const count = span > 0 ? Math.ceil(span / (R * dphi)) : 1
  if (count > 1) {
    const f: number[] = []
    for (let i = 2; i < pos.length; i += 3) f.push(pos[i]! - zMin)
    tris = sliceTriangles(tris, f, span / count, (lo, hi, t) => {
      const m = pos.length / 3
      for (let k = 0; k < 3; k++) pos.push(pos[lo * 3 + k]! + (pos[hi * 3 + k]! - pos[lo * 3 + k]!) * t)
      pushAverage(nrm, uv, lo, hi, t)
      return m
    })
  }
  const sliced: MeshData = { positions: new Float32Array(pos), normals: new Float32Array(nrm), uvs: new Float32Array(uv), indices: new Uint32Array(tris) }
  // Отклонение середины хорды от образа середины ребра: точное для отрезка, концы которого ложатся на цилиндры радиусов R + y.
  const refined = refineMesh(sliced, (ax, ay, az, bx, by, bz) => {
    const my = (ay + by) / 2
    const mz = (az + bz) / 2
    const pa0 = R + ay
    const pb0 = R + by
    const pm0 = R + my
    const fa = az / R
    const fb = bz / R
    const fm = mz / R
    const cy = (pa0 * Math.cos(fa) + pb0 * Math.cos(fb)) / 2 - pm0 * Math.cos(fm)
    const cz = (pa0 * Math.sin(fa) + pb0 * Math.sin(fb)) / 2 - pm0 * Math.sin(fm)
    return Math.sqrt(cy * cy + cz * cz) > tol
  })
  const p = refined.positions
  const n = refined.normals
  const total = p.length / 3
  const positions = new Float32Array(p.length)
  const normals = new Float32Array(p.length)
  for (let i = 0; i < total; i++) {
    const x = p[i * 3]!
    const y = p[i * 3 + 1]!
    const z = p[i * 3 + 2]!
    const phi = z / R
    const c = Math.cos(phi)
    const s = Math.sin(phi)
    const rho = R + y
    positions[i * 3] = x
    positions[i * 3 + 1] = rho * c
    positions[i * 3 + 2] = rho * s
    // Нормаль: обратная транспонированная якобиана; в базисе (X, радиус, касательная) — (nx, ny, nz·R/ρ).
    const nx = n[i * 3]!
    const nr = n[i * 3 + 1]!
    const nt = (n[i * 3 + 2]! * R) / rho
    const len = Math.sqrt(nx * nx + nr * nr + nt * nt) || 1
    normals[i * 3] = nx / len
    normals[i * 3 + 1] = (nr * c - nt * s) / len
    normals[i * 3 + 2] = (nr * s + nt * c) / len
  }
  return { positions, normals, uvs: refined.uvs, indices: refined.indices }
}

/** Параметры taperMesh(): линейное изменение масштаба сечения вдоль X. */
export interface TaperOptions {
  /** Участок по X, на котором масштаб меняется линейно, м; до start — scaleStart, после end — scaleEnd. */
  start: number
  /** Конец участка по X, м. */
  end: number
  /** Масштаб поперечного сечения (по Y и Z) в начале участка (по умолчанию 1). */
  scaleStart?: number
  /** Масштаб поперечного сечения в конце участка. */
  scaleEnd: number
}

/** Сужение вдоль оси X: поперечные координаты (y, z) умножаются на масштаб, линейный по x. */
export function taperMesh(mesh: MeshData, o: TaperOptions): MeshData {
  const s0 = o.scaleStart ?? 1
  const s1 = o.scaleEnd
  if (!(o.end > o.start)) throw new Error('Сужение: конец участка должен быть дальше начала')
  if (!(s0 > 0) || !(s1 > 0)) throw new Error('Сужение: масштаб должен быть положительным')
  const len = o.end - o.start
  const p = mesh.positions
  const n = mesh.normals
  const positions = new Float32Array(p.length)
  const normals = new Float32Array(n.length)
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]!
    const t = (x - o.start) / len
    const inside = t > 0 && t < 1
    const tc = t < 0 ? 0 : t > 1 ? 1 : t
    const s = s0 + (s1 - s0) * tc
    const ds = inside ? (s1 - s0) / len : 0
    const y = p[i + 1]!
    const z = p[i + 2]!
    positions[i] = x
    positions[i + 1] = y * s
    positions[i + 2] = z * s
    // Нормаль: J⁻ᵀ·n, где J = [[1,0,0],[s′y,s,0],[s′z,0,s]].
    const nx = n[i]! - (ds / s) * (y * n[i + 1]! + z * n[i + 2]!)
    const ny = n[i + 1]! / s
    const nz = n[i + 2]! / s
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
    normals[i] = nx / l
    normals[i + 1] = ny / l
    normals[i + 2] = nz / l
  }
  return { positions, normals, uvs: new Float32Array(mesh.uvs), indices: new Uint32Array(mesh.indices) }
}

/** Параметры twistMesh(): закрутка вокруг оси X. */
export interface TwistOptions {
  /** Полный угол закрутки на участке, рад (поворот вокруг оси X от +Y к +Z). */
  angle: number
  /** Участок по X, на котором угол растёт линейно от 0 до angle, м. */
  start: number
  /** Конец участка по X, м. */
  end: number
}

/** Закрутка вокруг оси X: сечение на координате x поворачивается на угол, линейный по x. Объём сохраняется. */
export function twistMesh(mesh: MeshData, o: TwistOptions): MeshData {
  if (!(o.end > o.start)) throw new Error('Закрутка: конец участка должен быть дальше начала')
  const len = o.end - o.start
  const p = mesh.positions
  const n = mesh.normals
  const positions = new Float32Array(p.length)
  const normals = new Float32Array(n.length)
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]!
    const t = (x - o.start) / len
    const inside = t > 0 && t < 1
    const tc = t < 0 ? 0 : t > 1 ? 1 : t
    const a = o.angle * tc
    const da = inside ? o.angle / len : 0
    const c = Math.cos(a)
    const s = Math.sin(a)
    const y = p[i + 1]!
    const z = p[i + 2]!
    const y2 = y * c - z * s
    const z2 = y * s + z * c
    positions[i] = x
    positions[i + 1] = y2
    positions[i + 2] = z2
    // Нормаль: J⁻ᵀ·n; поперечная часть поворачивается, продольная получает поправку от сдвига.
    const ny = n[i + 1]! * c - n[i + 2]! * s
    const nz = n[i + 1]! * s + n[i + 2]! * c
    const nx = n[i]! - da * (y2 * nz - z2 * ny)
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
    normals[i] = nx / l
    normals[i + 1] = ny / l
    normals[i + 2] = nz / l
  }
  return { positions, normals, uvs: new Float32Array(mesh.uvs), indices: new Uint32Array(mesh.indices) }
}
