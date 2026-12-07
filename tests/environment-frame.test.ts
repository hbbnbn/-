/**
 * Геометрия кадра дальнего окружения (src/space/environment.ts): матрица «сцена → ГСК» для takram,
 * перевод направлений, луч до Земли, пропускание атмосферы на процессоре, блеск Луны.
 */
import { Matrix4, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { DEG, R_EARTH_EQ, R_EARTH_POLAR } from '../src/core/constants'
import { eciToEcef, ecefToEci } from '../src/sim/frames'
import {
  ATMOSPHERE,
  MOON_TO_SUN,
  SUN_ANGULAR_RADIUS,
  atmosphereSunIlluminance,
  atmosphereTransmittance,
  cameraPositionEci,
  directionToEcef,
  earthRayDistance,
  ecefToSceneQuaternion,
  moonPhaseFactor,
  sunDiscTransmittance,
  worldToEcefMatrix,
} from '../src/space/environment'
import { AtmosphereParameters } from '../vendor/takram/three-atmosphere/build/webgpu.js'

/** 1987-04-10 0h UT: звёздное время 13h10m46.3668s = 197.693195° (Meeus, пример 12.a). */
const JD_MEEUS = 2446895.5
const GMST_MEEUS = 197.693195 * DEG
/** Момент кадров по умолчанию (1984-07-25T15:20:00Z). */
const JD_SHOT = 2445907.138888889

const station = new Vector3(4_123_456.75, -3_987_654.5, 3_456_789.25)
const offset = new Vector3(-14.5, 9.25, 22.125)

function close(a: Vector3, b: Vector3, tolerance: number): void {
  expect(a.distanceTo(b)).toBeLessThan(tolerance)
}

describe('камера и матрица «сцена → ГСК»', () => {
  it('камера в ИСК — центр масс станции плюс смещение', () => {
    const c = cameraPositionEci(station, offset)
    expect(c.x).toBe(station.x + offset.x)
    expect(c.y).toBe(station.y + offset.y)
    expect(c.z).toBe(station.z + offset.z)
  })

  it('поворот на звёздное время совпадает с известным значением', () => {
    const x = directionToEcef(new Vector3(1, 0, 0), JD_MEEUS)
    // Значение у Meeus дано до 10⁻⁶°, то есть до 1,7·10⁻⁸ рад.
    close(x, new Vector3(Math.cos(GMST_MEEUS), -Math.sin(GMST_MEEUS), 0), 1e-8)
    // Ось Z общая.
    close(directionToEcef(new Vector3(0, 0, 1), JD_MEEUS), new Vector3(0, 0, 1), 1e-15)
  })

  it('центр Земли в сцене переходит в начало ГСК, камера — в своё положение в ГСК', () => {
    const c = cameraPositionEci(station, offset)
    const m = worldToEcefMatrix(JD_SHOT, c)
    const earthCentre = c.clone().negate().applyMatrix4(m)
    expect(earthCentre.length()).toBeLessThan(1e-6)
    close(new Vector3().applyMatrix4(m), eciToEcef(c, JD_SHOT), 1e-6)
  })

  it('точка сцены p переходит в R·(p + камера); обратная матрица возвращает её', () => {
    const c = cameraPositionEci(station, offset)
    const m = worldToEcefMatrix(JD_SHOT, c)
    const inverse = new Matrix4().copy(m).invert()
    for (const p of [new Vector3(1, 2, 3), new Vector3(-250_000, 1e6, -3e5), new Vector3(0, 0, -1e-2)]) {
      const ecef = p.clone().applyMatrix4(m)
      close(ecef, eciToEcef(p.clone().add(c), JD_SHOT), 1e-6)
      close(ecef.applyMatrix4(inverse), p, 1e-6)
    }
  })

  it('поворотная часть ортонормирована, направления переводятся как eciToEcef', () => {
    const m = worldToEcefMatrix(JD_SHOT, station)
    const e = m.elements
    const x = new Vector3(e[0], e[1], e[2])
    const y = new Vector3(e[4], e[5], e[6])
    const z = new Vector3(e[8], e[9], e[10])
    expect(x.length()).toBeCloseTo(1, 14)
    expect(y.length()).toBeCloseTo(1, 14)
    expect(z.length()).toBeCloseTo(1, 14)
    expect(x.dot(y)).toBeCloseTo(0, 14)
    expect(new Vector3().crossVectors(x, y).dot(z)).toBeCloseTo(1, 14)
    const d = new Vector3(0.3, -0.5, 0.81).normalize()
    close(d.clone().transformDirection(m), directionToEcef(d, JD_SHOT), 1e-12)
  })

  it('направление: туда и обратно, нормировка', () => {
    const d = new Vector3(3, -4, 12)
    const ecef = directionToEcef(d, JD_SHOT)
    expect(ecef.length()).toBeCloseTo(1, 14)
    close(ecefToEci(ecef, JD_SHOT), d.clone().normalize(), 1e-14)
  })

  it('поворот Земли в сцене обратен повороту ИСК → ГСК', () => {
    const q = ecefToSceneQuaternion(JD_SHOT, new Quaternion())
    const v = new Vector3(0.2, 0.7, -0.4)
    close(eciToEcef(v, JD_SHOT).applyQuaternion(q), v, 1e-14)
    // Точка эллипсоида в ГСК → в сцене: поворот, затем перенос на центр Земли (−камера).
    const surface = new Vector3(R_EARTH_EQ, 0, 0)
    const scene = surface.clone().applyQuaternion(q).sub(station)
    close(scene.add(station), ecefToEci(surface, JD_SHOT), 1e-6)
  })
})

describe('луч до Земли (эллипсоид WGS-84)', () => {
  const h = 340_000

  it('вниз над экватором и полюсом — ровно высота; вверх и вбок — мимо', () => {
    expect(earthRayDistance(new Vector3(R_EARTH_EQ + h, 0, 0), new Vector3(-1, 0, 0))).toBeCloseTo(h, 6)
    expect(earthRayDistance(new Vector3(0, 0, R_EARTH_POLAR + h), new Vector3(0, 0, -1))).toBeCloseTo(h, 6)
    expect(earthRayDistance(new Vector3(R_EARTH_EQ + h, 0, 0), new Vector3(1, 0, 0))).toBe(-1)
    expect(earthRayDistance(new Vector3(R_EARTH_EQ + h, 0, 0), new Vector3(0, 1, 0))).toBe(-1)
    expect(earthRayDistance(new Vector3(0, 0, 0), new Vector3(1, 0, 0))).toBe(0)
  })

  it('край диска: чуть ниже касательной — попадание, чуть выше — мимо', () => {
    const r = R_EARTH_EQ + h
    const dip = Math.acos(R_EARTH_EQ / r)
    const origin = new Vector3(r, 0, 0)
    const ray = (a: number): Vector3 => new Vector3(-Math.sin(a), Math.cos(a), 0)
    expect(earthRayDistance(origin, ray(dip + 1e-6))).toBeGreaterThan(0)
    expect(earthRayDistance(origin, ray(dip - 1e-6))).toBe(-1)
    // Расстояние до касания — √(r² − R²).
    expect(earthRayDistance(origin, ray(dip + 1e-9)) / Math.sqrt(r * r - R_EARTH_EQ * R_EARTH_EQ)).toBeCloseTo(1, 3)
  })
})

describe('пропускание атмосферы на процессоре', () => {
  it('параметры совпадают с takram по умолчанию', () => {
    const p = new AtmosphereParameters()
    expect(ATMOSPHERE.bottomRadius).toBe(p.bottomRadius)
    expect(ATMOSPHERE.topRadius).toBe(p.topRadius)
    expect([...ATMOSPHERE.rayleighScattering]).toEqual(p.rayleighScattering.toArray())
    expect(ATMOSPHERE.mieExtinction).toBe(p.mieExtinction.x)
    expect([...ATMOSPHERE.ozoneExtinction]).toEqual(p.absorptionExtinction.toArray())
    expect(-1 / ATMOSPHERE.rayleighScaleHeight).toBeCloseTo(p.rayleighDensity.layers[1].expScale, 15)
    expect(-1 / ATMOSPHERE.mieScaleHeight).toBeCloseTo(p.mieDensity.layers[1].expScale, 15)
  })

  it('освещённость от Солнца в таблицах takram — 132 541 лк (в досье 05, 6.1 — 132 542 лк)', () => {
    const p = new AtmosphereParameters()
    expect(atmosphereSunIlluminance(p)).toBeCloseTo(132_541.19, 1)
    expect(Math.abs(atmosphereSunIlluminance(p) - 132_542)).toBeLessThan(1)
    // Цвет солнечного света модели относительно яркости: 1,093 / 0,977 / 0,959.
    const e = atmosphereSunIlluminance(p)
    expect((p.solarIrradiance.x * p.sunRadianceToLuminance.x) / e).toBeCloseTo(1.093, 3)
    expect((p.solarIrradiance.y * p.sunRadianceToLuminance.y) / e).toBeCloseTo(0.977, 3)
    expect((p.solarIrradiance.z * p.sunRadianceToLuminance.z) / e).toBeCloseTo(0.959, 3)
  })

  it('столб атмосферы от поверхности вверх — по известным оптическим толщинам', () => {
    const origin = new Vector3(R_EARTH_EQ + 1, 0, 0)
    const t = atmosphereTransmittance(origin, new Vector3(1, 0, 0))
    const top = ATMOSPHERE.topRadius - ATMOSPHERE.bottomRadius
    const column = (scale: number): number => scale * (Math.exp(-1 / scale) - Math.exp(-top / scale))
    // Озон: треугольник 10–25–40 км с вершиной 1 — площадь 15 км.
    const ozone = 15_000
    const tau = [0, 1, 2].map(
      (i) =>
        ATMOSPHERE.rayleighScattering[i]! * column(ATMOSPHERE.rayleighScaleHeight) +
        ATMOSPHERE.mieExtinction * column(ATMOSPHERE.mieScaleHeight) +
        ATMOSPHERE.ozoneExtinction[i]! * ozone,
    )
    expect(t.x).toBeCloseTo(Math.exp(-tau[0]!), 4)
    expect(t.y).toBeCloseTo(Math.exp(-tau[1]!), 4)
    expect(t.z).toBeCloseTo(Math.exp(-tau[2]!), 4)
  })

  it('с орбиты: вверх и над атмосферой — 1, в Землю — 0', () => {
    const origin = new Vector3(R_EARTH_EQ + 340_000, 0, 0)
    expect(atmosphereTransmittance(origin, new Vector3(1, 0, 0)).toArray()).toEqual([1, 1, 1])
    expect(atmosphereTransmittance(origin, new Vector3(0, 1, 0)).toArray()).toEqual([1, 1, 1])
    expect(atmosphereTransmittance(origin, new Vector3(-1, 0, 0)).toArray()).toEqual([0, 0, 0])
  })

  it('касательный луч выше слоя озона — по независимому интегралу вдоль хорды', () => {
    const altitude = 340_000
    const tangent = 45_000
    const R = ATMOSPHERE.bottomRadius
    // Камера над экватором: геодезическая высота = расстояние до эллипсоида, сфера модели — под ней.
    const r = R + altitude
    const dip = Math.acos((R + tangent) / r)
    const origin = new Vector3(R_EARTH_EQ + altitude, 0, 0)
    const t = atmosphereTransmittance(origin, new Vector3(-Math.sin(dip), Math.cos(dip), 0))
    // Хорда в слое: s от −S до S около точки касания; на 45 км остаётся только рэлеевское рассеяние.
    const p = R + tangent
    const S = Math.sqrt(ATMOSPHERE.topRadius ** 2 - p * p)
    const n = 200_000
    let sum = 0
    for (let i = 0; i < n; i++) {
      const s = -S + ((i + 0.5) * 2 * S) / n
      sum += Math.exp(-(Math.sqrt(p * p + s * s) - R) / ATMOSPHERE.rayleighScaleHeight)
    }
    const depth = (sum * 2 * S) / n
    const mie = ATMOSPHERE.mieExtinction * Math.exp(-tangent / ATMOSPHERE.mieScaleHeight) * 1e6
    expect(mie).toBeLessThan(1e-9)
    expect(t.x).toBeCloseTo(Math.exp(-ATMOSPHERE.rayleighScattering[0] * depth), 4)
    expect(t.z).toBeCloseTo(Math.exp(-ATMOSPHERE.rayleighScattering[2] * depth), 4)
    expect(t.z).toBeLessThan(t.x)
  })

  it('чем ниже касательный луч, тем меньше пропускание', () => {
    const altitude = 340_000
    const R = ATMOSPHERE.bottomRadius
    const origin = new Vector3(R_EARTH_EQ + altitude, 0, 0)
    let previous = 0
    for (const tangent of [1_000, 5_000, 10_000, 20_000, 40_000]) {
      const dip = Math.acos((R + tangent) / (R + altitude))
      const t = atmosphereTransmittance(origin, new Vector3(-Math.sin(dip), Math.cos(dip), 0))
      expect(t.y).toBeGreaterThan(previous)
      previous = t.y
    }
  })
})

describe('свет Солнца, усреднённый по диску', () => {
  const altitude = 340_000
  const R = ATMOSPHERE.bottomRadius
  const origin = new Vector3(R_EARTH_EQ + altitude, 0, 0)
  // Направление на Солнце с высотой касания центра диска h над сферой модели (h < 0 — центр за Землёй).
  const sunAt = (h: number): Vector3 => {
    const dip = Math.acos((R + h) / (R + altitude))
    return new Vector3(-Math.sin(dip), Math.cos(dip), 0)
  }

  it('высоко над краем — 1, глубоко за Землёй — 0', () => {
    expect(sunDiscTransmittance(origin, new Vector3(0, 1, 0)).toArray()).toEqual([1, 1, 1])
    expect(sunDiscTransmittance(origin, sunAt(-30_000)).toArray()).toEqual([0, 0, 0])
  })

  it('центр диска на краю Земли: свет от верхней половины, меньше, чем у её верхнего края', () => {
    const disc = sunDiscTransmittance(origin, sunAt(0))
    // Верхний край диска: луч выше центра на угловой радиус.
    const dip = Math.acos(R / (R + altitude))
    const top = atmosphereTransmittance(origin, new Vector3(-Math.sin(dip - SUN_ANGULAR_RADIUS), Math.cos(dip - SUN_ANGULAR_RADIUS), 0))
    expect(disc.x).toBeGreaterThan(0)
    expect(disc.x).toBeLessThan(top.x / 2)
    expect(disc.z).toBeLessThan(disc.x)
  })

  it('на заходе свет убывает и краснеет', () => {
    let previous = new Vector3(2, 2, 2)
    for (const h of [30_000, 15_000, 8_000, 3_000, 0, -3_000, -8_000]) {
      const t = sunDiscTransmittance(origin, sunAt(h))
      expect(t.y).toBeLessThan(previous.y)
      if (t.x > 0) expect(t.z / t.x).toBeLessThan(1)
      previous = t
    }
  })
})

describe('Луна', () => {
  it('полнолуние — 1, четверть — около 0,091 (на 2,6 звёздной величины слабее)', () => {
    const sun = new Vector3(1, 0, 0)
    expect(moonPhaseFactor(sun, new Vector3(-1, 0, 0))).toBeCloseTo(1, 12)
    const quarter = moonPhaseFactor(sun, new Vector3(0, 1, 0))
    expect(quarter).toBeCloseTo(10 ** (-0.4 * (0.026 * 90 + 4e-9 * 90 ** 4)), 12)
    expect(quarter).toBeCloseTo(0.091, 3)
    expect(moonPhaseFactor(sun, new Vector3(1, 0.1, 0).normalize())).toBeLessThan(0.002)
  })

  it('отношение освещённостей Луны и Солнца — как в takram', () => {
    expect(MOON_TO_SUN).toBe(2.5e-6)
  })
})
