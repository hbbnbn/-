/**
 * Мир в двойной точности: время, орбита станции, Солнце, Луна, поворот Земли и ориентация станции.
 *
 * Здесь нет ничего про рендер. Кадр строится из снимка этого состояния (см. `src/render/frame.ts`):
 * положения пересчитываются относительно камеры и только после этого уходят на видеокарту.
 *
 * Системы координат (PROMPT.md, раздел 5):
 *   ECI — инерциальная геоцентрическая;
 *   LIF — местная инерциальная: начало в центре масс станции, оси параллельны ECI;
 *   SF  — связанная со станцией: X от плоскости переднего стыковочного узла к корме,
 *         Y на «верхнюю» солнечную батарею, Z дополняет до правой тройки.
 */

import { Matrix4, Quaternion, Vector3 } from 'three'
import { R_EARTH_MEAN } from '../core/constants'
import { STEPS_PER_SECOND, SimClock, gmst } from '../core/time'
import { moonPositionEci, sunPositionEci } from './ephemeris'
import { firstTransition, type SimEvent } from './events'
import { lvlhBasis, type LvlhBasis } from './frames'
import type { OrbitSource, OrbitState } from './orbit'
import { sunVisibility } from './shadow'
import { complexAt, flagMaskAt, type ComplexState } from './timeline'

/** Наибольшее ускорение времени. */
export const MAX_RATE = 1000

/**
 * Наибольшее ускорение, при котором динамика ещё шагает основным шагом. Выше — режим «по расписанию»:
 * модули динамики шагают крупно по упрощённым моделям (`DynamicModule.coarse`).
 */
export const PER_STEP_MAX_RATE = 10

/** «До события»: часы встают за столько секунд модельного времени до события, чтобы его было видно. */
export const EVENT_LEAD = 30

/** «До события»: дальше этого срока модельного времени событие не ищется, с. */
export const SEEK_HORIZON = 86400

/** Ограничение ускорения от модуля динамики. */
export interface RateLimit {
  /** Наибольшее допустимое сейчас ускорение. */
  rate: number
  /** Ключ строки интерфейса с причиной. */
  reason: string
}

/**
 * Модуль динамического слоя: то, что интегрируется шагами (ориентация без режима, тела ближней зоны,
 * космонавт, механизмы, запасы и заряды). Всё, что вычисляется по времени напрямую (орбита, Солнце,
 * Луна, поворот Земли, ориентация по режиму), — слой по расписанию; его считает `World.update` ровно
 * на время кадра, без интерполяции.
 *
 * Правила для модуля:
 * - состояние зависит только от номера шага, начального состояния и ввода, привязанного к шагам: не от
 *   частоты кадров, рендера или DOM; в шаге память не выделяется;
 * - модуль держит состояние на шаг впереди часов: после `reset` у него есть состояния шагов 0 и 1, кадр
 *   рисуется между состояниями шагов n и n + 1 с долей `clock.alpha`;
 * - `step(t)` продвигает состояние из момента `t` (секунды от эпохи) на основной шаг; World вызывает его
 *   подряд для каждого шага, который прошли часы;
 * - при ускорении выше `PER_STEP_MAX_RATE` World вместо шагов вызывает `coarse(t, dt)`: продвинуть
 *   состояние из `t` на `dt` по упрощённой модели. Модуль, которому это недопустимо (контакт, ручное
 *   управление), заранее ограничивает ускорение через `limit()`.
 */
export interface DynamicModule {
  readonly name: string
  limit(): RateLimit | null
  step(t: number): void
  coarse(t: number, dt: number): void
  /** Номинальное состояние на дату часов: после перехода на дату и при подключении модуля. */
  reset(world: World): void
}

/** Система отсчёта, в которой задаётся положение камеры или предмета рядом со станцией. */
export type FrameId = 'station' | 'lvlh' | 'inertial'

/** Режим ориентации станции. */
export type AttitudeMode =
  /** Орбитальная ориентация: продольная ось по вектору скорости, +Y связанной системы в зенит. */
  | 'orbital'
  /** Инерциальная: ориентация не меняется относительно звёзд. */
  | 'inertial'

/** Положение и поворот системы отсчёта относительно LIF. */
export interface FramePose {
  /** Начало системы в LIF, м. */
  origin: Vector3
  /** Поворот из системы в LIF. */
  rotation: Quaternion
}

const _m = new Matrix4()
const _x = new Vector3()
const _y = new Vector3()
const _z = new Vector3()
const _sun = new Vector3()
const _state: OrbitState = { position: new Vector3(), velocity: new Vector3() }

/** Поиск событий: кусок просмотра, с (тень Земли длится не меньше получаса), и точность момента, с. */
const EVENT_CHUNK = 60
const EVENT_TOLERANCE = 1e-3

/** Бюджет времени на шаги проверяется раз в столько шагов. */
const BUDGET_CHECK_EVERY = 16

export class World {
  readonly clock: SimClock

