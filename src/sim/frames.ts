/**
 * Системы координат и переходы между ними (см. PROMPT.md, раздел 5).
 *
 * ECI  — инерциальная геоцентрическая: X на точку весеннего равноденствия, Z на северный полюс.
 * ECEF — связанная с Землёй: получается из ECI поворотом вокруг Z на звёздное время.
 * LVLH — орбитальная система станции: R по радиус-вектору (от Земли), W по нормали к орбите,
 *        S = W × R (по трансверсали, в сторону движения).
 * LIF  — местная инерциальная: начало в центре масс станции, оси параллельны ECI.
 */
import { Matrix3, Vector3 } from 'three'
import { EARTH_FLATTENING, R_EARTH_EQ } from '../core/constants'
import { gmst } from '../core/time'

/** Матрица поворота из ECI в ECEF на заданную дату. */
export function eciToEcefMatrix(jd: number, out = new Matrix3()): Matrix3 {
  const theta = gmst(jd)
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  // Строки — орты ECEF, выраженные в ECI.
  return out.set(c, s, 0, -s, c, 0, 0, 0, 1)
}

export function eciToEcef(v: Vector3, jd: number, out = new Vector3()): Vector3 {
  const theta = gmst(jd)
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  const x = v.x
  const y = v.y
  return out.set(c * x + s * y, -s * x + c * y, v.z)
}

export function ecefToEci(v: Vector3, jd: number, out = new Vector3()): Vector3 {
  const theta = gmst(jd)
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  const x = v.x
  const y = v.y
  return out.set(c * x - s * y, s * x + c * y, v.z)
}

export interface Geodetic {
  /** Геодезическая широта, рад. */
  latitude: number
  /** Долгота, рад, к востоку положительная, (−π, π]. */
  longitude: number
  /** Высота над эллипсоидом, м. */
  altitude: number
}

/** Геодезические координаты точки, заданной в ECEF (эллипсоид WGS-84, итерации Боуринга). */
export function geodeticFromEcef(v: Vector3): Geodetic {
  const a = R_EARTH_EQ
  const f = EARTH_FLATTENING
  const e2 = f * (2 - f)
  const p = Math.hypot(v.x, v.y)
  const longitude = Math.atan2(v.y, v.x)
  let latitude = Math.atan2(v.z, p * (1 - e2))
  let n = a
  for (let iter = 0; iter < 6; iter++) {
    const sinLat = Math.sin(latitude)
    n = a / Math.sqrt(1 - e2 * sinLat * sinLat)
    latitude = Math.atan2(v.z + e2 * n * sinLat, p)
  }
  const cosLat = Math.cos(latitude)
  const altitude = Math.abs(cosLat) > 1e-6 ? p / cosLat - n : Math.abs(v.z) - n * (1 - e2)
  return { latitude, longitude, altitude }
}

/** Точка в ECEF по геодезическим координатам. */
export function ecefFromGeodetic(g: Geodetic, out = new Vector3()): Vector3 {
  const a = R_EARTH_EQ
  const f = EARTH_FLATTENING
  const e2 = f * (2 - f)
  const sinLat = Math.sin(g.latitude)
  const cosLat = Math.cos(g.latitude)
  const n = a / Math.sqrt(1 - e2 * sinLat * sinLat)
  return out.set(
    (n + g.altitude) * cosLat * Math.cos(g.longitude),
    (n + g.altitude) * cosLat * Math.sin(g.longitude),
    (n * (1 - e2) + g.altitude) * sinLat,
  )
}

export interface LvlhBasis {
  /** Радиальный орт: от центра Земли к станции. */
  r: Vector3
  /** Трансверсальный орт: в плоскости орбиты, в сторону движения. */
  s: Vector3
  /** Нормаль к плоскости орбиты (по моменту импульса). */
  w: Vector3
}

/** Орты орбитальной системы, выраженные в ECI. */
export function lvlhBasis(position: Vector3, velocity: Vector3, out?: LvlhBasis): LvlhBasis {
  const basis = out ?? { r: new Vector3(), s: new Vector3(), w: new Vector3() }
  basis.r.copy(position).normalize()
  basis.w.crossVectors(position, velocity).normalize()
  basis.s.crossVectors(basis.w, basis.r)
  return basis
}
