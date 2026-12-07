/**
 * Приложение: связывает мир, камеру, рендерер и интерфейс; ведёт цикл кадров.
 */

import { Vector2, Vector3 } from 'three'
import { jdFromIso, SimClock } from '../core/time'
import { buildStationMockup, MOCKUP } from '../craft/salyut7/mockup'
import { CameraRig } from '../modes/cameraRig'
import { FreeCameraController } from '../modes/freeCamera'
import { Engine } from '../render/engine'
import { ExposureAdapter } from '../render/exposure'
import { elementsFromAltitudes } from '../sim/orbit'
import { World } from '../sim/world'
import { Hud } from '../ui/hud'
import type { UrlState } from './urlState'

/** Сколько кадров отрисовать в режиме съёмки, прежде чем объявить кадр готовым. */
const SHOT_FRAMES = 4

const TIME_RATES = [0, 0.1, 1, 10, 100, 1000] as const

export interface ShotResult {
  backend: string
  width: number
  height: number
  triangles: number
  drawCalls: number
  ev100: number
  jd: number
  altitudeKm: number
  sunVisibility: number
}

export class App {
  readonly world: World
  readonly engine: Engine
  readonly rig = new CameraRig()
  readonly controller: FreeCameraController
  readonly exposure: ExposureAdapter
  readonly hud: Hud | null

  private lastTime = 0
  private paused = false

  private constructor(
    readonly canvas: HTMLCanvasElement,
    readonly state: UrlState,
    engine: Engine,
  ) {
    this.engine = engine

    // Предварительная орбита: высоты и наклонение характерны для «Салюта-7»; точные элементы на каждую
    // дату придут из досье 03 и 11 вместе с лентой времени (этап M4).
    const clock = new SimClock(jdFromIso(state.t))
    clock.rate = state.shot ? 0 : state.rate
    this.world = new World(
      clock,
      elementsFromAltitudes({
        epochJd: jdFromIso('1984-07-25T12:00:00Z'),
        perigeeAltitude: 340e3,
        apogeeAltitude: 360e3,
        inclinationDeg: 51.6,
        raanDeg: 140,
        argpDeg: 0,
        meanAnomalyDeg: 0,
      }),
    )
    this.world.stationCom.set((MOCKUP.x.frontPlane + MOCKUP.x.aftPlane) / 2, 0, 0)
    this.world.update()

    engine.stationRoot.add(buildStationMockup(1))

    const rig = this.rig
    rig.frame = state.frame
    rig.position.fromArray(state.pos)
    rig.fov = state.fov
    const target = new Vector3().fromArray(state.tgt)
    rig.lookAt(target, new Vector3().fromArray(state.up))

    this.controller = new FreeCameraController(rig, canvas)
    this.controller.setPivotFrom(target)

    this.exposure = new ExposureAdapter(this.targetEv())
    this.hud = state.ui && !state.shot ? new Hud(this) : null

    window.addEventListener('keydown', (e) => this.onKey(e))
    window.addEventListener('resize', () => this.resize())
    this.resize()
  }

  static async create(canvas: HTMLCanvasElement, state: UrlState): Promise<App> {
    const engine = await Engine.create({
      canvas,
      backend: state.backend,
      antialias: state.q !== 'low',
      shadowMapSize: state.q === 'ultra' ? 8192 : state.q === 'high' ? 4096 : 2048,
    })
    return new App(canvas, state, engine)
  }

  /**
   * Целевая экспозиция. Пока по простому правилу: на Солнце — как для съёмки при ярком солнце,
   * в тени Земли — под ночную сторону. Замер по кадру появится вместе с постобработкой.
   */
  private targetEv(): number {
    if (this.state.ev !== 'auto') return this.state.ev
    const lit = this.world.sunVisibility
    return 3 + (14.7 - 3) * Math.pow(lit, 0.25)
  }

  private resize(): void {
    const fixed = this.state.w !== null && this.state.h !== null
    const width = fixed ? this.state.w! : window.innerWidth
    const height = fixed ? this.state.h! : window.innerHeight
    const ratio = fixed ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.style.width = `${width}px`
    this.canvas.style.height = `${height}px`
    this.engine.setSize(width, height, ratio)
  }

  private onKey(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement) return
    const clock = this.world.clock
    switch (e.code) {
      case 'KeyP':
        this.paused = !this.paused
        break
      case 'BracketLeft':
      case 'BracketRight': {
        const i = TIME_RATES.findIndex((r) => r >= clock.rate)
        const next = Math.min(TIME_RATES.length - 1, Math.max(1, (i < 0 ? 2 : i) + (e.code === 'BracketRight' ? 1 : -1)))
        clock.rate = TIME_RATES[next] ?? 1
        break
      }
      case 'KeyH':
        this.hud?.toggle()
        break
    }
  }

  /** Один кадр: `dt` — реальное время, с. */
  frame(dt: number): void {
    this.controller.update(dt)
    if (!this.paused) this.world.advance(dt)
    this.engine.ev100 = this.exposure.update(this.targetEv(), dt, this.state.shot)
    this.engine.sync(this.world, this.rig)
    this.engine.render()
  }

  /** Обычный режим: цикл кадров по таймеру браузера. */
  start(): void {
    this.lastTime = performance.now()
    void this.engine.renderer.setAnimationLoop((now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000))
      this.engine.stats.frameMs += (now - this.lastTime - this.engine.stats.frameMs) * 0.1
      this.lastTime = now
      this.frame(dt)
      this.hud?.update()
    })
  }

  /**
   * Режим съёмки: время заморожено, отрисовывается фиксированное число кадров (чтобы успели собраться
   * шейдеры и обновиться тени), затем возвращаются сведения о кадре.
   */
  async shoot(): Promise<ShotResult> {
    for (let i = 0; i < SHOT_FRAMES; i++) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      this.frame(0)
      await this.engine.finish()
    }
    const size = this.engine.renderer.getDrawingBufferSize(new Vector2())
    return {
      backend: this.engine.backend,
      width: size.x,
      height: size.y,
      triangles: this.engine.stats.triangles,
      drawCalls: this.engine.stats.drawCalls,
      ev100: this.engine.ev100,
      jd: this.world.clock.jd,
      altitudeKm: this.world.altitude / 1000,
      sunVisibility: this.world.sunVisibility,
    }
  }
}
