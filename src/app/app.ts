/**
 * Приложение: связывает мир, камеру, рендерер и интерфейс; ведёт цикл кадров.
 */

import { Box3, Quaternion, Vector2, Vector3 } from 'three'
import { jdFromIso, SimClock } from '../core/time'
import { CraftView } from '../craft/assembly'
import { buildCraft } from '../craft/build'
import type { ComplexConfig } from '../craft/part'
import { getCraft } from '../craft/registry'
import { SALYUT7_ARRAY_MOUNTS, salyut7 } from '../craft/salyut7'
import { S7_X } from '../craft/salyut7/dims'
import { QUALITY } from '../render/quality'
import { CameraRig } from '../modes/cameraRig'
import { FreeCameraController } from '../modes/freeCamera'
import { Engine } from '../render/engine'
import { ExposureAdapter } from '../render/exposure'
import { ElementArchive } from '../sim/elementArchive'
import { AnalyticOrbit, elementsFromAltitudes, type OrbitSource } from '../sim/orbit'
import { trackingAngle } from '../sim/solarTracking'
import { World } from '../sim/world'
import { Hud } from '../ui/hud'
import { Inspector, type Selection } from '../ui/inspect'
import type { UrlState } from './urlState'

/** Сколько кадров отрисовать в режиме съёмки, прежде чем объявить кадр готовым. */
const SHOT_FRAMES = 4

const TIME_RATES = [0, 0.1, 1, 10, 100, 1000] as const

const _sun = new Vector3()
const _axis = new Vector3()
const _normal = new Vector3()
const _q = new Quaternion()

/**
 * Орбита станции: исторические элементы из архива; если архив не загрузился — круговая орбита
 * с характерными для «Салюта-7» высотой и наклонением (и предупреждение в консоли).
 */
