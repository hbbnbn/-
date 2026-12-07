import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { AU, DEG, MU_EARTH, RAD, R_EARTH_EQ, R_EARTH_MEAN, SECONDS_PER_DAY } from '../src/core/constants'
import { gmst, julianDate } from '../src/core/time'
import { moonPositionEci, raDec, sunPositionEci } from '../src/sim/ephemeris'
import { ecefFromGeodetic, ecefToEci, eciToEcef, geodeticFromEcef, lvlhBasis } from '../src/sim/frames'
import {
  elementsFromAltitudes,
  elementsFromTle,
  j2Rates,
  keplerPeriod,
  nodalPeriod,
  propagate,
  solveKepler,
} from '../src/sim/orbit'
import { earthAngularRadius, sunVisibility } from '../src/sim/shadow'

describe('эфемериды', () => {
  it('Солнце: Meeus, пример 25.a (13 октября 1992 г.)', () => {
    const sun = raDec(sunPositionEci(julianDate(1992, 10, 13)))
    expect(sun.ra * RAD).toBeCloseTo(198.38083, 1)
    expect(Math.abs(sun.ra * RAD - 198.38083)).toBeLessThan(0.02)
    expect(Math.abs(sun.dec * RAD - -7.78507)).toBeLessThan(0.02)
    expect(Math.abs(sun.distance / AU - 0.99766)).toBeLessThan(2e-4)
  })

  it('Луна: Meeus, пример 47.a (12 апреля 1992 г.)', () => {
    const moon = raDec(moonPositionEci(julianDate(1992, 4, 12)))
    expect(Math.abs(moon.ra * RAD - 134.68847)).toBeLessThan(0.5)
    expect(Math.abs(moon.dec * RAD - 13.768368)).toBeLessThan(0.5)
    expect(Math.abs(moon.distance - 368409.7e3)).toBeLessThan(3000e3)
  })

  it('в дни равноденствий и солнцестояний склонение Солнца правильное', () => {
    expect(Math.abs(raDec(sunPositionEci(julianDate(1984, 3, 20, 10, 24))).dec * RAD)).toBeLessThan(0.05)
    expect(raDec(sunPositionEci(julianDate(1984, 6, 21, 5, 2))).dec * RAD).toBeCloseTo(23.44, 1)
    expect(raDec(sunPositionEci(julianDate(1984, 12, 21, 16, 23))).dec * RAD).toBeCloseTo(-23.44, 1)
  })
})

describe('орбита', () => {
  const epochJd = julianDate(1984, 7, 25)
  const circular = elementsFromAltitudes({ epochJd, perigeeAltitude: 350e3, apogeeAltitude: 350e3, inclinationDeg: 51.6 })

  it('период на высоте 350 км около 91,5 минуты', () => {
    expect(keplerPeriod(circular.a)).toBeGreaterThan(5485)
    expect(keplerPeriod(circular.a)).toBeLessThan(5498)
    // Драконический период короче кеплерова на считаные секунды.
    expect(Math.abs(nodalPeriod(circular) - keplerPeriod(circular.a))).toBeLessThan(20)
  })

  it('вековой уход узла при наклонении 51,6° около −5° в сутки', () => {
    const rates = j2Rates(circular)
    const raanDegPerDay = rates.raanDot * RAD * SECONDS_PER_DAY
    expect(raanDegPerDay).toBeGreaterThan(-5.3)
    expect(raanDegPerDay).toBeLessThan(-4.9)
    const argpDegPerDay = rates.argpDot * RAD * SECONDS_PER_DAY
    expect(argpDegPerDay).toBeGreaterThan(3.4)
    expect(argpDegPerDay).toBeLessThan(4.2)
  })

  it('уравнение Кеплера решается до машинной точности', () => {
    for (const e of [0, 0.001, 0.1, 0.5, 0.9]) {
      for (let m = 0; m < 6.28; m += 0.37) {
        const ecc = solveKepler(m, e)
        expect(ecc - e * Math.sin(ecc)).toBeCloseTo(m, 11)
      }
    }
  })

  it('состояние удовлетворяет интегралу энергии, моменту импульса и наклонению', () => {
    const el = elementsFromAltitudes({
      epochJd,
      perigeeAltitude: 219e3,
      apogeeAltitude: 278e3,
      inclinationDeg: 51.6,
      raanDeg: 123,
      argpDeg: 45,
      meanAnomalyDeg: 10,
    })
    const h = new Vector3()
    for (let k = 0; k < 50; k++) {
      const jd = epochJd + (k * 137) / SECONDS_PER_DAY
      const s = propagate(el, jd)
      const r = s.position.length()
      expect(r).toBeGreaterThanOrEqual(R_EARTH_EQ + 219e3 - 1e-3)
      expect(r).toBeLessThanOrEqual(R_EARTH_EQ + 278e3 + 1e-3)
      const visViva = MU_EARTH * (2 / r - 1 / el.a)
      expect(s.velocity.lengthSq() / visViva).toBeCloseTo(1, 10)
      h.crossVectors(s.position, s.velocity)
      expect(h.length() / Math.sqrt(MU_EARTH * el.a * (1 - el.e * el.e))).toBeCloseTo(1, 10)
      expect(Math.acos(h.z / h.length()) * RAD).toBeCloseTo(51.6, 8)
    }
  })

  it('наибольшая широта трассы равна наклонению', () => {
    let maxLat = 0
    const ecef = new Vector3()
    for (let k = 0; k < 2000; k++) {
      const jd = epochJd + (k * 5.5) / SECONDS_PER_DAY
      const s = propagate(circular, jd)
      eciToEcef(s.position, jd, ecef)
      maxLat = Math.max(maxLat, Math.abs(Math.asin(ecef.z / ecef.length())) * RAD)
    }
    expect(maxLat).toBeGreaterThan(51.5)
    expect(maxLat).toBeLessThanOrEqual(51.6 + 1e-6)
  })

  it('разбор TLE', () => {
    const el = elementsFromTle(
      '1 25544U 98067A   08264.51782528 -.00002182  00000-0 -11606-4 0  2927',
      '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537',
    )
    expect(el.i * RAD).toBeCloseTo(51.6416, 4)
    expect(el.raan * RAD).toBeCloseTo(247.4627, 4)
    expect(el.e).toBeCloseTo(0.0006703, 7)
    expect(el.argp * RAD).toBeCloseTo(130.536, 4)
    expect(el.m0 * RAD).toBeCloseTo(325.0288, 4)
    expect(el.epochJd).toBeCloseTo(2454466.5 + 263.51782528, 6)
    expect(el.a).toBeGreaterThan(6.72e6)
    expect(el.a).toBeLessThan(6.74e6)
  })
})

