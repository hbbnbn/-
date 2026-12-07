/**
 * Эфемериды Солнца и Луны невысокой точности (формулы «Астрономического альманаха»).
 *
 * Точность: Солнце около 0,01°, Луна около 0,3° по долготе и 0,2° по широте. Для направления света,
 * фазы Луны и времени входа в тень этого достаточно с большим запасом.
 *
 * Результат — геоцентрические координаты в экваториальной системе эпохи даты, метры.
 * Отличие от системы J2000 (прецессия за 15 лет, около 0,2°) не учитывается: на картинке оно незаметно.
 */
import { Vector3 } from 'three'
import { AU, DEG, JD_J2000, R_EARTH_EQ } from '../core/constants'

/** Наклон эклиптики к экватору, радианы. */
export function obliquity(jd: number): number {
  const n = jd - JD_J2000
  return (23.439 - 0.0000004 * n) * DEG
}

/** Геоцентрическое положение Солнца, метры. */
export function sunPositionEci(jd: number, out = new Vector3()): Vector3 {
  const n = jd - JD_J2000
  const meanLongitude = (280.46 + 0.9856474 * n) * DEG
  const meanAnomaly = (357.528 + 0.9856003 * n) * DEG
  const eclipticLongitude = meanLongitude + (1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * DEG
  const distance = (1.00014 - 0.01671 * Math.cos(meanAnomaly) - 0.00014 * Math.cos(2 * meanAnomaly)) * AU
  const eps = obliquity(jd)
  const cosL = Math.cos(eclipticLongitude)
  const sinL = Math.sin(eclipticLongitude)
  return out.set(distance * cosL, distance * Math.cos(eps) * sinL, distance * Math.sin(eps) * sinL)
}

/** Геоцентрическое положение Луны, метры. */
export function moonPositionEci(jd: number, out = new Vector3()): Vector3 {
  const t = (jd - JD_J2000) / 36525
  const s = (deg: number) => Math.sin(deg * DEG)
  const c = (deg: number) => Math.cos(deg * DEG)

  const longitude =
    218.32 +
    481267.881 * t +
    6.29 * s(135.0 + 477198.87 * t) -
    1.27 * s(259.3 - 413335.36 * t) +
    0.66 * s(235.7 + 890534.22 * t) +
    0.21 * s(269.9 + 954397.74 * t) -
    0.19 * s(357.5 + 35999.05 * t) -
    0.11 * s(186.5 + 966404.03 * t)

  const latitude =
    5.13 * s(93.3 + 483202.02 * t) +
    0.28 * s(228.2 + 960400.89 * t) -
    0.28 * s(318.3 + 6003.15 * t) -
    0.17 * s(217.6 - 407332.21 * t)

  const parallax =
    0.9508 +
    0.0518 * c(135.0 + 477198.87 * t) +
    0.0095 * c(259.3 - 413335.36 * t) +
    0.0078 * c(235.7 + 890534.22 * t) +
    0.0028 * c(269.9 + 954397.74 * t)

  const distance = R_EARTH_EQ / Math.sin(parallax * DEG)
  const lon = longitude * DEG
  const lat = latitude * DEG
  const eps = obliquity(jd)

  // Эклиптические координаты → экваториальные (поворот вокруг оси X на наклон эклиптики).
  const xe = Math.cos(lat) * Math.cos(lon)
  const ye = Math.cos(lat) * Math.sin(lon)
  const ze = Math.sin(lat)
  return out.set(
    distance * xe,
    distance * (ye * Math.cos(eps) - ze * Math.sin(eps)),
    distance * (ye * Math.sin(eps) + ze * Math.cos(eps)),
  )
}

/** Прямое восхождение и склонение направления, радианы. */
export function raDec(v: Vector3): { ra: number; dec: number; distance: number } {
  const distance = v.length()
  let ra = Math.atan2(v.y, v.x)
  if (ra < 0) ra += Math.PI * 2
  return { ra, dec: Math.asin(v.z / distance), distance }
}
