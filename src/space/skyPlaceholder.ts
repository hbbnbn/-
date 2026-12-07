/**
 * ВРЕМЕННОЕ небо для этапа M0: Земля как аналитическая сфера с терминатором и свечением лимба,
 * диск Солнца. Заменяется полноценной моделью (атмосферное рассеяние, текстуры поверхности, облака,
 * звёзды, Луна) по досье 05 — см. PROMPT.md, раздел 7.3.
 *
 * Небо считается в фоновом узле сцены: для каждого пикселя фона известен луч взгляда, Земля
 * находится пересечением луча со сферой. Сетки планеты нет, поэтому лимб идеально гладкий
 * на любом расстоянии, а диапазон глубины сцены не зависит от расстояния до Земли.
 *
 * Единицы внутри шейдера — километры: квадрат расстояния до центра Земли в метрах занял бы
 * почти всю мантиссу одинарной точности.
 */

import { Vector3 } from 'three'
import {
  Fn,
  cross,
  dot,
  exp,
  float,
  length,
  max,
  mix,
  normalWorldGeometry,
  normalize,
  pow,
  smoothstep,
  sqrt,
  uniform,
  vec3,
  vec4,
} from 'three/tsl'

const EARTH_RADIUS_KM = 6371.0088
/** Угловой радиус Солнца на расстоянии 1 а. е., рад. */
const SUN_ANGULAR_RADIUS = 0.004652

export class SkyPlaceholder {
  /** Центр Земли относительно камеры в осях сцены, км. */
  readonly earthCenterKm = uniform(new Vector3(0, -6721, 0))
  /** Единичное направление на Солнце в осях сцены. */
  readonly sunDirection = uniform(new Vector3(1, 0, 0))
  /** Освещённость от Солнца над атмосферой, лк. */
  readonly sunIlluminance = uniform(128000)
  /** Множитель экспозиции (см. render/exposure.ts). */
  readonly exposure = uniform(1 / 39322)
  /** Рисовать ли диск Солнца (при съёмке карты окружения он отключается). */
  readonly sunDisk = uniform(1)

  /** Узел цвета фона: присваивается `scene.backgroundNode`. */
  readonly node = this.build()

  private build() {
    const sky = Fn(() => {
      const dir = normalize(normalWorldGeometry)
      const sun = this.sunDirection
      const radius = float(EARTH_RADIUS_KM)

      // Камера относительно центра Земли; ближайшая к центру точка луча.
      const oc = this.earthCenterKm.negate()
      const along = dot(oc, dir)
      const perp = oc.sub(dir.mul(along))
      const miss = length(perp)
      const ahead = along.lessThan(0)
      const hit = ahead.and(miss.lessThan(radius))

      // Точка на поверхности. (R − p)(R + p) вместо R² − p²: без потери точности у лимба.
      const half = sqrt(max(radius.sub(miss).mul(radius.add(miss)), 0))
      const point = oc.add(dir.mul(along.negate().sub(half)))
      const normal = normalize(point)
      const mu = dot(normal, sun)
      const cosView = max(dot(normal, dir.negate()), 0)

      const irradiance = this.sunIlluminance.mul(max(mu, 0)).div(Math.PI)
      const surface = vec3(0.16, 0.2, 0.3).mul(irradiance)
      const day = smoothstep(-0.12, 0.2, mu)
      const haze = vec3(0.24, 0.42, 0.9)
        .mul(this.sunIlluminance.div(Math.PI))
        .mul(pow(float(1).sub(cosView), 4).mul(0.3))
        .mul(day)
      const ground = surface.add(haze)

      // Свечение атмосферы над лимбом: убывает с высотой ближайшей точки луча.
      const altitude = max(miss.sub(radius), 0)
      const limbSun = smoothstep(-0.25, 0.1, dot(normalize(perp), sun))
      const glow = vec3(0.2, 0.4, 0.95)
        .mul(this.sunIlluminance.div(Math.PI))
        .mul(exp(altitude.div(-9)).mul(0.45))
        .mul(limbSun)
        .mul(ahead.select(1, 0))

      // Диск Солнца: синус угла через векторное произведение точнее косинуса возле единицы.
      const sine = length(cross(dir, sun))
      const facing = dot(dir, sun).greaterThan(0)
      const edge = smoothstep(SUN_ANGULAR_RADIUS * 1.03, SUN_ANGULAR_RADIUS * 0.97, sine)
      const sunLuminance = this.sunIlluminance.div(Math.PI * SUN_ANGULAR_RADIUS * SUN_ANGULAR_RADIUS)
      const disk = vec3(1, 0.97, 0.92).mul(sunLuminance).mul(edge).mul(facing.select(1, 0)).mul(this.sunDisk)

      const space = glow.add(disk)
      const color = mix(space, ground, hit.select(1, 0)).mul(this.exposure)
      // Ограничение сверху: значения после экспозиции не должны переполнять буфер половинной точности.
      return vec4(color.min(vec3(30000)), 1)
    })
    return sky()
  }
}
