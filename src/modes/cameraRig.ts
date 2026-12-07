/**
 * Камера как физический объект мира: положение и поворот в одной из систем отсчёта
 * (связанной со станцией, орбитальной или инерциальной), в двойной точности.
 *
 * Рендер не знает о системах отсчёта: каждый кадр камера разрешается в LIF, после чего сцена
 * строится относительно неё (плавающее начало координат).
 *
 * Камера three.js смотрит вдоль своей оси −Z, ось +Y — верх кадра, +X — вправо.
 */

import { Matrix4, Quaternion, Vector3 } from 'three'
import { makeFramePose, type FrameId, type FramePose, type World } from '../sim/world'

const _m = new Matrix4()
const _pose: FramePose = makeFramePose()
const _q = new Quaternion()
const _v = new Vector3()

export class CameraRig {
  /** Система, в которой заданы `position` и `orientation`. */
  frame: FrameId = 'station'
  /** Положение камеры в системе `frame`, м. */
  readonly position = new Vector3(0, 0, 10)
  /** Поворот из осей камеры в оси системы `frame`. */
  readonly orientation = new Quaternion()
  /** Вертикальный угол поля зрения, градусы. */
  fov = 45

  /** Положение камеры в LIF, м (результат `resolve`). */
  readonly lifPosition = new Vector3()
  /** Поворот из осей камеры в оси LIF (результат `resolve`). */
  readonly lifOrientation = new Quaternion()

  /** Направляет камеру из текущего положения на точку `target` (в системе `frame`). */
  lookAt(target: Vector3, up: Vector3): this {
    _m.lookAt(this.position, target, up)
    this.orientation.setFromRotationMatrix(_m)
    return this
  }

  /** Пересчитывает положение и поворот камеры в LIF на текущий момент мира. */
  resolve(world: World): void {
    world.framePose(this.frame, _pose)
    this.lifPosition.copy(this.position).applyQuaternion(_pose.rotation).add(_pose.origin)
    this.lifOrientation.copy(_pose.rotation).multiply(this.orientation)
  }

  /**
   * Переводит камеру в другую систему отсчёта так, чтобы кадр не изменился:
   * положение и поворот пересчитываются через LIF.
   */
  setFrame(frame: FrameId, world: World): void {
    if (frame === this.frame) return
    this.resolve(world)
    world.framePose(frame, _pose)
    _q.copy(_pose.rotation).invert()
    this.position.copy(this.lifPosition).sub(_pose.origin).applyQuaternion(_q)
    this.orientation.copy(_q).multiply(this.lifOrientation)
    this.frame = frame
  }

  /** Единичный вектор «вперёд» (куда смотрит камера) в системе `frame`. */
  forward(out: Vector3): Vector3 {
    return out.set(0, 0, -1).applyQuaternion(this.orientation)
  }

  /** Сдвигает камеру на вектор, заданный в её собственных осях (вправо, вверх, назад), м. */
  translateLocal(right: number, up: number, back: number): void {
    _v.set(right, up, back).applyQuaternion(this.orientation)
    this.position.add(_v)
  }

  /** Поворачивает камеру вокруг её собственных осей: тангаж (X), рыскание (Y), крен (Z), рад. */
  rotateLocal(pitch: number, yaw: number, roll: number): void {
    if (yaw !== 0) this.orientation.multiply(_q.setFromAxisAngle(_v.set(0, 1, 0), yaw))
    if (pitch !== 0) this.orientation.multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), pitch))
    if (roll !== 0) this.orientation.multiply(_q.setFromAxisAngle(_v.set(0, 0, 1), roll))
    this.orientation.normalize()
  }

  /**
   * Облетает точку `pivot` (в системе `frame`): камера поворачивается вокруг неё на углы
   * рыскания и тангажа относительно собственных осей, сохраняя расстояние и направление взгляда на точку.
   */
  orbit(pivot: Vector3, yaw: number, pitch: number): void {
    const up = _v.set(0, 1, 0).applyQuaternion(this.orientation)
    _q.setFromAxisAngle(up, yaw)
    this.position.sub(pivot).applyQuaternion(_q).add(pivot)
    this.orientation.premultiply(_q)
    const right = _v.set(1, 0, 0).applyQuaternion(this.orientation)
    _q.setFromAxisAngle(right, pitch)
    this.position.sub(pivot).applyQuaternion(_q).add(pivot)
    this.orientation.premultiply(_q).normalize()
  }
}
