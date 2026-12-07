/**
 * Приложение: связывает мир, камеру, рендерер и интерфейс; ведёт цикл кадров.
 */

import { Box3, Matrix4, Quaternion, Vector2, Vector3 } from 'three'
import { isoFromJd, jdFromIso, SimClock } from '../core/time'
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
import { flagsFromMask, hasFlag } from '../sim/timeline'
import { World } from '../sim/world'
import { showFatal } from '../ui/fatal'
import { Hud } from '../ui/hud'
import { t } from '../ui/i18n'
import { Inspector, type Selection } from '../ui/inspect'
import { Readiness } from './readiness'
import { DEFAULT_STATE, formatUrlState, type UrlState } from './urlState'

/** Сколько кадров отрисовать в режиме съёмки, прежде чем объявить кадр готовым. */
const SHOT_FRAMES = 4

/** Сколько ждать окончания фоновой работы в режиме съёмки, мс. */
const SHOT_READY_TIMEOUT = 120000

/** Как часто адрес страницы догоняет текущий вид, мс. */
const URL_SYNC_INTERVAL = 1500

/** Ключ в sessionStorage: когда последний раз перезапускались после потери видеокарты. */
const DEVICE_LOST_KEY = 'salyut7.deviceLostAt'

const TIME_RATES = [0, 0.1, 1, 10, 100, 1000] as const

/**
 * Бюджет динамики на кадр: не больше двух секунд модельного времени основными шагами и не больше 2 мс
 * процессора. Причина: шаги делят кадр с подготовкой рендера, а в VR кадр длится 11 мс.
 */
const MAX_STEPS_PER_FRAME = 240
const SIM_BUDGET_MS = 2

/**
 * Углы батарей «мёртвой станции», рад от нулевого положения привода. Батареи стояли под разными углами
 * (досье 03, раздел 3, снимок P1: обе боковые видны рабочей стороной с камеры сзади-снизу). 8 июня две
 * панели расходились на ≈80° (досье 11, раздел 5.5); 9 июня экипаж доложил, что батарея по правому борту
 * (плоскость IV) направлена «вниз», и левая «тоже вниз» (досье 04, раздел 1.2 [A]; досье 11, раздел 6.3).
 * Нормаль рабочей стороны: (sin θ, −cos θ, 0) у батареи азимута 90°, (sin θ, cos θ, 0) у азимута 270°.
 * При −0,6 и 2,3 обе смотрят к плоскости I и расходятся на ≈82°. Сами углы не сообщались, «вниз» = «к
 * плоскости I» — оценка [D]; строка «Углы замёрзших батарей» в docs/accuracy.md.
 */
