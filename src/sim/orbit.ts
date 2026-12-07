/**
 * Орбита станции.
 *
 * Модель: кеплерово движение по средним элементам с вековыми возмущениями от сжатия Земли
 * (уход узла, поворот линии апсид, поправка к среднему движению). Положение на любую дату
 * получается аналитически, без пошагового интегрирования: это нужно для ленты времени,
 * где дата меняется скачком.
 *
 * Короткопериодические колебания и торможение в атмосфере не моделируются. Ближнее относительное
 * движение (корабль, космонавт) считается отдельно, см. relative.ts, и согласовано с этой моделью
 * по построению.
 */
import { Vector3 } from 'three'
import { DEG, J2_EARTH, MU_EARTH, R_EARTH_EQ, SECONDS_PER_DAY, TAU } from '../core/constants'
import { wrapTau } from '../core/time'

export interface OrbitElements {
  /** Эпоха элементов, юлианская дата. */
  epochJd: number
  /** Большая полуось, м. */
  a: number
  /** Эксцентриситет. */
  e: number
  /** Наклонение, рад. */
  i: number
  /** Долгота восходящего узла на эпоху, рад. */
  raan: number
  /** Аргумент перигея на эпоху, рад. */
  argp: number
  /** Средняя аномалия на эпоху, рад. */
  m0: number
}

export interface OrbitState {
  /** Положение в ECI, м. */
  position: Vector3
  /** Скорость в ECI, м/с. */
  velocity: Vector3
}

/** Источник положения и скорости центра масс аппарата на произвольный момент. */
export interface OrbitSource {
  stateAt(jd: number, out: OrbitState): OrbitState
}

/** Элементы по высотам перигея и апогея над экваториальным радиусом. Углы в градусах. */
export function elementsFromAltitudes(params: {
  epochJd: number
  perigeeAltitude: number
  apogeeAltitude: number
  inclinationDeg: number
  raanDeg?: number
  argpDeg?: number
  meanAnomalyDeg?: number
}): OrbitElements {
  const rp = R_EARTH_EQ + params.perigeeAltitude
  const ra = R_EARTH_EQ + params.apogeeAltitude
  if (ra < rp) throw new Error('Апогей ниже перигея')
  return {
    epochJd: params.epochJd,
    a: (rp + ra) / 2,
    e: (ra - rp) / (ra + rp),
    i: params.inclinationDeg * DEG,
    raan: (params.raanDeg ?? 0) * DEG,
    argp: (params.argpDeg ?? 0) * DEG,
    m0: (params.meanAnomalyDeg ?? 0) * DEG,
  }
}

/** Невозмущённое среднее движение, рад/с. */
export function meanMotion(a: number): number {
  return Math.sqrt(MU_EARTH / (a * a * a))
}

/** Невозмущённый период обращения, с. */
export function keplerPeriod(a: number): number {
  return TAU / meanMotion(a)
}

/** Вековые скорости изменения элементов от второй зональной гармоники, рад/с. */
export function j2Rates(el: OrbitElements): { raanDot: number; argpDot: number; meanMotion: number } {
  const n = meanMotion(el.a)
  const p = el.a * (1 - el.e * el.e)
  const k = J2_EARTH * (R_EARTH_EQ / p) ** 2
  const cosI = Math.cos(el.i)
  const sinI2 = 1 - cosI * cosI
  return {
    raanDot: -1.5 * n * k * cosI,
    argpDot: 0.75 * n * k * (5 * cosI * cosI - 1),
    meanMotion: n * (1 + 1.5 * k * Math.sqrt(1 - el.e * el.e) * (1 - 1.5 * sinI2)),
  }
}

/** Драконический период (между прохождениями восходящего узла), с. */
export function nodalPeriod(el: OrbitElements): number {
  const r = j2Rates(el)
  return TAU / (r.meanMotion + r.argpDot)
}

/** Решение уравнения Кеплера M = E − e·sin E методом Ньютона. */
export function solveKepler(meanAnomaly: number, e: number): number {
  const m = wrapTau(meanAnomaly)
  let ecc = e < 0.8 ? m : Math.PI
  for (let iter = 0; iter < 30; iter++) {
    const f = ecc - e * Math.sin(ecc) - m
    const d = f / (1 - e * Math.cos(ecc))
    ecc -= d
    if (Math.abs(d) < 1e-14) break
  }
  return ecc
}

