/**
 * Время модели.
 *
 * Шкала — UTC. Високосные секунды и разность UT1−UTC (меньше секунды) не учитываются:
 * на картинку и динамику это не влияет.
 *
 * Юлианская дата в числе двойной точности имеет шаг около 40 микросекунд, поэтому шаги физики
 * в неё не накапливаются: текущее время хранится как «эпоха сценария + секунды от эпохи» (SimClock).
 */
import { DEG, JD_J2000, SECONDS_PER_DAY, TAU } from './constants'

/** Юлианская дата по григорианскому календарю (UTC). Месяц 1–12, день 1–31. */
export function julianDate(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): number {
  let y = year
  let m = month
  if (m <= 2) {
    y -= 1
    m += 12
  }
  const a = Math.floor(y / 100)
  const b = 2 - a + Math.floor(a / 4)
  const dayFraction = (hour + (minute + second / 60) / 60) / 24
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + dayFraction + b - 1524.5
}

export function jdFromUnixMs(ms: number): number {
  return ms / 86400000 + 2440587.5
}

export function unixMsFromJd(jd: number): number {
  return (jd - 2440587.5) * 86400000
}

/** Юлианская дата из строки ISO 8601 в UTC, например «1984-07-25T14:55:00Z». */
export function jdFromIso(iso: string): number {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) throw new Error(`Некорректная дата: ${iso}`)
  return jdFromUnixMs(ms)
}

export function isoFromJd(jd: number): string {
  return new Date(Math.round(unixMsFromJd(jd))).toISOString()
}

/** Юлианские столетия от J2000.0. */
export function centuriesSinceJ2000(jd: number): number {
  return (jd - JD_J2000) / 36525
}

/** Среднее звёздное время на Гринвиче, радианы в диапазоне [0, 2π). Формула МАС 1982 (Meeus, гл. 12). */
export function gmst(jd: number): number {
  const d = jd - JD_J2000
  const t = d / 36525
  const deg = 280.46061837 + 360.98564736629 * d + 0.000387933 * t * t - (t * t * t) / 38710000
  const wrapped = ((deg % 360) + 360) % 360
  return wrapped * DEG
}

/** Угловая скорость вращения Земли относительно звёзд, рад/с. */
export const EARTH_ROTATION_RATE = (360.98564736629 * DEG) / SECONDS_PER_DAY

/** Часы модели: эпоха сценария и секунды от неё. */
export class SimClock {
  /** Юлианская дата начала сценария. */
  epochJd: number
  /** Секунды модельного времени от эпохи. */
  t = 0
  /** Множитель ускорения времени. */
  rate = 1

  constructor(epochJd: number) {
    this.epochJd = epochJd
  }

  get jd(): number {
    return this.epochJd + this.t / SECONDS_PER_DAY
  }

  /** Сдвинуть модельное время на dt секунд реального времени с учётом ускорения. Возвращает шаг модельного времени. */
  advance(realDt: number): number {
    const dt = realDt * this.rate
    this.t += dt
    return dt
  }

  /** Перенести эпоху на текущий момент, чтобы секунды от эпохи оставались небольшими. */
  rebase(): void {
    this.epochJd = this.jd
    this.t = 0
  }

  setJd(jd: number): void {
    this.epochJd = jd
    this.t = 0
  }
}

/** Привести угол к диапазону [0, 2π). */
export function wrapTau(x: number): number {
  const r = x % TAU
  return r < 0 ? r + TAU : r
}

/** Привести угол к диапазону (−π, π]. */
export function wrapPi(x: number): number {
  let r = x % TAU
  if (r > Math.PI) r -= TAU
  else if (r <= -Math.PI) r += TAU
  return r
}