async function loadOrbit(): Promise<OrbitSource> {
  try {
    const response = await fetch(new URL('assets/data/salyut7-elements.bin', document.baseURI))
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return ElementArchive.fromBuffer(await response.arrayBuffer())
  } catch (error) {
    console.warn('Архив орбитальных элементов не загружен, используется условная орбита:', error)
    return new AnalyticOrbit(
      elementsFromAltitudes({
        epochJd: jdFromIso('1984-07-25T12:00:00Z'),
        perigeeAltitude: 340e3,
        apogeeAltitude: 360e3,
        inclinationDeg: 51.6,
        raanDeg: 140,
      }),
    )
  }
}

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
  readonly inspector: Inspector | null
  /** Показываемый аппарат: станция либо, в режиме просмотра деталей, любой другой из реестра. */
  readonly station: CraftView

  private lastTime = 0
  private paused = false

  private constructor(
    readonly canvas: HTMLCanvasElement,
    readonly state: UrlState,
    engine: Engine,
    orbit: OrbitSource,
  ) {
    this.engine = engine

    const clock = new SimClock(jdFromIso(state.t))
    clock.rate = state.shot ? 0 : state.rate
    this.world = new World(clock, orbit)
    this.world.stationCom.set((S7_X.frontPlane + S7_X.aftPlane) / 2, 0, 0)
    this.world.update()

    const craft = getCraft(state.craft)
    const config: ComplexConfig = { jd: clock.jd, flags: new Set() }
    const only = state.only
    this.station = new CraftView(craft)
    this.station.setBuilt(
      buildCraft(craft, config, state.lod === 'auto' ? 1 : state.lod, {
        filter: only.length > 0 ? (part) => only.some((prefix) => part.id.startsWith(prefix)) : undefined,
      }),
    )
    engine.stationRoot.add(this.station.root)

    const rig = this.rig
    rig.frame = state.frame
    rig.position.fromArray(state.pos)
    rig.fov = state.fov
    const target = new Vector3().fromArray(state.tgt)
    if (state.fit) {
      // Камера ставится по габаритам показанного: вся геометрия в кадре, взгляд вдоль −dir.
      this.station.root.updateMatrixWorld(true)
      const box = new Box3().setFromObject(this.station.root)
      if (!box.isEmpty()) {
        const radius = Math.max(0.01, box.getSize(new Vector3()).length() / 2)
        const dir = new Vector3().fromArray(state.dir)
        if (dir.lengthSq() < 1e-12) dir.set(0, 0, 1)
        dir.normalize()
        const halfFov = (Math.min(rig.fov, rig.fov * (state.w && state.h ? state.w / state.h : 1.6)) * Math.PI) / 360
        box.getCenter(target)
        rig.frame = 'station'
        rig.position.copy(target).addScaledVector(dir, (radius / Math.sin(halfFov)) * 1.05)
      }
    }
    rig.lookAt(target, new Vector3().fromArray(state.up))

    this.controller = new FreeCameraController(rig, canvas)
    this.controller.setPivotFrom(target)

    this.exposure = new ExposureAdapter(this.targetEv())
    this.hud = state.ui && !state.shot ? new Hud(this) : null
    this.inspector = state.ui && !state.shot ? new Inspector(this) : null

    window.addEventListener('keydown', (e) => this.onKey(e))
    window.addEventListener('resize', () => this.resize())
    this.resize()
  }

  static async create(canvas: HTMLCanvasElement, state: UrlState): Promise<App> {
    const engine = await Engine.create({
      canvas,
      backend: state.backend,
      quality: QUALITY[state.q],
      studio: state.sky === 'studio',
    })
    return new App(canvas, state, engine, await loadOrbit())
  }

  /**
   * Целевая экспозиция. Пока по простому правилу: на Солнце — как для съёмки при ярком солнце,
   * в тени Земли — под ночную сторону. Замер по кадру появится вместе с постобработкой.
   */
  private targetEv(): number {
    if (this.state.ev !== 'auto') return this.state.ev
    const lit = this.engine.studio ? 1 : this.world.sunVisibility
    return 3 + (14.7 - 3) * Math.pow(lit, 0.25)
  }

  private resize(): void {
    const fixed = this.state.w !== null && this.state.h !== null
    const width = fixed ? this.state.w! : window.innerWidth
    const height = fixed ? this.state.h! : window.innerHeight
    const ratio = fixed ? 1 : Math.min(window.devicePixelRatio || 1, this.engine.quality.maxPixelRatio)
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
      case 'KeyL':
        if (this.inspector) this.inspector.enabled = !this.inspector.enabled
        break
      case 'Escape':
        this.inspector?.close()
        break
    }
  }

  /** Деталь под точкой холста (пиксели CSS от левого верхнего угла) или null, если там пусто. */
  async pickPart(x: number, y: number): Promise<Selection | null> {
    const hit = await this.engine.pick(x, y)
    if (!hit) return null
    const view = hit.object.userData.craftView as CraftView | undefined
    const part = view?.partAt(hit.partIndex)
    return view && part ? { view, index: hit.partIndex, part } : null
  }

  /** Поворачивает солнечные батареи рабочей стороной к Солнцу. */
  private trackSun(): void {
    // Направление на Солнце в связанной системе станции.
    const sun = _sun.copy(this.world.sunDirection).applyQuaternion(_q.copy(this.world.stationAttitude).invert())
    if (this.station.craft !== salyut7 || this.engine.studio) return
    for (const id of SALYUT7_ARRAY_MOUNTS) {
      const mount = salyut7.mounts.find((m) => m.id === id)
      if (!mount) continue
      _axis.set(0, 1, 0).transformDirection(mount.matrix)
      _normal.set(0, 0, 1).transformDirection(mount.matrix)
      this.station.setJoint(id, trackingAngle(_axis, _normal, sun, this.station.joint(id)))
    }
  }

  /**
   * Свет в режиме просмотра деталей: по умолчанию «из-за левого плеча» камеры и сверху, так что
   * рельеф читается при любом ракурсе; параметр `sun` задаёт направление в системе аппарата.
   */
  private placeKeyLight(): void {
    this.rig.resolve(this.world)
    const key = this.engine.keyLight
    if (this.state.sun) key.fromArray(this.state.sun).normalize().applyQuaternion(this.world.stationAttitude)
    else key.set(-0.5, 0.6, 0.62).normalize().applyQuaternion(this.rig.lifOrientation)
  }

  /** Один кадр: `dt` — реальное время, с. */
  frame(dt: number): void {
    this.controller.update(dt)
    if (!this.paused) this.world.advance(dt)
    this.trackSun()
    this.engine.ev100 = this.exposure.update(this.targetEv(), dt, this.state.shot)
    if (this.engine.studio) this.placeKeyLight()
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
