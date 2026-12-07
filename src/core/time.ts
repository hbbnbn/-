/**
 * Время модели.
 *
 * Шкала — UTC. Високосные секунды и разность UT1−UTC (меньше секунды) не учитываются:
 * на картинку и динамику это не влияет.
 *
 * Юлианская дата в числе двойной точности имеет шаг около 40 микросекунд, поэтому шаги физики
 * в неё не накапливаются: текущее время хранится как «эпоха сценария + целые шаги от эпохи» (SimClock),
 * а дата собирается только для эфемерид и вывода.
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

/** Основных шагов модели в секунде модельного времени. */
export const STEPS_PER_SECOND = 120

/** Основной шаг модели, с. */
export const STEP = 1 / STEPS_PER_SECOND

/**
 * Часы модели.
 *
 * Модельное время — эпоха сценария плюс целое число основных шагов и доля следующего шага:
 * `t = (step + alpha) / STEPS_PER_SECOND` секунд от эпохи. Время выводится из счётчика шагов, а не
 * копится суммой кусков реального времени. Поэтому шаг n наступает в один и тот же момент модели,
 * какими бы кадрами к нему ни пришли, и динамика, которая шагает по счётчику, не зависит от частоты кадров.
 */
export class SimClock {
  /** Юлианская дата эпохи — момента шага 0. */
  epochJd: number
  /** Целые основные шаги от эпохи. */
  step = 0
  /** Прошедшая к кадру доля следующего шага, 0 ≤ alpha < 1. По ней кадр интерполирует динамику. */
  alpha = 0
  /** Запрошенное ускорение времени. Фактическое бывает ниже: его ограничивают динамика и бюджет кадра (`World.advance`). */
  rate = 1

  constructor(epochJd: number) {
    this.epochJd = epochJd
  }

  /** Секунды модельного времени от эпохи на текущий кадр. */
  get t(): number {
    return (this.step + this.alpha) / STEPS_PER_SECOND
  }

  /** Юлианская дата текущего кадра. */
  get jd(): number {
    return this.jdAt(this.t)
  }

  /** Юлианская дата момента `t` секунд от эпохи. */
  jdAt(t: number): number {
    return this.epochJd + t / SECONDS_PER_DAY
  }

  /**
   * Сдвигает часы на `realDt` секунд реального времени при ускорении `rate` и возвращает число пройденных
   * целых шагов. Если их больше `maxSteps`, часы проходят ровно `maxSteps`, а остаток отбрасывается:
   * модель отстаёт и ускорение фактически ниже, но шаг не растёт.
   */
  advance(realDt: number, rate = this.rate, maxSteps = Infinity): number {
    const total = this.alpha + Math.max(0, realDt * rate) * STEPS_PER_SECOND
    let whole = Math.floor(total)
    if (whole > maxSteps) {
      whole = Math.max(0, Math.floor(maxSteps))
      this.alpha = 0
    } else {
      this.alpha = total - whole
    }
    this.step += whole
    return whole
  }

  /**
   * Переход на дату: эпоха переносится на `jd`, счёт шагов начинается с нуля. Это не прокрутка:
   * динамический слой после перехода берётся заново из номинального состояния (`World.jumpTo`).
   */
  jumpTo(jd: number): void {
    this.epochJd = jd
    this.step = 0
    this.alpha = 0
  }

  /** Переносит эпоху на начало текущего шага, чтобы счётчик оставался небольшим; доля шага сохраняется. */
  rebase(): void {
    this.epochJd = this.jdAt(this.step / STEPS_PER_SECOND)
    this.step = 0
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
