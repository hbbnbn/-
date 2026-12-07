/**
 * Тень Земли и геометрия видимости.
 *
 * Земля считается шаром среднего радиуса. Атмосфера здесь не учитывается: покраснение и ослабление
 * солнечного света при заходе за лимб даёт модель атмосферы в рендере.
 */
import { Vector3 } from 'three'
import { R_EARTH_MEAN, R_SUN } from '../core/constants'

const toSun = new Vector3()

/**
 * Доля солнечного диска, не закрытая Землёй, для наблюдателя в точке position (ECI, м).
 * 1 — полное освещение, 0 — полная тень, между ними полутень.
 */
export function sunVisibility(position: Vector3, sunPosition: Vector3, earthRadius = R_EARTH_MEAN): number {
  toSun.subVectors(sunPosition, position)
  const sunDistance = toSun.length()
  const observerDistance = position.length()
  if (observerDistance <= earthRadius) return 0

  const sunRadius = Math.asin(Math.min(1, R_SUN / sunDistance))
  const earthAngularRadius = Math.asin(Math.min(1, earthRadius / observerDistance))
  // Угол между направлением на Солнце и направлением на центр Земли.
  const cosSeparation = -toSun.dot(position) / (sunDistance * observerDistance)
  const separation = Math.acos(Math.max(-1, Math.min(1, cosSeparation)))

  if (separation >= sunRadius + earthAngularRadius) return 1
  if (separation <= earthAngularRadius - sunRadius) return 0

  // Площадь пересечения двух кругов (малые углы, плоская геометрия).
  const a = sunRadius
  const b = earthAngularRadius
  const c = separation
  const x = (c * c + a * a - b * b) / (2 * c)
  const y = Math.sqrt(Math.max(0, a * a - x * x))
  const covered =
    a * a * Math.acos(Math.max(-1, Math.min(1, x / a))) +
    b * b * Math.acos(Math.max(-1, Math.min(1, (c - x) / b))) -
    c * y
  return Math.max(0, Math.min(1, 1 - covered / (Math.PI * a * a)))
}

/** Угловой радиус Земли для наблюдателя на расстоянии distance от её центра, рад. */
export function earthAngularRadius(distance: number, earthRadius = R_EARTH_MEAN): number {
  return Math.asin(Math.min(1, earthRadius / distance))
}

/** Дальность до горизонта по поверхности шара с высоты altitude, м. */
export function horizonGroundDistance(altitude: number, earthRadius = R_EARTH_MEAN): number {
  return earthRadius * Math.acos(earthRadius / (earthRadius + altitude))
}
