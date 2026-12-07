/**
 * Рендерер и кадр.
 *
 * Один рендерер three.js (`WebGPURenderer`) на двух бэкендах: WebGPU и запасной WebGL2. Материалы
 * и небо написаны на TSL и работают на обоих.
 *
 * Сцена строится относительно камеры (плавающее начало координат): камера всегда стоит в нуле,
 * её поворот — поворот относительно инерциальных осей; все остальные объекты получают положение
 * «минус положение камеры», вычисленное в двойной точности. Оси сцены совпадают с осями LIF/ECI.
 */

import {
  ACESFilmicToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  Group,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu'
import type { CameraRig } from '../modes/cameraRig'
import type { World } from '../sim/world'
import { setMaterialExposure } from '../materials/library'
import { SkyPlaceholder } from '../space/skyPlaceholder'
import { SUN_ILLUMINANCE, exposureFromEv100 } from './exposure'
import { type PickHit, Picker } from './picker'
import { FramePipeline } from './post'
import type { QualityPreset } from './quality'
import { SunShadowNode, shadowAreaRadius } from './sunShadow'

export type BackendKind = 'webgpu' | 'webgl2'

/** Какая схема глубины реально включилась: от неё зависит восстановление расстояния в постобработке. */
export type DepthMode = 'reversed' | 'logarithmic' | 'standard'

/** Ближняя и дальняя плоскости камеры, м. Обратная и логарифмическая глубина выдерживают такой размах. */
export const CAMERA_NEAR = 0.01
export const CAMERA_FAR = 1e7

export interface EngineOptions {
  canvas: HTMLCanvasElement
  /** Какой бэкенд запросить; `auto` — WebGPU, если доступен, иначе WebGL2. */
  backend: 'auto' | BackendKind
  quality: QualityPreset
  /** Нейтральный тёмный фон без Земли — для просмотра отдельных деталей. */
  studio: boolean
  /** Замерять время проходов на видеокарте (запросы меток времени); только для диагностики. */
  trackTimestamp?: boolean
  /**
   * Схема глубины: `auto` — обратная, где доступна, иначе логарифмическая; `log` — только
   * логарифмическая (проверка запасного пути на машине, где обратная есть).
   */
  depth?: 'auto' | 'log'
}

export interface FrameStats {
  triangles: number
  drawCalls: number
  /** Время между кадрами, мс (сглаженное). */
  frameMs: number
}

const _v = new Vector3()

export class Engine {
  readonly renderer: WebGPURenderer
  readonly backend: BackendKind
  readonly depthMode: DepthMode
  readonly quality: QualityPreset
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(45, 16 / 9, CAMERA_NEAR, CAMERA_FAR)
  readonly sky = new SkyPlaceholder()

  /** Корень станции: локальные оси — связанная система SF. */
  readonly stationRoot = new Group()

  readonly sunLight = new DirectionalLight(0xffffff, 1)
  /** Временная подсветка от Земли до появления съёмки карты окружения. */
  readonly earthLight = new DirectionalLight(0x9fc0ff, 0)
  readonly ambient = new AmbientLight(0x8fb0ff, 0)

  /** Экспозиция кадра, EV100. */
  ev100 = 14.7

  /**
   * Радиус области вокруг центра масс станции, накрываемой картой теней всего комплекса, м.
   * Ставится по содержимому `stationRoot` (`fitShadowArea`) при каждой смене состава; 18 м —
   * только до первой подгонки.
   */
  shadowRadius = 18

  /** Тени от Солнца: каскады у камеры и карта всего комплекса (src/render/sunShadow.ts). */
  readonly sunShadow: SunShadowNode

  readonly stats: FrameStats = { triangles: 0, drawCalls: 0, frameMs: 0 }

  private readonly post: FramePipeline
  private readonly picker: Picker

  /** Режим просмотра деталей: нейтральный фон, заполняющий свет не зависит от положения на орбите. */
  readonly studio: boolean

  /**
   * Направление на основной источник света в осях сцены для режима просмотра деталей.
   * Если задано, заменяет направление на Солнце; тень Земли при этом не учитывается.
   */
  readonly keyLight = new Vector3()

  private constructor(renderer: WebGPURenderer, backend: BackendKind, depthMode: DepthMode, options: EngineOptions) {
    this.renderer = renderer
    this.backend = backend
    this.depthMode = depthMode
    this.quality = options.quality

    renderer.toneMapping = ACESFilmicToneMapping
    renderer.toneMappingExposure = 1
    renderer.outputColorSpace = SRGBColorSpace
    renderer.shadowMap.enabled = true
    // Фильтр у теней Солнца свой (полутень от диска); тип карты влияет только на запасной фильтр.
    renderer.shadowMap.type = PCFShadowMap

    this.studio = options.studio
    if (this.studio) this.scene.background = new Color(0x050607)
    else this.scene.backgroundNode = this.sky.node
    this.stationRoot.name = 'station'
    this.scene.add(this.stationRoot)
    this.scene.add(this.camera)

    const sun = this.sunLight
    sun.castShadow = true
    // Собственная карта у источника не заводится: тень строит узел с картами уровней.
    this.sunShadow = new SunShadowNode(sun, options.quality.shadow)
    this.sunShadow.camera = this.camera
    this.sunShadow.radius = this.shadowRadius
    ;(sun.shadow as unknown as { shadowNode: SunShadowNode }).shadowNode = this.sunShadow
    this.scene.add(sun, sun.target)
    this.scene.add(this.earthLight, this.earthLight.target, this.ambient)

    this.post = new FramePipeline(renderer, this.scene, this.camera, {
      samples: options.quality.samples,
      bloom: options.quality.bloom && !options.studio,
    })
    this.picker = new Picker(renderer, this.scene)
  }

  static async create(options: EngineOptions): Promise<Engine> {
    const wantWebGpu = options.backend !== 'webgl2'
    // Предпочтение производительной видеокарты: по умолчанию three.js его не задаёт, и на машине
    // с двумя видеокартами браузер может выдать встроенную. Для WebGPU оно передаётся адаптеру;
    // для WebGL2 — атрибутом контекста, который тогда создаётся здесь (с теми же атрибутами,
    // что создал бы three.js).
    const context =
      options.backend === 'webgl2'
        ? (options.canvas.getContext('webgl2', {
            alpha: true,
            antialias: false,
            depth: true,
            stencil: false,
            powerPreference: 'high-performance',
          }) ?? undefined)
        : undefined
    const renderer = new WebGPURenderer({
      canvas: options.canvas,
      ...(context ? { context } : {}),
      powerPreference: 'high-performance',
      trackTimestamp: options.trackTimestamp === true,
      // Сглаживание делает сценовый проход цепочки кадра, холсту оно не нужно.
      antialias: false,
      forceWebGL: !wantWebGpu,
      // Запрашиваются обе схемы (досье 06, раздел 3): обратная глубина с плавающим буфером выигрывает
      // там, где доступна; на WebGL2 без расширения EXT_clip_control рендерер переходит на
      // логарифмическую, а не на обычную, которая на таких расстояниях непригодна. `depth=log`
      // запрашивает только логарифмическую.
      reversedDepthBuffer: options.depth !== 'log',
      logarithmicDepthBuffer: true,
    })
    await renderer.init()
    // Счётчики кадра сбрасываются в начале каждого кадра движка (см. render), а не циклом
    // анимации three.js: в режиме съёмки и диагностики кадры рисуются без него.
    renderer.info.autoReset = false
    const isWebGpu = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true
    if (options.backend === 'webgpu' && !isWebGpu) {
      console.warn('WebGPU запрошен, но недоступен: используется WebGL2')
    }
    const flags = renderer as unknown as { reversedDepthBuffer?: boolean; logarithmicDepthBuffer?: boolean }
    const depthMode: DepthMode = flags.reversedDepthBuffer ? 'reversed' : flags.logarithmicDepthBuffer ? 'logarithmic' : 'standard'
    if (depthMode === 'standard') console.warn('Точная схема глубины недоступна: возможны артефакты на дальних объектах')
    return new Engine(renderer, isWebGpu ? 'webgpu' : 'webgl2', depthMode, options)
  }

  /**
   * Размер кадра. `crop` — вырезка 1:1 из большого виртуального кадра [ширина, высота, x, y]:
   * камера рисует только кусок w×h этого кадра в его полном разрешении (для проверки мелких
   * деталей без отрисовки кадра целиком).
   */
  setSize(width: number, height: number, pixelRatio: number, crop: [number, number, number, number] | null = null): void {
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height, false)
    const cam = this.camera
    if (crop) {
      const [fullWidth, fullHeight, x, y] = crop
      cam.aspect = fullWidth / fullHeight
      cam.setViewOffset(fullWidth, fullHeight, x, y, width, height)
    } else {
      cam.clearViewOffset()
      cam.aspect = width / Math.max(1, height)
    }
    cam.updateProjectionMatrix()
  }

  /**
   * Подгоняет область карты теней всего комплекса под содержимое `stationRoot`: шар вокруг центра
   * масс `com` (в осях станции, м), в котором лежит вся геометрия. Звать после каждой смены
   * содержимого (пересборка станции, стенд диагностики); заслонка или приёмник за пределами шара
   * остались бы без тени.
   */
  fitShadowArea(com: Vector3): void {
    this.shadowRadius = shadowAreaRadius(this.stationRoot, com)
  }

  /**
   * Переносит состояние мира в сцену: положения относительно камеры, свет, небо, экспозицию.
   * Вызывается раз в кадр после шага симуляции и управления.
   */
  sync(world: World, rig: CameraRig): void {
    rig.resolve(world)
    const exposure = exposureFromEv100(this.ev100)
    setMaterialExposure(exposure)

    const cam = this.camera
    cam.position.set(0, 0, 0)
    cam.quaternion.copy(rig.lifOrientation)
    if (cam.fov !== rig.fov) {
      cam.fov = rig.fov
      cam.updateProjectionMatrix()
    }

    // Станция: начало SF отстоит от центра масс (начала LIF) на −com в осях SF.
    const root = this.stationRoot
    root.quaternion.copy(world.stationAttitude)
    root.position.copy(world.stationCom).negate().applyQuaternion(world.stationAttitude).sub(rig.lifPosition)

    // Центр масс станции относительно камеры: вокруг него строятся свет и тени.
    const centre = _v.copy(rig.lifPosition).negate()

    const sunE = this.studio ? SUN_ILLUMINANCE : SUN_ILLUMINANCE * world.sunVisibility
    const sunDirection = this.studio ? this.keyLight : world.sunDirection
    const sun = this.sunLight
    // Свет не выключается (`visible`), а гаснет яркостью: переключение видимости пересобирает все
    // материалы — 1–1,5 с на каждом восходе и заходе (досье 07, раздел 8.3). В тени Земли не
    // перерисовываются и карты теней (`autoUpdate` читает узел теней): они там не нужны.
    sun.intensity = sunE * exposure
    sun.shadow.autoUpdate = sunE > 0
    sun.target.position.copy(centre)
    sun.position.copy(centre).addScaledVector(sunDirection, this.shadowRadius * 3)
    this.sunShadow.anchor.copy(centre)
    this.sunShadow.radius = this.shadowRadius

    // Грубая оценка света от Земли: альбедо 0,3, коэффициент видимости диска 0,9,
    // косинус зенитного угла Солнца в подспутниковой точке.
    const up = world.lvlh.r
    const earthE = this.studio ? SUN_ILLUMINANCE * 0.2 : SUN_ILLUMINANCE * 0.3 * 0.9 * Math.max(0, up.dot(world.sunDirection))
    this.earthLight.intensity = earthE * exposure
    this.earthLight.target.position.copy(centre)
    // В режиме просмотра заполняющий свет идёт с противоположной стороны от основного.
    if (this.studio) this.earthLight.position.copy(centre).addScaledVector(sunDirection, -50)
    else this.earthLight.position.copy(centre).addScaledVector(up, -50)
    this.ambient.intensity = earthE * 0.15 * exposure

    // Небо: центр Земли относительно камеры, км.
    const sky = this.sky
    sky.earthCenterKm.value.copy(world.station.position).add(rig.lifPosition).multiplyScalar(-1e-3)
    sky.sunDirection.value.copy(world.sunDirection)
    sky.sunIlluminance.value = SUN_ILLUMINANCE
    sky.exposure.value = exposure
  }

  render(): void {
    this.renderer.info.reset()
    this.post.render()
    const info = this.renderer.info.render as { triangles?: number; drawCalls?: number; calls?: number }
    this.stats.triangles = info.triangles ?? 0
    this.stats.drawCalls = info.drawCalls ?? info.calls ?? 0
  }

  /**
   * Что находится под точкой холста (в пикселях CSS от левого верхнего угла). Вызывать между кадрами:
   * сцена должна быть синхронизирована с миром (после `sync`).
   */
  pick(x: number, y: number): Promise<PickHit | null> {
    const canvas = this.renderer.domElement
    return this.picker.pick(this.camera, x, y, canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height)
  }

  /**
   * Линейные значения буфера сцены (после предэкспозиции, до ореола и тональной кривой)
   * в прямоугольнике от левого верхнего угла кадра, в пикселях буфера. Для численных проверок.
   */
  readSceneLinear(x: number, yTop: number, width = 1, height = 1): Promise<Float32Array> {
    return this.post.readLinear(this.renderer, x, yTop, width, height)
  }

  /** Размер буфера сцены в пикселях. */
  get sceneBufferSize(): { width: number; height: number } {
    const t = this.post.scenePass.renderTarget
    return { width: t.width, height: t.height }
  }

  /** Освобождает ресурсы видеокарты: цели рендера, конвейеры, устройство. */
  dispose(): void {
    this.post.dispose()
    this.picker.dispose()
    this.sunShadow.dispose()
    this.renderer.dispose()
  }

  /** Дожидается, пока видеокарта выполнит всё отправленное (нужно для съёмки кадров). */
  async finish(): Promise<void> {
    const backend = this.renderer.backend as {
      device?: { queue: { onSubmittedWorkDone(): Promise<void> } }
      gl?: WebGL2RenderingContext
    }
    if (backend.device) await backend.device.queue.onSubmittedWorkDone()
    else if (backend.gl) backend.gl.finish()
  }
}
