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
import { SimClock, gmst } from '../core/time'
import { moonPositionEci, sunPositionEci } from './ephemeris'
import { lvlhBasis, type LvlhBasis } from './frames'
import type { OrbitSource, OrbitState } from './orbit'
import { sunVisibility } from './shadow'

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

  constructor(clock: SimClock, orbit: OrbitSource) {
    this.clock = clock
    this.orbit = orbit
    this.update()
  }

  /** Сдвигает модельное время на `realDt` секунд реального времени (с учётом ускорения) и пересчитывает мир. */
  advance(realDt: number): void {
    this.clock.advance(realDt)
    this.update()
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
