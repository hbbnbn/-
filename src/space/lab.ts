/// <reference types="vite/client" />
/**
 * Лаборатория неба (lab/sky.html, только для разработки): дальнее окружение (src/space/environment.ts)
 * со всеми зарегистрированными частями, без станции, и замеры яркости в буфере кадра.
 *
 * Рендерер создаётся так же, как в Engine.create (те же параметры, обратная глубина с запасной
 * логарифмической, ACES, sRGB, те же ближняя и дальняя плоскости); камера и время — как в
 * приложении (параметры адреса t, frame, pos, tgt, up, fov, ev, backend, depth, q, w, h, crop, shot
 * значат то же, что в tools/shots/views.json). Цепочка кадра повторяет src/render/post.ts: проход
 * сцены с пределом яркости, воздушная перспектива (`env.postNode`), ореол по уровню качества,
 * тональная кривая на выходе. Выход перспективы дополнительно пишется в свой буфер (rtt), чтобы
 * его можно было прочитать: это один лишний полноэкранный проход.
 *
 * Свои параметры адреса:
 *   parts=all|none|имя,имя  какие зарегистрированные части подключить (по умолчанию все); модули
 *                           частей — все файлы src/space, кроме страниц лабораторий (lab*.ts),
 *                           environment.ts и потоков (*.worker.ts);
 *   probe=x,y;x,y           пиксели замера (пиксели буфера от левого верхнего угла); центр кадра — всегда;
 *   near=1                  пластины на 1, 10 и 100 м: перспектива не должна их менять;
 *   earth=test              серый эллипсоид WGS-84 (альбедо 0,3) со светом атмосферы и дымкой;
 *   sun=test                диск Солнца в фоне (средняя яркость диска, без потемнения к краю):
 *                           заход за край Земли и окраска пропусканием;
 *   bg=takram|black         фон skyBackground() takram или чёрный вместо своего — для сравнения;
 *   ap=0                    без воздушной перспективы;
 *   moon=0                  без свечения неба от Луны в фоне;
 *   frames=N                кадров для замера времени кадра (по умолчанию 8);
 *   lutwait=мс              сколько ждать таблиц атмосферы (по умолчанию 600000).
 *
 * Сообщает о готовности, как src/main.ts: window.__done, window.__result (сведения о кадре и
 * замеры), window.__error.
 */

