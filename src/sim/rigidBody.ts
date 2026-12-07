/**
 * Вращение твёрдого тела.
 *
 * Ориентация — кватернион перехода из связанной системы тела в инерциальную (LIF).
 * Угловая скорость и момент сил заданы в связанной системе. Тензор инерции — в связанной системе.
 *
 * Уравнения Эйлера интегрируются методом Рунге — Кутты четвёртого порядка: свободное вращение
 * несимметричного тела (например, неуправляемой станции в 1985 г.) должно сохранять энергию и
 * кинетический момент на протяжении многих витков.
 */
import { Matrix3, Quaternion, Vector3 } from 'three'

export interface AttitudeState {
  /** Кватернион «тело → инерциальная система». */
  orientation: Quaternion
  /** Угловая скорость в связанной системе, рад/с. */
  angularVelocity: Vector3
}

export class RigidBodyAttitude implements AttitudeState {
  readonly orientation = new Quaternion()
  readonly angularVelocity = new Vector3()
  private readonly inertia = new Matrix3()
  private readonly inertiaInverse = new Matrix3()

  constructor(inertia?: Matrix3) {
    this.setInertia(inertia ?? new Matrix3().identity())
  }

  setInertia(inertia: Matrix3): void {
    this.inertia.copy(inertia)
    this.inertiaInverse.copy(inertia).invert()
  }

  /** Задать диагональный тензор инерции (главные оси совпадают со связанными), кг·м². */
  setPrincipalInertia(ixx: number, iyy: number, izz: number): void {
    this.setInertia(new Matrix3().set(ixx, 0, 0, 0, iyy, 0, 0, 0, izz))
  }

  /** Кинетический момент в связанной системе. */
  angularMomentumBody(out = new Vector3()): Vector3 {
    return out.copy(this.angularVelocity).applyMatrix3(this.inertia)
  }

  /** Кинетический момент в инерциальной системе. */
  angularMomentumInertial(out = new Vector3()): Vector3 {
    return this.angularMomentumBody(out).applyQuaternion(this.orientation)
  }

  /** Кинетическая энергия вращения, Дж. */
  rotationalEnergy(): number {
    return 0.5 * this.angularVelocity.dot(this.angularMomentumBody(scratchL))
  }

  /** Производная угловой скорости: I·ω' = τ − ω × (I·ω). */
  private angularAcceleration(omega: Vector3, torque: Vector3 | undefined, out: Vector3): Vector3 {
    scratchL.copy(omega).applyMatrix3(this.inertia)
    out.crossVectors(scratchL, omega) // −ω × L = L × ω
    if (torque) out.add(torque)
    return out.applyMatrix3(this.inertiaInverse)
  }

  /**
   * Шаг интегрирования.
   * @param torque момент сил в связанной системе, Н·м, постоянный на шаге
   */
  step(dt: number, torque?: Vector3): void {
    const w = this.angularVelocity
    // РК4 по угловой скорости.
    this.angularAcceleration(w, torque, k1)
    this.angularAcceleration(tmp.copy(w).addScaledVector(k1, dt / 2), torque, k2)
    this.angularAcceleration(tmp.copy(w).addScaledVector(k2, dt / 2), torque, k3)
    this.angularAcceleration(tmp.copy(w).addScaledVector(k3, dt), torque, k4)
    // Средняя угловая скорость на шаге для поворота ориентации.
    wMid.copy(w)
      .addScaledVector(k1, dt / 6)
      .addScaledVector(k2, dt / 6)
      .addScaledVector(k3, dt / 6)
    w.addScaledVector(k1, dt / 6)
      .addScaledVector(k2, dt / 3)
      .addScaledVector(k3, dt / 3)
      .addScaledVector(k4, dt / 6)

    // Поворот на угол |ω|·dt вокруг оси ω в связанной системе: q ← q ⊗ δq.
    const angle = wMid.length() * dt
    if (angle > 1e-14) {
      dq.setFromAxisAngle(wMid.normalize(), angle)
      this.orientation.multiply(dq).normalize()
    }
  }
}

const scratchL = new Vector3()
const k1 = new Vector3()
const k2 = new Vector3()
const k3 = new Vector3()
const k4 = new Vector3()
const tmp = new Vector3()
const wMid = new Vector3()
const dq = new Quaternion()
