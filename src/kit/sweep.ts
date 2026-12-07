/**
 * Вытягивание сечения вдоль пути: поручни, трубопроводы, кабели, рамы.
 *
 * Путь — ломаная в пространстве. Сечение переносится вдоль пути без закручивания
 * (параллельный перенос). В изломах сечение проецируется на биссекторную плоскость,
 * поэтому толщина на прямых участках сохраняется точно.
 *
 * Сечение задаётся контуром по правилу «материал справа»: сплошное сечение обходится по часовой стрелке.
 * Оси сечения (x, y) ложатся на орты (U, V) так, что U × V совпадает с направлением пути.
 */
import { Quaternion, ShapeUtils, Vector2, Vector3 } from 'three'
import type { MeshBuilder } from './mesh'
import type { Profile } from './profile'
import { type Lod, arcSegments } from './tess'

/** Параметры sweep(). */
export interface SweepOptions {
  /** Путь замкнут (кольцо). */
  closedPath?: boolean
  /** Желаемое направление оси V сечения в начале пути; будет ортогонализовано к пути. */
  up?: Vector3
  /** Закрыть торец в начале пути (по умолчанию нет). */
  capStart?: boolean
  /** Закрыть торец в конце пути (по умолчанию нет). */
  capEnd?: boolean
  /** Масштаб сечения в зависимости от пройденного пути (м) и его доли (0…1). */
  scale?: (distance: number, fraction: number) => number
}

const EPS = 1e-10

/** Скруглить углы ломаной дугами заданного радиуса. */
export function filletPath(points: readonly Vector3[], radius: number, lod: Lod = 0): Vector3[] {
  if (points.length < 3 || radius <= 0) return points.map((p) => p.clone())
  const out: Vector3[] = [points[0]!.clone()]
  const d1 = new Vector3()
  const d2 = new Vector3()
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!
    d1.subVectors(p, points[i - 1]!)
    d2.subVectors(points[i + 1]!, p)
    const l1 = d1.length()
    const l2 = d2.length()
    d1.divideScalar(l1)
    d2.divideScalar(l2)
    const turn = Math.acos(Math.max(-1, Math.min(1, d1.dot(d2))))
    if (turn < 1e-6) {
      out.push(p.clone())
      continue
    }
    // Радиус уменьшается, если не помещается в половину соседних отрезков.
    const maxTangent = Math.min(l1, l2) * 0.5
    const r = Math.min(radius, maxTangent / Math.tan(turn / 2))
    const tangent = r * Math.tan(turn / 2)
    const start = p.clone().addScaledVector(d1, -tangent)
    const axis = new Vector3().crossVectors(d1, d2).normalize()
    // Центр дуги: от начала дуги перпендикулярно d1 в сторону поворота.
    const toCenter = new Vector3().crossVectors(axis, d1).normalize()
    const center = start.clone().addScaledVector(toCenter, r)
    const steps = arcSegments(r, turn, lod, 2)
    const radial = start.clone().sub(center)
    const q = new Quaternion()
    for (let k = 0; k <= steps; k++) {
      q.setFromAxisAngle(axis, (turn * k) / steps)
      out.push(radial.clone().applyQuaternion(q).add(center))
    }
  }
  out.push(points[points.length - 1]!.clone())
  return out
}