  /** Орбита центра масс станции: исторические элементы либо аналитическая модель. */
  orbit: OrbitSource

  /** Положение и скорость центра масс станции в ECI, м и м/с. */
  readonly station: OrbitState = { position: new Vector3(), velocity: new Vector3() }

  /** Орбитальный базис станции (радиус, трансверсаль, нормаль) в осях ECI. */
  readonly lvlh: LvlhBasis = { r: new Vector3(), s: new Vector3(), w: new Vector3() }

  /** Поворот из связанной системы станции SF в инерциальные оси. */
  readonly stationAttitude = new Quaternion()

  /** Центр масс станции в SF, м. Вокруг него станция вращается, он же движется по орбите. */
  readonly stationCom = new Vector3()

  attitudeMode: AttitudeMode = 'orbital'

  /** Солнце и Луна в ECI, м. */
  readonly sun = new Vector3()
  readonly moon = new Vector3()

  /** Единичные направления от станции на Солнце и Луну в осях ECI. */
  readonly sunDirection = new Vector3()
  readonly moonDirection = new Vector3()

  /** Расстояния от станции до Солнца и Луны, м. */
  sunDistance = 0
  moonDistance = 0

  /** Доля солнечного диска, не закрытая Землёй, для центра масс станции: 0…1. */
  sunVisibility = 1

  /** Гринвичское звёздное время, рад: угол поворота ECEF относительно ECI вокруг оси Z. */
  earthRotation = 0

  /** Состав комплекса по ленте времени: корабли на узлах, идущий выход в открытый космос. */
  readonly complex: ComplexState = { front: null, aft: null, eva: null }

  /** Признаки внешнего состава станции по ленте времени, битовая маска (`src/sim/timeline.ts`). */
  flagMask = 0

  /** Модули динамического слоя в порядке шага. */
  readonly dynamics: DynamicModule[] = []

  /** Сколько основных шагов динамики допускается за один сдвиг; лишнее время отбрасывается. */
  maxStepsPerAdvance = Infinity

  /** Сколько миллисекунд процессора допускается на шаги динамики за один сдвиг. */
  budgetMs = Infinity

  /** Фактическое ускорение последнего сдвига: модельные секунды на реальную. */
  effectiveRate = 1

  /** Ключ строки с причиной, по которой фактическое ускорение ниже запрошенного, или null. */
  limitReason: string | null = null

  /** Последнее событие, на которое встали часы по команде «до события». */
  lastEvent: SimEvent | null = null

  /** Идёт поиск события: до какого момента модельного времени искать, иначе null. */
  private seekUntil: number | null = null

  constructor(clock: SimClock, orbit: OrbitSource) {
    this.clock = clock
    this.orbit = orbit
    this.update()
  }

  /** Подключает модуль динамики и ставит его в номинальное состояние на текущую дату. */
  addDynamic(module: DynamicModule): void {
    module.reset(this)
    this.dynamics.push(module)
  }

  /** Переход на дату: слой по расписанию считается на неё, динамика берётся заново из номинального состояния. */
  jumpTo(jd: number): void {
    this.clock.jumpTo(jd)
    this.seekUntil = null
    this.lastEvent = null
    for (const module of this.dynamics) module.reset(this)
    this.update()
  }

  /** Идёт ли поиск события («до восхода или захода»). */
  get seeking(): boolean {
    return this.seekUntil !== null
  }

  /**
   * «До события»: время идёт с наибольшим допустимым ускорением, пока до ближайшего восхода или захода
   * не останется `EVENT_LEAD` секунд; там часы встают точно и ускорение возвращается к 1×.
   * Повторный вызов во время поиска отменяет его.
   */
  seekEvent(): void {
    this.seekUntil = this.seekUntil === null ? this.clock.t + SEEK_HORIZON : null
  }