/** Элементы, приведённые к заданной дате (вековой уход учтён). */
export function elementsAt(el: OrbitElements, jd: number): OrbitElements {
  const dt = (jd - el.epochJd) * SECONDS_PER_DAY
  const r = j2Rates(el)
  return {
    epochJd: jd,
    a: el.a,
    e: el.e,
    i: el.i,
    raan: wrapTau(el.raan + r.raanDot * dt),
    argp: wrapTau(el.argp + r.argpDot * dt),
    m0: wrapTau(el.m0 + r.meanMotion * dt),
  }
}

/** Положение и скорость в ECI на заданную дату. */
export function propagate(el: OrbitElements, jd: number, out?: OrbitState): OrbitState {
  const state = out ?? { position: new Vector3(), velocity: new Vector3() }
  const now = elementsAt(el, jd)
  const { a, e } = now
  const ecc = solveKepler(now.m0, e)
  const cosE = Math.cos(ecc)
  const sinE = Math.sin(ecc)
  const b = a * Math.sqrt(1 - e * e)
  const r = a * (1 - e * cosE)
  const n = meanMotion(a)

  // Перифокальная система: X на перигей, Z по моменту импульса.
  const xp = a * (cosE - e)
  const yp = b * sinE
  const vxp = (-a * a * n * sinE) / r
  const vyp = (a * b * n * cosE) / r

  const cosO = Math.cos(now.raan)
  const sinO = Math.sin(now.raan)
  const cosW = Math.cos(now.argp)
  const sinW = Math.sin(now.argp)
  const cosI = Math.cos(now.i)
  const sinI = Math.sin(now.i)

  const r11 = cosO * cosW - sinO * sinW * cosI
  const r12 = -cosO * sinW - sinO * cosW * cosI
  const r21 = sinO * cosW + cosO * sinW * cosI
  const r22 = -sinO * sinW + cosO * cosW * cosI
  const r31 = sinW * sinI
  const r32 = cosW * sinI

  state.position.set(r11 * xp + r12 * yp, r21 * xp + r22 * yp, r31 * xp + r32 * yp)
  state.velocity.set(r11 * vxp + r12 * vyp, r21 * vxp + r22 * vyp, r31 * vxp + r32 * vyp)
  return state
}

/**
 * Элементы из двухстрочного набора (TLE).
 * Средние элементы TLE предназначены для модели SGP4; здесь они используются с более простой моделью,
 * что даёт ошибку положения в единицы километров — для целей проекта это несущественно.
 */
export function elementsFromTle(line1: string, line2: string): OrbitElements {
  const yy = Number(line1.slice(18, 20))
  const dayOfYear = Number(line1.slice(20, 32))
  const year = yy < 57 ? 2000 + yy : 1900 + yy
  // 0,5 января = 31 декабря предыдущего года, 12:00; юлианская дата на 0 января 0 ч:
  const jdYearStart = Date.UTC(year, 0, 1) / 86400000 + 2440587.5
  const epochJd = jdYearStart + dayOfYear - 1

  const inclination = Number(line2.slice(8, 16))
  const raan = Number(line2.slice(17, 25))
  const e = Number(`0.${line2.slice(26, 33).trim()}`)
  const argp = Number(line2.slice(34, 42))
  const meanAnomaly = Number(line2.slice(43, 51))
  const revsPerDay = Number(line2.slice(52, 63))
  if (![inclination, raan, e, argp, meanAnomaly, revsPerDay, dayOfYear].every(Number.isFinite)) {
    throw new Error('Некорректный TLE')
  }
  const n = (revsPerDay * TAU) / SECONDS_PER_DAY
  const a = Math.cbrt(MU_EARTH / (n * n))
  return {
    epochJd,
    a,
    e,
    i: inclination * DEG,
    raan: raan * DEG,
    argp: argp * DEG,
    m0: meanAnomaly * DEG,
  }
}

/** Орбита по аналитической модели (кеплерово движение с вековыми возмущениями) как источник положения. */
export class AnalyticOrbit implements OrbitSource {
  constructor(readonly elements: OrbitElements) {}

  stateAt(jd: number, out: OrbitState): OrbitState {
    return propagate(this.elements, jd, out)
  }
}