import {
  ACESFilmicToneMapping,
  Color,
  DataUtils,
  FloatType,
  HalfFloatType,
  Mesh,
  MeshBasicNodeMaterial,
  MeshLambertNodeMaterial,
  NodeMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  QuadMesh,
  RenderPipeline,
  RenderTarget,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu'
import type { Node } from 'three/webgpu'
import { Fn, context, dot, int, min, pass, rtt, screenCoordinate, select, uniform, uniformArray, vec3, vec4 } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { skyBackground } from '../../vendor/takram/three-atmosphere/build/webgpu.js'
import { parseUrlState, type UrlState } from '../app/urlState'
import { DEG, R_EARTH_EQ, R_EARTH_POLAR } from '../core/constants'
import { isoFromJd, jdFromIso, SimClock } from '../core/time'
import { S7_X } from '../craft/salyut7/dims'
import { CameraRig } from '../modes/cameraRig'
import { FreeCameraController } from '../modes/freeCamera'
import { exposureFromEv100, SUN_ILLUMINANCE } from '../render/exposure'
import { BLOOM, LUMINANCE_LIMIT } from '../render/post'
import { QUALITY } from '../render/quality'
import { ElementArchive } from '../sim/elementArchive'
import { geodeticFromEcef } from '../sim/frames'
import { AnalyticOrbit, elementsFromAltitudes, type OrbitSource } from '../sim/orbit'
import { World } from '../sim/world'
import { ATMOSPHERE, FarEnvironment, type FarPart, SUN_ANGULAR_RADIUS, atmosphereTransmittance, earthRayDistance } from './environment'

/** Ближняя и дальняя плоскости камеры, м — как CAMERA_NEAR и CAMERA_FAR в src/render/engine.ts. */
const CAMERA_NEAR = 0.01
const CAMERA_FAR = 1e7

/** Кадров после готовности до замеров (как SHOT_FRAMES в src/app/app.ts). */
const SHOT_FRAMES = 4

/** Расстояния пластин проверки воздушной перспективы, м. */
const NEAR_DISTANCES = [1, 10, 100] as const
/** Угловой размер пластин, рад (около 30 пикселей при 45° на 540 строк). */
const NEAR_SIZE = 0.045
/** Яркость пластин в буфере (неосвещённый материал). */
const NEAR_VALUE = 0.5

/** Высоты касательных лучей для сверки пропускания с процессорным расчётом, км. */
const TANGENT_KM = [2, 5, 10, 20, 40] as const

type Rgb = [number, number, number]

interface Probe {
  x: number
  y: number
  /** Высота луча над местным горизонтом станции, градусы. */
  elevationDeg: number
  /** Луч упирается в эллипсоид WGS-84. */
  earth: boolean
  /**
   * Высота касания луча над Землёй модели takram (сфера 6360 км, касающаяся эллипсоида под камерой),
   * км; отрицательная — луч упирается в Землю модели; null — луч смотрит вверх.
   */
  tangentKm: number | null
  /** Буфер сцены до воздушной перспективы (3 × 3 пикселя). */
  pre: Rgb
  /** После перспективы и предела яркости. */
  post: Rgb
  luma: number
}

interface NearCheck {
  distance: number
  x: number
  y: number
  pre: number
  post: number
  /** |после − до| / до. */
  change: number
}

interface TransferCheck {
  name: string
  tangentKm: number | null
  cpu: Rgb
  gpu: Rgb
  /** (gpu − cpu) / cpu по яркости; null, если обе нули. */
  difference: number | null
}

interface SkyLabResult {
  lab: 'sky'
  backend: string
  depthMode: string
  width: number
  height: number
  triangles: number
  drawCalls: number
  t: string
  jd: number
  ev100: number
  exposure: number
  altitudeKm: number
  sunVisibility: number
  sunElevationDeg: number
  sunTransmittance: Rgb
  moonPhase: number
  background: string
  aerialPerspective: boolean
  lutMs: number
  /** Среднее и наименьшее время кадра после готовности (с ожиданием видеокарты), мс. */
  frameMs: number
  frameMsMin: number
  frames: number
  ms: number
  parts: string[]
  partErrors: string[]
  probes: Probe[]
  near: NearCheck[] | null
  transfer: TransferCheck[]
}

interface LabParams {
  parts: 'all' | 'none' | string[]
  probes: [number, number][]
  near: boolean
  earth: boolean
  sun: boolean
  background: 'own' | 'takram' | 'black'
  aerialPerspective: boolean
  moon: boolean
  frames: number
  lutWait: number
}

function parseLabParams(search: string): LabParams {
  const q = new URLSearchParams(search)
  const parts = q.get('parts')
  const probes: [number, number][] = []
  for (const item of (q.get('probe') ?? '').split(';')) {
    const [x, y] = item.split(',').map((s) => Number(s))
    if (x !== undefined && y !== undefined && Number.isFinite(x) && Number.isFinite(y)) probes.push([Math.round(x), Math.round(y)])
  }
  const bg = q.get('bg')
  return {
    parts: parts === null || parts === 'all' ? 'all' : parts === 'none' ? 'none' : parts.split(',').filter((s) => s !== ''),
    probes,
    near: q.get('near') === '1',
    earth: q.get('earth') === 'test',
    sun: q.get('sun') === 'test',
    background: bg === 'takram' ? 'takram' : bg === 'black' ? 'black' : 'own',
    aerialPerspective: q.get('ap') !== '0',
    moon: q.get('moon') !== '0',
    frames: Math.max(1, Math.min(100, Number(q.get('frames') ?? 8) || 8)),
    lutWait: Math.max(1000, Number(q.get('lutwait') ?? 600000) || 600000),
  }
}

/** Яркость по Rec. 709 из линейных RGB. */
function luma(c: Rgb): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}