  /**
   * Сдвигает модельное время на `realDt` секунд реального времени и пересчитывает мир.
   *
   * Ускорение — запрошенное (`clock.rate`, при поиске события — наибольшее), сниженное до ограничений
   * модулей динамики. До `PER_STEP_MAX_RATE` модули шагают основным шагом; если шагов больше
   * `maxStepsPerAdvance` или не хватает `budgetMs`, остаток времени отбрасывается: ускорение падает,
   * а шаг не растёт. Выше — модули шагают крупно (`coarse`).
   */
  advance(realDt: number): void {
    const clock = this.clock
    const dt = Math.max(0, realDt)
    let rate = this.seekUntil !== null ? MAX_RATE : clock.rate
    let reason: string | null = null
    for (const module of this.dynamics) {
      const limit = module.limit()
      if (limit && limit.rate < rate) {
        rate = limit.rate
        reason = limit.reason
      }
    }

    const before = clock.step
    const alphaBefore = clock.alpha
    const total = alphaBefore + dt * rate * STEPS_PER_SECOND
    let whole = Math.floor(total)
    let alpha = total - whole

    if (this.seekUntil !== null) {
      const t0 = clock.t
      const t1 = (before + total) / STEPS_PER_SECOND
      const event = this.nextLightEvent(t0 + EVENT_LEAD, t1 - t0)
      if (event) {
        const land = Math.max(t0, event.t - EVENT_LEAD) * STEPS_PER_SECOND
        whole = Math.floor(land) - before
        alpha = land - Math.floor(land)
        this.lastEvent = event
        this.seekUntil = null
        clock.rate = 1
      } else if (t1 >= this.seekUntil) {
        this.seekUntil = null
        clock.rate = 1
      }
    }

    if (this.dynamics.length > 0 && whole > 0) {
      if (rate <= PER_STEP_MAX_RATE) {
        if (whole > this.maxStepsPerAdvance) {
          whole = Math.max(0, Math.floor(this.maxStepsPerAdvance))
          alpha = 0
          reason = 'rate.limit.budget'
        }
        const timed = Number.isFinite(this.budgetMs)
        const start = timed ? performance.now() : 0
        for (let i = 1; i <= whole; i++) {
          const t = (before + i) / STEPS_PER_SECOND
          for (const module of this.dynamics) module.step(t)
          if (timed && i < whole && i % BUDGET_CHECK_EVERY === 0 && performance.now() - start > this.budgetMs) {
            whole = i
            alpha = 0
            reason = 'rate.limit.budget'
            break
          }
        }
      } else {
        const t = (before + 1) / STEPS_PER_SECOND
        for (const module of this.dynamics) module.coarse(t, whole / STEPS_PER_SECOND)
      }
    }

    clock.step = before + whole
    clock.alpha = alpha
    const modelDt = (whole + alpha - alphaBefore) / STEPS_PER_SECOND
    this.effectiveRate = dt > 0 ? modelDt / dt : rate
    this.limitReason = reason
    this.update()
  }

  /** Освещена ли станция (виден ли хоть край солнечного диска) в момент `t` секунд от эпохи. */
  sunLitAt(t: number): boolean {
    const jd = this.clock.jdAt(t)
    this.orbit.stateAt(jd, _state)
    return sunVisibility(_state.position, sunPositionEci(jd, _sun)) > 0
  }

  /** Ближайший восход или заход в промежутке (from, from + span] секунд от эпохи, или null. */
  nextLightEvent(from: number, span: number): SimEvent | null {
    const lit = (t: number) => this.sunLitAt(t)
    const t = firstTransition(lit, from, from + span, EVENT_CHUNK, EVENT_TOLERANCE)
    if (t === null) return null
    return { kind: lit(t) ? 'sunrise' : 'sunset', t }
  }

  /** Пересчитывает всё производное состояние на текущий момент часов. */
  update(): void {
    const jd = this.clock.jd
    this.orbit.stateAt(jd, this.station)
    lvlhBasis(this.station.position, this.station.velocity, this.lvlh)

    sunPositionEci(jd, this.sun)
    moonPositionEci(jd, this.moon)
    this.sunDirection.subVectors(this.sun, this.station.position)
    this.sunDistance = this.sunDirection.length()
    this.sunDirection.divideScalar(this.sunDistance)
    this.moonDirection.subVectors(this.moon, this.station.position)
    this.moonDistance = this.moonDirection.length()
    this.moonDirection.divideScalar(this.moonDistance)

    this.sunVisibility = sunVisibility(this.station.position, this.sun)
    this.earthRotation = gmst(jd)
    complexAt(jd, this.complex)
    this.flagMask = flagMaskAt(jd)

    if (this.attitudeMode === 'orbital') this.orbitalAttitude(this.stationAttitude)
  }

  /**
   * Ориентация «по орбите»: передний узел смотрит вперёд по движению, «верхняя» батарея в зенит.
   * Оси SF в ECI: X = −s, Y = r, Z = w.
   */
  orbitalAttitude(out: Quaternion): Quaternion {
    _x.copy(this.lvlh.s).negate()
    _y.copy(this.lvlh.r)
    _z.copy(this.lvlh.w)
    _m.makeBasis(_x, _y, _z)
    return out.setFromRotationMatrix(_m)
  }

  /** Положение и поворот системы отсчёта относительно LIF на текущий момент. */
  framePose(frame: FrameId, out: FramePose): FramePose {
    switch (frame) {
      case 'station':
        // Начало SF отстоит от центра масс на −com (в осях SF).
        out.rotation.copy(this.stationAttitude)
        out.origin.copy(this.stationCom).negate().applyQuaternion(this.stationAttitude)
        break
      case 'lvlh':
        this.orbitalAttitude(out.rotation)
        out.origin.set(0, 0, 0)
        break
      case 'inertial':
        out.rotation.identity()
        out.origin.set(0, 0, 0)
        break
    }
    return out
  }

  /** Высота центра масс станции над средней сферой Земли, м. */
  get altitude(): number {
    return this.station.position.length() - R_EARTH_MEAN
  }
}

/** Создаёт пустую позу для повторного использования. */
export function makeFramePose(): FramePose {
  return { origin: new Vector3(), rotation: new Quaternion() }
}
