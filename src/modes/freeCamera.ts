/**
 * Свободная камера («музей»): шесть степеней свободы, без выделенного «верха».
 *
 * Мышь:  левая кнопка — облёт точки внимания; правая — осмотреться на месте;
 *        средняя или Shift+левая — сдвиг; колесо — приблизиться или отдалиться.
 * Клавиши: W/S вперёд и назад, A/D влево и вправо, R/F вверх и вниз, Q/E крен;
 *        Shift ускоряет в пять раз, Alt замедляет в пять раз.
 *
 * Точка внимания всегда лежит на оси взгляда на расстоянии `pivotDistance`; скорость полёта
 * пропорциональна этому расстоянию, поэтому вблизи детали камера движется медленно, издалека — быстро.
 */

import { Vector3 } from 'three'
import type { CameraRig } from './cameraRig'

const _pivot = new Vector3()
const _fwd = new Vector3()

export class FreeCameraController {
  /** Расстояние от камеры до точки внимания, м. */
  pivotDistance = 20
  /** Наименьшее расстояние до точки внимания, м. */
  minDistance = 0.05
  /** Доля расстояния до точки внимания, пролетаемая за секунду. */
  speedFactor = 0.6
  /** Чувствительность мыши, рад на пиксель. */
  lookSensitivity = 0.0035

  enabled = true

  private readonly keys = new Set<string>()
  private readonly velocity = new Vector3()
  private rollRate = 0
  private dragButton = -1
  private dragShift = false
  private readonly cleanup: (() => void)[] = []

  constructor(
    readonly rig: CameraRig,
    readonly element: HTMLElement,
  ) {
    const on = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement | Window,
      type: K,
      handler: (e: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ): void => {
      target.addEventListener(type, handler as EventListener, options)
      this.cleanup.push(() => target.removeEventListener(type, handler as EventListener, options))
    }

    on(element, 'contextmenu', (e) => e.preventDefault())
    on(element, 'pointerdown', (e) => {
      if (!this.enabled) return
      this.dragButton = e.button
      this.dragShift = e.shiftKey
      element.setPointerCapture(e.pointerId)
    })
    on(element, 'pointerup', (e) => {
      this.dragButton = -1
      if (element.hasPointerCapture(e.pointerId)) element.releasePointerCapture(e.pointerId)
    })
    on(element, 'pointermove', (e) => {
      if (!this.enabled || this.dragButton < 0) return
      this.drag(e.movementX, e.movementY)
    })
    on(
      element,
      'wheel',
      (e) => {
        if (!this.enabled) return
        e.preventDefault()
        this.dolly(Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 240) * 0.0015))
      },
      { passive: false },
    )
    on(window, 'keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      this.keys.add(e.code)
    })
    on(window, 'keyup', (e) => this.keys.delete(e.code))
    on(window, 'blur', () => this.keys.clear())
  }

  /** Точка внимания в системе отсчёта камеры. */
  pivot(out: Vector3): Vector3 {
    return out.copy(this.rig.position).addScaledVector(this.rig.forward(_fwd), this.pivotDistance)
  }

  /** Устанавливает расстояние до точки внимания по заданной точке (в системе отсчёта камеры). */
  setPivotFrom(target: Vector3): void {
    this.pivotDistance = Math.max(this.minDistance, target.distanceTo(this.rig.position))
  }

  private drag(dx: number, dy: number): void {
    const s = this.lookSensitivity
    if (this.dragButton === 2) {
      // Осмотреться: угол поворота уменьшается вместе с полем зрения, чтобы на длинном фокусе не дёргало.
      const k = s * (this.rig.fov / 45)
      this.rig.rotateLocal(-dy * k, -dx * k, 0)
    } else if (this.dragButton === 1 || (this.dragButton === 0 && this.dragShift)) {
      const k = (2 * Math.tan((this.rig.fov * Math.PI) / 360) * this.pivotDistance) / Math.max(1, this.element.clientHeight)
      this.rig.translateLocal(-dx * k, dy * k, 0)
    } else if (this.dragButton === 0) {
      this.rig.orbit(this.pivot(_pivot), -dx * s, -dy * s)
    }
  }

  private dolly(factor: number): void {
    const next = Math.max(this.minDistance, this.pivotDistance * factor)
    this.rig.translateLocal(0, 0, next - this.pivotDistance)
    this.pivotDistance = next
  }

  private axis(positive: string, negative: string): number {
    return (this.keys.has(positive) ? 1 : 0) - (this.keys.has(negative) ? 1 : 0)
  }

  /** Шаг управления; `dt` — реальное время кадра, с. */
  update(dt: number): void {
    if (!this.enabled || dt <= 0) return
    let speed = Math.max(0.05, this.pivotDistance * this.speedFactor)
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) speed *= 5
    if (this.keys.has('AltLeft') || this.keys.has('AltRight')) speed *= 0.2

    const tx = this.axis('KeyD', 'KeyA') * speed
    const ty = this.axis('KeyR', 'KeyF') * speed
    const tz = this.axis('KeyS', 'KeyW') * speed
    const blend = 1 - Math.exp(-dt * 8)
    this.velocity.x += (tx - this.velocity.x) * blend
    this.velocity.y += (ty - this.velocity.y) * blend
    this.velocity.z += (tz - this.velocity.z) * blend
    if (this.velocity.lengthSq() > 1e-10) {
      this.rig.translateLocal(this.velocity.x * dt, this.velocity.y * dt, this.velocity.z * dt)
    }

    const rollTarget = this.axis('KeyQ', 'KeyE') * 0.8
    this.rollRate += (rollTarget - this.rollRate) * blend
    if (Math.abs(this.rollRate) > 1e-5) this.rig.rotateLocal(0, 0, this.rollRate * dt)
  }

  dispose(): void {
    for (const fn of this.cleanup) fn()
    this.cleanup.length = 0
  }
}