/** Орбита — как в src/app/app.ts (архив элементов либо условная круговая орбита). */
async function loadOrbit(): Promise<OrbitSource> {
  try {
    const response = await fetch(new URL(`${import.meta.env.BASE_URL}assets/data/salyut7-elements.bin`, document.baseURI))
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

/** Рендерер с теми же параметрами, что в Engine.create. */
async function createRenderer(canvas: HTMLCanvasElement, state: UrlState): Promise<{ renderer: WebGPURenderer; backend: string; depthMode: string }> {
  const wantWebGpu = state.backend !== 'webgl2'
  const gl =
    state.backend === 'webgl2'
      ? (canvas.getContext('webgl2', { alpha: true, antialias: false, depth: true, stencil: false, powerPreference: 'high-performance' }) ?? undefined)
      : undefined
  const renderer = new WebGPURenderer({
    canvas,
    ...(gl ? { context: gl } : {}),
    powerPreference: 'high-performance',
    trackTimestamp: false,
    antialias: false,
    forceWebGL: !wantWebGpu,
    reversedDepthBuffer: state.depth !== 'log',
    logarithmicDepthBuffer: true,
  })
  await renderer.init()
  renderer.info.autoReset = false
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1
  renderer.outputColorSpace = SRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  const isWebGpu = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true
  const flags = renderer as unknown as { reversedDepthBuffer?: boolean; logarithmicDepthBuffer?: boolean }
  const depthMode = flags.reversedDepthBuffer ? 'reversed' : flags.logarithmicDepthBuffer ? 'logarithmic' : 'standard'
  return { renderer, backend: isWebGpu ? 'webgpu' : 'webgl2', depthMode }
}

/** Линейные значения цели рендера (как FramePipeline.readLinear): RGBA построчно сверху вниз. */
async function readLinear(renderer: WebGPURenderer, target: RenderTarget, x: number, yTop: number, width: number, height: number): Promise<Float32Array> {
  const bottomUp = (renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend === true
  const y = bottomUp ? target.height - yTop - height : yTop
  const raw = await renderer.readRenderTargetPixelsAsync(target, x, y, width, height)
  const type = target.texture.type
  const out = new Float32Array(width * height * 4)
  for (let row = 0; row < height; row++) {
    const srcRow = bottomUp ? height - 1 - row : row
    for (let i = 0; i < width * 4; i++) {
      const v = (raw as ArrayLike<number>)[srcRow * width * 4 + i] ?? Number.NaN
      out[row * width * 4 + i] = type === HalfFloatType ? DataUtils.fromHalfFloat(v) : type === FloatType ? v : v / 255
    }
  }
  return out
}

/** Среднее по квадрату 3 × 3 вокруг пикселя (с обрезкой по краю кадра). */
async function sample3(renderer: WebGPURenderer, target: RenderTarget, x: number, y: number): Promise<Rgb> {
  const x0 = Math.min(Math.max(0, x - 1), target.width - 3)
  const y0 = Math.min(Math.max(0, y - 1), target.height - 3)
  const data = await readLinear(renderer, target, x0, y0, 3, 3)
  const c: Rgb = [0, 0, 0]
  for (let i = 0; i < 9; i++) {
    c[0] += (data[i * 4] ?? Number.NaN) / 9
    c[1] += (data[i * 4 + 1] ?? Number.NaN) / 9
    c[2] += (data[i * 4 + 2] ?? Number.NaN) / 9
  }
  return c
}

const round = (v: number, digits = 6): number => (Number.isFinite(v) ? Number(v.toPrecision(digits)) : v)
const roundRgb = (c: Rgb): Rgb => [round(c[0]), round(c[1]), round(c[2])]

/** Серый эллипсоид WGS-84 вместо поверхности Земли: проверка света атмосферы и дымки. */
function testEarth(env: FarEnvironment): FarPart {
  const geometry = new SphereGeometry(1, 720, 360)
  // Полюса сферы three.js — по оси Y, у эллипсоида — по оси Z ГСК.
  geometry.rotateX(Math.PI / 2)
  const material = new MeshLambertNodeMaterial({ color: new Color(0.3, 0.3, 0.3) })
  env.useFarLighting(material)
  const mesh = new Mesh(geometry, material)
  mesh.name = 'Земля (проверочная)'
  mesh.scale.set(R_EARTH_EQ, R_EARTH_EQ, R_EARTH_POLAR)
  mesh.frustumCulled = false
  return {
    name: 'test-earth',
    object3d: mesh,
    update(state) {
      mesh.position.copy(state.earthCenter)
      mesh.quaternion.copy(state.earthQuaternion)
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}

/**
 * Диск Солнца в фоне для проверки: средняя яркость диска E/Ω (освещённость SUN_ILLUMINANCE,
 * угловой радиус как у takram), без потемнения к краю. Окружение умножает его на пропускание
 * атмосферы вдоль луча, а лучи в Землю модели дают 0 — так видно заход диска за край Земли.
 */
function testSun(): FarPart {
  const direction = uniform(new Vector3(1, 0, 0))
  const cosRadius = Math.cos(SUN_ANGULAR_RADIUS)
  const luminance = SUN_ILLUMINANCE / (2 * Math.PI * (1 - cosRadius))
  return {
    name: 'test-sun',
    background: (view) => select(dot(view, direction).greaterThan(cosRadius), vec3(luminance), vec3(0)),
    update(state) {
      direction.value.copy(state.sunDirection)
    },
  }
}

/** Загружает модули частей (части регистрируются при загрузке). Ошибки — в список, а не в исключение. */
async function loadPartModules(): Promise<string[]> {
  const modules = import.meta.glob(['./**/*.ts', '!./**/lab*.ts', '!./environment.ts', '!./**/*.worker.ts'])
  const errors: string[] = []
  for (const [path, load] of Object.entries(modules)) {
    try {
      await load()
    } catch (error) {
      const message = `${path}: ${error instanceof Error ? error.message : String(error)}`
      console.warn('Модуль части не загрузился:', message)
      errors.push(message)
    }
  }
  return errors
}

/**
 * Пропускание атмосферы на видеокарте (таблица takram) вдоль заданных направлений из камеры:
 * по пикселю строки на направление.
 */
async function gpuTransmittance(renderer: WebGPURenderer, env: FarEnvironment, directions: Vector3[]): Promise<Rgb[]> {
  const n = directions.length
  const list = uniformArray(
    directions.map((d) => d.clone()),
    'vec3',
  )
  const material = new NodeMaterial()
  material.fragmentNode = Fn(() => {
    const direction = list.element(int(screenCoordinate.x)) as unknown as Node<'vec3'>
    return vec4(env.skyTransfer(direction).get('transmittance'), 1)
  })()
  const quad = new QuadMesh(material)
  const target = new RenderTarget(n, 1, { type: FloatType, depthBuffer: false })
  const previous = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  quad.render(renderer)
  renderer.setRenderTarget(previous)
  const data = await readLinear(renderer, target, 0, 0, n, 1)
  target.dispose()
  material.dispose()
  return directions.map((_, i) => [data[i * 4] ?? Number.NaN, data[i * 4 + 1] ?? Number.NaN, data[i * 4 + 2] ?? Number.NaN])
}

async function main(): Promise<void> {
  const t0 = performance.now()
  const state = parseUrlState(window.location.search)
  const lab = parseLabParams(window.location.search)
  const quality = QUALITY[state.q]

  const canvas = document.getElementById('view')
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Не найден холст #view')
  const info = document.getElementById('info')
  if (info && state.shot) info.remove()

  const { renderer, backend, depthMode } = await createRenderer(canvas, state)
  const scene = new Scene()
  const camera = new PerspectiveCamera(45, 16 / 9, CAMERA_NEAR, CAMERA_FAR)
  scene.add(camera)

  // Время и камера — как в App.
  const clock = new SimClock(jdFromIso(state.t))
  clock.rate = state.shot ? 0 : state.rate
  const world = new World(clock, await loadOrbit())
  world.stationCom.set((S7_X.frontPlane + S7_X.aftPlane) / 2, 0, 0)
  world.update()
  const rig = new CameraRig()
  rig.frame = state.frame
  rig.position.fromArray(state.pos)
  rig.fov = state.fov
  const target = new Vector3().fromArray(state.tgt)
  rig.lookAt(target, new Vector3().fromArray(state.up))
  const targetEv = (): number => (state.ev !== 'auto' ? state.ev : 3 + (14.7 - 3) * Math.pow(world.sunVisibility, 0.25))

  const fixed = state.w !== null && state.h !== null
  const resize = (): void => {
    const width = fixed ? state.w! : window.innerWidth
    const height = fixed ? state.h! : window.innerHeight
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    renderer.setPixelRatio(fixed ? 1 : Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio))
    renderer.setSize(width, height, false)
    if (fixed && state.crop) {
      const [fullWidth, fullHeight, x, y] = state.crop
      camera.aspect = fullWidth / fullHeight
      camera.setViewOffset(fullWidth, fullHeight, x, y, width, height)
    } else {
      camera.clearViewOffset()
      camera.aspect = width / Math.max(1, height)
    }
    camera.updateProjectionMatrix()
  }
  resize()
  if (!fixed) window.addEventListener('resize', resize)

  // Окружение и части.
  const env = new FarEnvironment(renderer, camera, { moonScattering: lab.moon })
  env.attach(scene)
  const partErrors = lab.parts === 'none' ? [] : await loadPartModules()
  if (lab.parts !== 'none') env.addRegistered(lab.parts === 'all' ? undefined : lab.parts)
  if (lab.earth) env.add(testEarth(env))
  if (lab.sun) env.add(testSun())
  if (lab.background === 'takram') {
    const sky = skyBackground()
    sky.showSun = false
    sky.showMoon = false
    sky.showStars = false
    sky.moonScattering = false
    scene.backgroundNode = sky
  } else if (lab.background === 'black') {
    scene.backgroundNode = null
    scene.background = new Color(0, 0, 0)
  }

  // Цепочка кадра — как src/render/post.ts, с воздушной перспективой между сценой и ореолом.
  const pipeline = new RenderPipeline(renderer)
  const scenePass = pass(scene, camera, { samples: Math.max(1, quality.samples) > 1 ? quality.samples : 0 })
  scenePass.contextNode = context({
    getOutput: (output: ReturnType<typeof vec4>) => vec4(min(output.rgb, LUMINANCE_LIMIT), output.a),
  })
  const color = scenePass.getTextureNode('output')
  const depth = scenePass.getTextureNode('depth')
  const post = rtt(lab.aerialPerspective ? env.postNode(color, depth) : color)
  pipeline.outputNode = quality.bloom ? post.add(bloom(post, BLOOM.strength, BLOOM.radius, BLOOM.threshold)) : post

  const stats = { triangles: 0, drawCalls: 0 }
  let ev100 = targetEv()
  const sync = (): void => {
    rig.resolve(world)
    camera.position.set(0, 0, 0)
    camera.quaternion.copy(rig.lifOrientation)
    if (camera.fov !== rig.fov) {
      camera.fov = rig.fov
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
    ev100 = targetEv()
    env.update({
      jd: world.clock.jd,
      stationPosition: world.station.position,
      cameraOffset: rig.lifPosition,
      sunDirection: world.sunDirection,
      moonDirection: world.moonDirection,
      exposure: exposureFromEv100(ev100),
    })
  }
  const render = (): void => {
    renderer.info.reset()
    pipeline.render()
    const r = renderer.info.render as { triangles?: number; drawCalls?: number; calls?: number }
    stats.triangles = r.triangles ?? 0
    stats.drawCalls = r.drawCalls ?? r.calls ?? 0
  }
  const pixel = new Uint8Array(4)
  /** Ждёт, пока видеокарта выполнит кадр. */
  const finish = async (): Promise<void> => {
    const b = renderer.backend as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } }; gl?: WebGL2RenderingContext }
    if (b.device) {
      await b.device.queue.onSubmittedWorkDone()
      return
    }
    const gl = b.gl
    if (!gl) return
    // gl.finish() в браузере видеокарту не ждёт; синхронное чтение пикселя холста — ждёт.
    // Привязки возвращаются как были: three.js хранит их у себя.
    const readFramebuffer = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null
    const packBuffer = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) as WebGLBuffer | null
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readFramebuffer)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, packBuffer)
  }
  /**
   * Следующий кадр браузера. Новый кадр узлов three.js (проходы, обновляемые раз в кадр: сцена,
   * перспектива) начинается в цикле анимации рендерера; без этого ожидания повторный render() в той
   * же задаче рисует только выходной проход.
   */
  const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))

  // Пластины проверки воздушной перспективы: неподвижны относительно камеры.
  const plates: { mesh: Mesh; distance: number; sx: number; sy: number }[] = []
  if (lab.near) {
    const geometry = new PlaneGeometry(1, 1)
    const material = new MeshBasicNodeMaterial()
    material.colorNode = vec3(NEAR_VALUE)
    NEAR_DISTANCES.forEach((distance, i) => {
      const mesh = new Mesh(geometry, material)
      mesh.scale.setScalar(NEAR_SIZE * distance)
      scene.add(mesh)
      plates.push({ mesh, distance, sx: 0.3 + 0.2 * i, sy: 0.78 })
    })
  }
  const placePlates = (): void => {
    for (const p of plates) {
      const dir = new Vector3(p.sx * 2 - 1, 1 - p.sy * 2, 0.5).unproject(camera).normalize()
      p.mesh.position.copy(dir).multiplyScalar(p.distance)
      p.mesh.quaternion.copy(camera.quaternion)
    }
  }

  sync()
  placePlates()

  if (!state.shot) {
    // Просмотр: свободная камера, время идёт.
    const controller = new FreeCameraController(rig, canvas)
    controller.setPivotFrom(target)
    let last = performance.now()
    let frameMs = 0
    let shownAt = 0
    void renderer.setAnimationLoop((now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
      frameMs += (now - last - frameMs) * 0.1
      last = now
      controller.update(dt)
      world.advance(dt)
      sync()
      placePlates()
      render()
      if (info && now - shownAt > 500) {
        shownAt = now
        const up = new Vector3().copy(world.station.position).normalize()
        const sunEl = Math.asin(Math.min(1, Math.max(-1, world.sunDirection.dot(up)))) / DEG
        info.textContent = [
          isoFromJd(world.clock.jd),
          `высота ${(world.altitude / 1000).toFixed(1)} км, Солнце ${sunEl.toFixed(2)}° над горизонтом станции`,
          `EV100 ${ev100.toFixed(2)}, кадр ${frameMs.toFixed(1)} мс, таблицы ${Number.isNaN(env.lutMs) ? '…' : `${Math.round(env.lutMs)} мс`}`,
          `части: ${env.partList.map((p) => p.name).join(', ') || 'нет'}`,
        ].join('\n')
      }
    })
    return
  }

  // Съёмка: первый кадр запускает расчёт таблиц; ждём их и части, затем кадры и замеры.
  // Без фона, перспективы и проверочной Земли атмосфера в кадре не участвует и таблицы не считаются
  // (замер времени кадра без атмосферы): тогда ждём только части.
  const usesAtmosphere = lab.background !== 'black' || lab.aerialPerspective || lab.earth
  render()
  await finish()
  let timer = 0
  await Promise.race([
    usesAtmosphere ? env.whenAllReady() : Promise.all(env.partList.map((p) => p.ready)),
    new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error(`Таблицы атмосферы не готовы за ${lab.lutWait} мс`)), lab.lutWait)
    }),
  ])
  window.clearTimeout(timer)
  let frames = 1
  for (let i = 0; i < SHOT_FRAMES; i++) {
    await nextFrame()
    sync()
    render()
    await finish()
    frames++
  }
  const times: number[] = []
  for (let i = 0; i < lab.frames; i++) {
    await nextFrame()
    const start = performance.now()
    sync()
    render()
    await finish()
    times.push(performance.now() - start)
    frames++
  }

  // Замеры по буферам: до перспективы (проход сцены) и после (rtt).
  const sceneTarget = scenePass.renderTarget
  const postTarget = post.renderTarget
  if (!postTarget) throw new Error('Нет буфера после воздушной перспективы')
  const width = sceneTarget.width
  const height = sceneTarget.height
  const cameraEci = env.state.cameraEci
  const up = new Vector3().copy(world.station.position).normalize()
  const rayAt = (x: number, y: number): Vector3 => new Vector3(((x + 0.5) / width) * 2 - 1, 1 - ((y + 0.5) / height) * 2, 0.5).unproject(camera).normalize()
  // Земля модели takram: сфера 6360 км, касающаяся эллипсоида под камерой (см. atmosphereTransmittance).
  const geodetic = geodeticFromEcef(cameraEci)
  const longitude = Math.atan2(cameraEci.y, cameraEci.x)
  const normal = new Vector3(
    Math.cos(geodetic.latitude) * Math.cos(longitude),
    Math.cos(geodetic.latitude) * Math.sin(longitude),
    Math.sin(geodetic.latitude),
  )
  const modelRadius = ATMOSPHERE.bottomRadius + geodetic.altitude
  const tangentKm = (dir: Vector3): number | null => {
    const rmu = modelRadius * normal.dot(dir)
    if (rmu >= 0) return null
    return (Math.sqrt(Math.max(0, modelRadius * modelRadius - rmu * rmu)) - ATMOSPHERE.bottomRadius) / 1000
  }
  const probes: Probe[] = []
  for (const [x, y] of [[Math.floor(width / 2), Math.floor(height / 2)] as [number, number], ...lab.probes]) {
    const dir = rayAt(x, y)
    const pre = await sample3(renderer, sceneTarget, x, y)
    const postRgb = await sample3(renderer, postTarget, x, y)
    const tangent = tangentKm(dir)
    probes.push({
      x,
      y,
      elevationDeg: round(Math.asin(Math.min(1, Math.max(-1, dir.dot(up)))) / DEG, 5),
      earth: earthRayDistance(cameraEci, dir) >= 0,
      tangentKm: tangent === null ? null : round(tangent, 5),
      pre: roundRgb(pre),
      post: roundRgb(postRgb),
      luma: round(luma(postRgb)),
    })
  }

  let near: NearCheck[] | null = null
  if (plates.length > 0) {
    near = []
    for (const p of plates) {
      const x = Math.floor(p.sx * width)
      const y = Math.floor(p.sy * height)
      const pre = luma(await sample3(renderer, sceneTarget, x, y))
      const postValue = luma(await sample3(renderer, postTarget, x, y))
      near.push({ distance: p.distance, x, y, pre: round(pre), post: round(postValue), change: round(Math.abs(postValue - pre) / pre, 4) })
    }
  }

  // Сверка пропускания: таблица takram на видеокарте против расчёта на процессоре.
  const directions: { name: string; tangentKm: number | null; dir: Vector3 }[] = [
    { name: 'sun', tangentKm: tangentKm(world.sunDirection), dir: world.sunDirection.clone() },
    { name: 'nadir', tangentKm: null, dir: up.clone().negate() },
  ]
  {
    // Касательные лучи в плоскости Солнца: высота касания над сферой модели takram.
    const horizontal = new Vector3().copy(world.sunDirection).addScaledVector(normal, -world.sunDirection.dot(normal))
    if (horizontal.lengthSq() < 1e-8) horizontal.set(-normal.y, normal.x, 0)
    horizontal.normalize()
    for (const h of TANGENT_KM) {
      const cosDip = (ATMOSPHERE.bottomRadius + h * 1000) / modelRadius
      const sinDip = Math.sqrt(Math.max(0, 1 - cosDip * cosDip))
      directions.push({ name: `tangent ${h} km`, tangentKm: h, dir: horizontal.clone().multiplyScalar(cosDip).addScaledVector(normal, -sinDip) })
    }
  }
  const gpu = usesAtmosphere ? await gpuTransmittance(renderer, env, directions.map((d) => d.dir)) : []
  const transfer: TransferCheck[] = (usesAtmosphere ? directions : []).map((d, i) => {
    const cpu = atmosphereTransmittance(cameraEci, d.dir)
    const cpuRgb: Rgb = [cpu.x, cpu.y, cpu.z]
    const gpuRgb = gpu[i] ?? [Number.NaN, Number.NaN, Number.NaN]
    const lc = luma(cpuRgb)
    const lg = luma(gpuRgb)
    return {
      name: d.name,
      tangentKm: d.tangentKm === null ? null : round(d.tangentKm, 5),
      cpu: roundRgb(cpuRgb),
      gpu: roundRgb(gpuRgb),
      difference: lc === 0 && lg === 0 ? null : round((lg - lc) / Math.max(lc, 1e-12), 4),
    }
  })

  const sunElevation = Math.asin(Math.min(1, Math.max(-1, world.sunDirection.dot(up)))) / DEG
  const st = env.state.sunTransmittance
  const result: SkyLabResult = {
    lab: 'sky',
    backend,
    depthMode,
    width: renderer.getDrawingBufferSize(new Vector2()).x,
    height: renderer.getDrawingBufferSize(new Vector2()).y,
    triangles: stats.triangles,
    drawCalls: stats.drawCalls,
    t: isoFromJd(world.clock.jd),
    jd: world.clock.jd,
    ev100: round(ev100, 5),
    exposure: round(exposureFromEv100(ev100), 5),
    altitudeKm: round(world.altitude / 1000, 6),
    sunVisibility: round(world.sunVisibility, 5),
    sunElevationDeg: round(sunElevation, 6),
    sunTransmittance: roundRgb([st.x, st.y, st.z]),
    moonPhase: round(env.state.moonPhase, 4),
    background: lab.background,
    aerialPerspective: lab.aerialPerspective,
    lutMs: Math.round(env.lutMs),
    frameMs: round(times.reduce((a, b) => a + b, 0) / times.length, 4),
    frameMsMin: round(Math.min(...times), 4),
    frames,
    ms: Math.round(performance.now() - t0),
    parts: env.partList.map((p) => p.name),
    partErrors,
    probes,
    near,
    transfer,
  }
  const w = window as unknown as { __result?: unknown; __done?: boolean }
  w.__result = result
  w.__done = true
}

function fail(error: unknown): void {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error)
  console.error(error)
  ;(window as unknown as { __error?: string }).__error = message
}

window.addEventListener('error', (e) => {
  const w = window as unknown as { __error?: string }
  w.__error ??= String(e.message)
})
window.addEventListener('unhandledrejection', (e) => {
  const reason: unknown = e.reason
  const w = window as unknown as { __error?: string }
  w.__error ??= reason instanceof Error ? `${reason.message}\n${reason.stack ?? ''}` : String(reason)
})

main().catch(fail)