describe('системы координат', () => {
  it('поворот ECI ↔ ECEF обратим и согласован со звёздным временем', () => {
    const jd = julianDate(1985, 6, 8, 8, 50)
    const v = new Vector3(7e6, -1e6, 2e6)
    const back = ecefToEci(eciToEcef(v, jd), jd)
    expect(back.distanceTo(v)).toBeLessThan(1e-6)
    const theta = gmst(jd)
    const x = eciToEcef(new Vector3(1, 0, 0), jd)
    expect(x.x).toBeCloseTo(Math.cos(theta), 12)
    expect(x.y).toBeCloseTo(-Math.sin(theta), 12)
  })

  it('геодезические координаты туда и обратно', () => {
    for (const [lat, lon, alt] of [
      [0, 0, 0],
      [51.6, 63.3, 350e3],
      [-45, -120, 10e3],
      [89.9, 10, 400e3],
    ] as const) {
      const g = geodeticFromEcef(ecefFromGeodetic({ latitude: lat * DEG, longitude: lon * DEG, altitude: alt }))
      expect(g.latitude * RAD).toBeCloseTo(lat, 7)
      expect(g.longitude * RAD).toBeCloseTo(lon, 7)
      expect(g.altitude).toBeCloseTo(alt, 2)
    }
  })

  it('орбитальная система — правая ортонормированная тройка', () => {
    const el = elementsFromAltitudes({
      epochJd: julianDate(1984, 7, 25),
      perigeeAltitude: 330e3,
      apogeeAltitude: 360e3,
      inclinationDeg: 51.6,
      raanDeg: 77,
      meanAnomalyDeg: 200,
    })
    const s = propagate(el, el.epochJd + 0.01)
    const b = lvlhBasis(s.position, s.velocity)
    expect(b.r.length()).toBeCloseTo(1, 12)
    expect(b.s.length()).toBeCloseTo(1, 12)
    expect(b.w.length()).toBeCloseTo(1, 12)
    expect(b.r.dot(b.s)).toBeCloseTo(0, 12)
    expect(new Vector3().crossVectors(b.r, b.s).distanceTo(b.w)).toBeLessThan(1e-12)
    // Трансверсаль смотрит в сторону движения.
    expect(b.s.dot(s.velocity)).toBeGreaterThan(0)
  })
})

describe('тень Земли', () => {
  it('на солнечной стороне свет полный, за Землёй его нет', () => {
    const sun = new Vector3(AU, 0, 0)
    expect(sunVisibility(new Vector3(R_EARTH_MEAN + 350e3, 0, 0), sun)).toBe(1)
    expect(sunVisibility(new Vector3(-(R_EARTH_MEAN + 350e3), 0, 0), sun)).toBe(0)
    expect(sunVisibility(new Vector3(0, R_EARTH_MEAN + 350e3, 0), sun)).toBe(1)
  })

  it('доля тени на витке при Солнце в плоскости орбиты около 39 %', () => {
    const sun = new Vector3(AU, 0, 0)
    const r = R_EARTH_MEAN + 350e3
    const n = 20000
    let dark = 0
    let partial = 0
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2
      const v = sunVisibility(new Vector3(r * Math.cos(a), r * Math.sin(a), 0), sun)
      if (v === 0) dark++
      else if (v < 1) partial++
    }
    const expected = Math.asin(R_EARTH_MEAN / r) / Math.PI
    expect(dark / n).toBeGreaterThan(expected - 0.004)
    expect(dark / n).toBeLessThan(expected + 0.001)
    // Полутень длится секунды: доли процента витка с каждой стороны.
    expect(partial / n).toBeGreaterThan(0.0005)
    expect(partial / n).toBeLessThan(0.006)
  })

  it('видимость меняется монотонно при входе в тень', () => {
    const sun = new Vector3(AU, 0, 0)
    const r = R_EARTH_MEAN + 350e3
    const edge = Math.PI - Math.asin(R_EARTH_MEAN / r)
    let previous = 1
    // Полутень занимает ±угловой радиус Солнца (около 4,7·10⁻³ рад) вокруг границы геометрической тени.
    for (let k = -300; k <= 300; k++) {
      const a = edge + k * 2e-5
      const v = sunVisibility(new Vector3(r * Math.cos(a), r * Math.sin(a), 0), sun)
      expect(v).toBeLessThanOrEqual(previous + 1e-12)
      previous = v
    }
    expect(previous).toBe(0)
  })

  it('угловой радиус Земли с 350 км около 71°', () => {
    expect(earthAngularRadius(R_EARTH_MEAN + 350e3) * RAD).toBeCloseTo(71.4, 0)
  })
})