/** Протянуть сечение profile вдоль ломаной path с переносом системы координат без кручения; закрыть торцы по capStart и capEnd. Развёртка: u — длина по сечению, v — путь, м. */
export function sweep(builder: MeshBuilder, path: readonly Vector3[], profile: Profile, options: SweepOptions = {}): void {
  // Убираем совпадающие соседние точки.
  const pts: Vector3[] = []
  for (const p of path) {
    const last = pts[pts.length - 1]
    if (!last || last.distanceToSquared(p) > EPS) pts.push(p)
  }
  const closedPath = options.closedPath === true
  if (closedPath && pts.length > 2 && pts[0]!.distanceToSquared(pts[pts.length - 1]!) < EPS) pts.pop()
  const n = pts.length
  if (n < 2) throw new Error('Путь должен содержать не меньше двух различных точек')

  // Направления отрезков.
  const segCount = closedPath ? n : n - 1
  const dirs: Vector3[] = []
  for (let i = 0; i < segCount; i++) dirs.push(new Vector3().subVectors(pts[(i + 1) % n]!, pts[i]!).normalize())

  // Орты сечения на каждом отрезке: параллельный перенос.
  const us: Vector3[] = []
  const vs: Vector3[] = []
  const d0 = dirs[0]!
  const hint = options.up?.clone() ?? pickPerpendicularHint(d0)
  const v0 = hint.addScaledVector(d0, -hint.dot(d0))
  if (v0.lengthSq() < EPS) v0.copy(pickPerpendicularHint(d0)).addScaledVector(d0, -pickPerpendicularHint(d0).dot(d0))
  v0.normalize()
  const u0 = new Vector3().crossVectors(v0, d0).normalize() // U × V = T
  us.push(u0)
  vs.push(v0)
  const q = new Quaternion()
  for (let i = 1; i < segCount; i++) {
    q.setFromUnitVectors(dirs[i - 1]!, dirs[i]!)
    us.push(us[i - 1]!.clone().applyQuaternion(q))
    vs.push(vs[i - 1]!.clone().applyQuaternion(q))
  }

  // Пройденный путь.
  const dist: number[] = [0]
  for (let i = 1; i < n; i++) dist.push(dist[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!))
  const total = closedPath ? dist[n - 1]! + pts[0]!.distanceTo(pts[n - 1]!) : dist[n - 1]!

  // Станции: для замкнутого пути добавляем повтор первой точки.
  const stations = closedPath ? n + 1 : n
  const tangent = new Vector3()
  const offset = new Vector3()
  const normal = new Vector3()
  const pos = new Vector3()

  const ringGeometry = (k: number, px: number, py: number, pnx: number, pny: number, scale: number) => {
    const i = k % n
    // Отрезок, из которого проецируем: предыдущий (или первый для начала незамкнутого пути).
    const hasPrev = closedPath || k > 0
    const hasNext = closedPath || k < n - 1
    const segIn = hasPrev ? (i - 1 + segCount) % segCount : 0
    const segOut = hasNext ? i % segCount : segCount - 1
    const dIn = dirs[hasPrev ? segIn : segOut]!
    const dOut = dirs[hasNext ? segOut : segIn]!
    tangent.addVectors(dIn, dOut).normalize()
    const u = us[hasPrev ? segIn : segOut]!
    const v = vs[hasPrev ? segIn : segOut]!
    offset.set(0, 0, 0).addScaledVector(u, px * scale).addScaledVector(v, py * scale)
    // Проекция вдоль входящего направления на биссекторную плоскость.
    const denom = dIn.dot(tangent)
    const shift = Math.abs(denom) > 1e-6 ? offset.dot(tangent) / denom : 0
    pos.copy(pts[i]!).add(offset).addScaledVector(dIn, -shift)
    // Нормаль: среднее между нормалями входящего и исходящего отрезков.
    normal.set(0, 0, 0).addScaledVector(u, pnx).addScaledVector(v, pny)
    if (hasPrev && hasNext) {
      const u2 = us[segOut]!
      const v2 = vs[segOut]!
      normal.addScaledVector(u2, pnx).addScaledVector(v2, pny)
    }
    normal.normalize()
  }

  for (const strip of profile.strips) {
    const rows: number[] = []
    for (let k = 0; k < stations; k++) {
      rows.push(builder.vertexCount)
      const d = k < n ? dist[k]! : total
      const scale = options.scale ? options.scale(d, total > 0 ? d / total : 0) : 1
      for (const p of strip) {
        ringGeometry(k, p.x, p.y, p.nx, p.ny, scale)
        builder.vertex(pos.x, pos.y, pos.z, normal.x, normal.y, normal.z, p.s, d)
      }
    }
    for (let k = 0; k < stations - 1; k++) {
      const row0 = rows[k]!
      const row1 = rows[k + 1]!
      for (let j = 0; j < strip.length - 1; j++) {
        // Обход: вдоль пути, затем вдоль сечения — даёт нормаль наружу.
        builder.tri(row0 + j, row1 + j, row0 + j + 1)
        builder.tri(row1 + j, row1 + j + 1, row0 + j + 1)
      }
    }
  }

  if (!closedPath && profile.closed && (options.capStart || options.capEnd)) {
    const contour: Vector2[] = []
    for (const strip of profile.strips) {
      for (const p of strip) {
        const last = contour[contour.length - 1]
        if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 1e-9) contour.push(new Vector2(p.x, p.y))
      }
    }
    if (contour.length > 1 && contour[0]!.distanceTo(contour[contour.length - 1]!) < 1e-9) contour.pop()
    const triangles = ShapeUtils.triangulateShape(contour, [])
    const cap = (k: number, atStart: boolean) => {
      const d = k < n ? dist[k]! : total
      const scale = options.scale ? options.scale(d, total > 0 ? d / total : 0) : 1
      const dir = atStart ? dirs[0]! : dirs[segCount - 1]!
      const sign = atStart ? -1 : 1
      const base = builder.vertexCount
      for (const c of contour) {
        ringGeometry(k, c.x, c.y, 0, 0, scale)
        builder.vertex(pos.x, pos.y, pos.z, dir.x * sign, dir.y * sign, dir.z * sign, c.x * scale, c.y * scale)
      }
      for (const t of triangles) {
        const ia = t[0]!
        const ib = t[1]!
        const ic = t[2]!
        const pa = contour[ia]!
        const pb = contour[ib]!
        const pc = contour[ic]!
        // Треугольник с положительной площадью в осях сечения (U, V) смотрит вдоль пути (U × V = T).
        // Торец в начале должен смотреть против пути, торец в конце — вдоль него.
        const area = (pb.x - pa.x) * (pc.y - pa.y) - (pb.y - pa.y) * (pc.x - pa.x)
        if (area > 0 === !atStart) builder.tri(base + ia, base + ib, base + ic)
        else builder.tri(base + ia, base + ic, base + ib)
      }
    }
    if (options.capStart) cap(0, true)
    if (options.capEnd) cap(n - 1, false)
  }
}

function pickPerpendicularHint(d: Vector3): Vector3 {
  // Берём ось мира, наименее параллельную направлению.
  const ax = Math.abs(d.x)
  const ay = Math.abs(d.y)
  const az = Math.abs(d.z)
  if (ay <= ax && ay <= az) return new Vector3(0, 1, 0)
  if (az <= ax && az <= ay) return new Vector3(0, 0, 1)
  return new Vector3(1, 0, 0)
}
