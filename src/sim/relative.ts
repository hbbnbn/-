/**
 * Относительное движение вблизи станции.
 *
 * Расчёт ведётся в местной инерциальной системе (LIF): начало в центре масс станции, оси параллельны ECI.
 * Начало системы свободно падает вместе со станцией, поэтому на свободное тело со смещением ρ действует
 * только приливная разность притяжений:
 *
 *     a(ρ) = g(r_ст + ρ) − g(r_ст),   g(r) = −μ·r / |r|³
 *
 * Разность вычисляется напрямую в двойной точности (погрешность порядка 1e-15 м/с²). Это точное
 * относительное движение в поле центральной силы, без линеаризации; при ρ = 0 ускорение равно нулю,
 * так что модель согласована с аналитической орбитой станции по построению.
 */
import { Vector3 } from 'three'
import { MU_EARTH } from '../core/constants'

const scratchA = new Vector3()

/** Ускорение свободного падения в центральном поле Земли, м/с². */
export function gravity(position: Vector3, out = new Vector3()): Vector3 {
  const r2 = position.lengthSq()
  const k = -MU_EARTH / (r2 * Math.sqrt(r2))
  return out.copy(position).multiplyScalar(k)
}

/** Приливное ускорение в LIF для тела со смещением rho от центра масс станции. */
export function tidalAcceleration(stationPosition: Vector3, rho: Vector3, out = new Vector3()): Vector3 {
  scratchA.addVectors(stationPosition, rho)
  gravity(scratchA, out)
  gravity(stationPosition, scratchA)
  return out.sub(scratchA)
}

export interface FreeBodyState {
  /** Положение в LIF, м. */
  position: Vector3
  /** Скорость в LIF, м/с. */
  velocity: Vector3
}

const a0 = new Vector3()
const a1 = new Vector3()

/**
 * Шаг свободного тела в LIF методом Верле в скоростной форме (симплектический, второй порядок).
 *
 * @param stationBefore положение станции в ECI в начале шага
 * @param stationAfter  положение станции в ECI в конце шага
 * @param extraAcceleration постоянное на шаге ускорение от негравитационных сил (тяга, фал), м/с²
 */
export function stepFreeBody(
  state: FreeBodyState,
  dt: number,
  stationBefore: Vector3,
  stationAfter: Vector3,
  extraAcceleration?: Vector3,
): void {
  tidalAcceleration(stationBefore, state.position, a0)
  if (extraAcceleration) a0.add(extraAcceleration)
  state.position.addScaledVector(state.velocity, dt).addScaledVector(a0, 0.5 * dt * dt)
  tidalAcceleration(stationAfter, state.position, a1)
  if (extraAcceleration) a1.add(extraAcceleration)
  state.velocity.addScaledVector(a0, 0.5 * dt).addScaledVector(a1, 0.5 * dt)
}