const FROZEN_ARRAY_ANGLES: Readonly<Record<string, number>> = {
  'salyut7.array.dorsal': 0.35,
  'salyut7.array.port': -0.6,
  'salyut7.array.starboard': 2.3,
}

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
  depthMode: string
  width: number
  height: number
  triangles: number
  drawCalls: number
  ev100: number
  jd: number
  altitudeKm: number
  sunVisibility: number
  /** Сколько кадров отрисовано до готовности. */
  frames: number
  /** Время от начала съёмки до готовности, мс. */
  ms: number
  /** Память видеокарты по учёту three.js, байты и количества. */
  memory: {
    total: number
    textures: number
    texturesSize: number
    geometries: number
    attributesSize: number
    indexAttributesSize: number
    programs: number
    renderTargets: number
  }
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

  /** Незаконченная фоновая работа (загрузка, генерация, запекание): съёмка ждёт её окончания. */
  readonly readiness = new Readiness()

  private lastTime = 0
  /** Маска признаков состава, под которую построен показываемый аппарат. */
  private builtMask = -1
  /** Время остановлено клавишей P. */
  paused = false
  private urlQuery = ''
  private urlSyncedAt = 0
  /** Снимает обработчики событий окна при `dispose`. */
  private readonly listeners = new AbortController()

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
    this.world.maxStepsPerAdvance = MAX_STEPS_PER_FRAME
    this.world.budgetMs = SIM_BUDGET_MS
    this.world.stationCom.set((S7_X.frontPlane + S7_X.aftPlane) / 2, 0, 0)
    this.world.update()

    this.station = new CraftView(getCraft(state.craft))
    // Сначала в сцену, потом сборка: по собранному подгоняется область карты теней.
    engine.stationRoot.add(this.station.root)
    this.buildStation()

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
        const aspect = state.crop ? state.crop[0] / state.crop[1] : state.w && state.h ? state.w / state.h : 1.6
        const halfFov = (Math.min(rig.fov, rig.fov * aspect) * Math.PI) / 360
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

    engine.renderer.onDeviceLost = (info) => this.onDeviceLost(info.message, info.reason ?? '')

    const signal = this.listeners.signal
    window.addEventListener('keydown', (e) => this.onKey(e), { signal })
    window.addEventListener('resize', () => this.resize(), { signal })
    this.resize()
  }

  static async create(canvas: HTMLCanvasElement, state: UrlState, options: { trackTimestamp?: boolean } = {}): Promise<App> {
    const engine = await Engine.create({
      canvas,
      backend: state.backend,
      depth: state.depth,
      quality: QUALITY[state.q],
      studio: state.sky === 'studio',
      trackTimestamp: options.trackTimestamp === true,
    })
    return new App(canvas, state, engine, await loadOrbit())
  }

  /** Останавливает цикл кадров, снимает обработчики и освобождает видеокарту. */
  dispose(): void {
    void this.engine.renderer.setAnimationLoop(null)
    this.listeners.abort()
    this.controller.dispose()
    this.inspector?.dispose()
    this.station.dispose()
    this.engine.dispose()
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
    this.engine.setSize(width, height, ratio, fixed ? this.state.crop : null)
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
        if (this.world.seeking) this.world.seekEvent()
        const i = TIME_RATES.findIndex((r) => r >= clock.rate)
        const next = Math.min(TIME_RATES.length - 1, Math.max(1, (i < 0 ? 2 : i) + (e.code === 'BracketRight' ? 1 : -1)))
        clock.rate = TIME_RATES[next] ?? 1
        break
      }
      case 'KeyN':
        this.paused = false
        this.world.seekEvent()
        break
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

  /**
   * Переставляет вид без перезапуска: момент времени, система отсчёта, положение камеры, точка
   * внимания, верх кадра, угол поля зрения; экспозиция сразу встаёт на целевую. Нужен
   * диагностике и будущим закладкам.
   */
  applyView(view: Pick<UrlState, 't' | 'frame' | 'pos' | 'tgt' | 'up' | 'fov'>): void {
    this.world.jumpTo(jdFromIso(view.t))
    const rig = this.rig
    rig.frame = view.frame
    rig.position.fromArray(view.pos)
    rig.fov = view.fov
    const target = new Vector3().fromArray(view.tgt)
    rig.lookAt(target, new Vector3().fromArray(view.up))
    this.controller.setPivotFrom(target)
    this.exposure.update(this.targetEv(), 0, true)
  }

  /** Деталь под точкой холста (пиксели CSS от левого верхнего угла) или null, если там пусто. */
  async pickPart(x: number, y: number): Promise<Selection | null> {
    const hit = await this.engine.pick(x, y)
    if (!hit) return null
    const view = hit.object.userData.craftView as CraftView | undefined
    const part = view?.partAt(hit.partIndex)
    return view && part ? { view, index: hit.partIndex, part } : null
  }

  /**
   * Строит показываемый аппарат под состав комплекса на текущий момент ленты времени. Вызывается при
   * запуске и когда меняется набор признаков состава (выход поставил панели, сняли прибор и т. п.).
   * Сборка синхронная: пока аппарат — макет, она занимает миллисекунды; тяжёлая сборка уйдёт в поток.
   */
  private buildStation(): void {
    const mask = this.world.flagMask
    const config: ComplexConfig = { jd: this.world.clock.jd, flags: flagsFromMask(mask) }
    const only = this.state.only
    this.station.setBuilt(
      buildCraft(this.station.craft, config, this.state.lod === 'auto' ? 1 : this.state.lod, {
        filter: only.length > 0 ? (part) => only.some((prefix) => part.id.startsWith(prefix)) : undefined,
      }),
    )
    this.builtMask = mask
    // Новый состав — новые габариты: карта теней всего комплекса должна накрывать его целиком.
    this.engine.fitShadowArea(this.world.stationCom)
  }

  /**
   * Поворачивает солнечные батареи рабочей стороной к Солнцу. На «мёртвой станции» (признак
   * `array.frozen`, 11 февраля — 19 июня 1985 г.: команды на приводы пошли только с вечера 13 июня,
   * досье 11, раздел 6.3) батареи стоят под разными углами и не следят за Солнцем. Подпись «нет питания»
   * в индикации идёт по другому признаку, `power.off`, который кончается раньше.
   */
  private trackSun(): void {
    // Направление на Солнце в связанной системе станции.
    const sun = _sun.copy(this.world.sunDirection).applyQuaternion(_q.copy(this.world.stationAttitude).invert())
    if (this.station.craft !== salyut7 || this.engine.studio) return
    if (hasFlag(this.world.flagMask, 'array.frozen')) {
      for (const id of SALYUT7_ARRAY_MOUNTS) this.station.setJoint(id, FROZEN_ARRAY_ANGLES[id] ?? 0)
      return
    }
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
   * Свет по умолчанию поворачивается вместе с камерой, а с ним и оси карт теней: привязка карт
   * к сетке текселей (sunShadow.ts) при облёте не держит, и край тени слегка мерцает. Для просмотра
   * деталей это приемлемо; с параметром `sun` оси карт неподвижны.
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
    if (this.world.flagMask !== this.builtMask) this.buildStation()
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
      if (now - this.urlSyncedAt > URL_SYNC_INTERVAL) this.syncUrl(now)
    })
  }

  /**
   * Текущее состояние в виде параметров адреса: момент времени, ускорение, система отсчёта,
   * положение камеры, точка внимания и верх кадра. По такому адресу открывается тот же вид.
   */
  currentUrlState(): UrlState {
    const rig = this.rig
    const target = this.controller.pivot(new Vector3())
    // Верх кадра записывается, только если камера завалена относительно обычного верха:
    // иначе поворот однозначно восстанавливается по положению и точке внимания.
    const plainUp = new Vector3().fromArray(DEFAULT_STATE.up)
    const plain = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(rig.position, target, plainUp))
    const up = plain.angleTo(rig.orientation) < 1e-4 ? plainUp : new Vector3(0, 1, 0).applyQuaternion(rig.orientation)
    const r3 = (v: Vector3, k: number): [number, number, number] => [
      Math.round(v.x * k) / k,
      Math.round(v.y * k) / k,
      Math.round(v.z * k) / k,
    ]
    // Время с точностью до секунды, без миллисекунд в записи.
    const iso = isoFromJd(this.world.clock.jd).replace(/\.\d{3}Z$/, 'Z')
    return {
      ...this.state,
      t: iso,
      rate: this.paused ? 0 : this.world.clock.rate,
      frame: rig.frame,
      pos: r3(rig.position, 1000),
      tgt: r3(target, 1000),
      up: r3(up, 1000),
      fov: Math.round(rig.fov * 100) / 100,
      fit: false,
      shot: false,
    }
  }

  /** Переписывает адрес страницы под текущий вид, не добавляя записей в историю браузера. */
  syncUrl(now = performance.now()): void {
    this.urlSyncedAt = now
    const query = formatUrlState(this.currentUrlState())
    if (query === this.urlQuery) return
    this.urlQuery = query
    try {
      history.replaceState(history.state, '', `${location.pathname}${query}${location.hash}`)
    } catch {
      // Браузер ограничивает частоту replaceState; следующий вызов догонит.
    }
  }

  /**
   * Видеокарта потеряна (сброс драйвера, перегрузка, нехватка памяти). Вид уже записан в адрес;
   * один раз перезапускаемся сами, при повторе в течение минуты показываем сообщение с кнопкой,
   * чтобы не попасть в цикл перезагрузок.
   */
  private onDeviceLost(message: string, reason: string): void {
    const details = `${message}${reason ? `\n${reason}` : ''}`
    console.error('Потеряно графическое устройство:', details)
    if (this.state.shot) {
      window.__error ??= `Потеряно графическое устройство: ${details}`
      return
    }
    this.engine.renderer.setAnimationLoop(null)
    this.syncUrl()
    const now = Date.now()
    let last = 0
    try {
      last = Number(sessionStorage.getItem(DEVICE_LOST_KEY) ?? 0)
      sessionStorage.setItem(DEVICE_LOST_KEY, String(now))
    } catch {
      last = now
    }
    if (now - last > 60000) {
      location.reload()
      return
    }
    showFatal(t('error.lost.title'), t('error.lost.hint'), details, { label: t('error.lost.reload'), run: () => location.reload() })
  }

  /**
   * Режим съёмки: время заморожено, отрисовывается фиксированное число кадров (чтобы успели собраться
   * шейдеры и обновиться тени), затем возвращаются сведения о кадре.
   */
  async shoot(): Promise<ShotResult> {
    const t0 = performance.now()
    let frames = 0
    const step = async (): Promise<void> => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      this.frame(0)
      await this.engine.finish()
      frames++
    }
    for (let i = 0; i < SHOT_FRAMES; i++) await step()
    // Отложенная работа (загрузка, генерация в потоках, запекание) должна закончиться, после чего
    // кадр перерисовывается ещё столько раз, сколько нужно теням и накоплениям.
    if (!this.readiness.idle) {
      await this.readiness.whenIdle(SHOT_READY_TIMEOUT)
      for (let i = 0; i < SHOT_FRAMES; i++) await step()
    }
    const size = this.engine.renderer.getDrawingBufferSize(new Vector2())
    const m = this.engine.renderer.info.memory as unknown as Record<string, number>
    return {
      backend: this.engine.backend,
      depthMode: this.engine.depthMode,
      width: size.x,
      height: size.y,
      triangles: this.engine.stats.triangles,
      drawCalls: this.engine.stats.drawCalls,
      ev100: this.engine.ev100,
      jd: this.world.clock.jd,
      altitudeKm: this.world.altitude / 1000,
      sunVisibility: this.world.sunVisibility,
      frames,
      ms: Math.round(performance.now() - t0),
      memory: {
        total: m.total ?? 0,
        textures: m.textures ?? 0,
        texturesSize: m.texturesSize ?? 0,
        geometries: m.geometries ?? 0,
        attributesSize: m.attributesSize ?? 0,
        indexAttributesSize: m.indexAttributesSize ?? 0,
        programs: m.programs ?? 0,
        renderTargets: m.renderTargets ?? 0,
      },
    }
  }
}
