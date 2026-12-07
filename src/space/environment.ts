/**
 * Дальнее окружение: атмосфера Земли и рамка для дальних объектов (поверхность Земли, облака,
 * Луна, Солнце, звёзды). Атмосфера — модель рассеяния Брюнетона из takram (vendor/takram,
 * досье 05, раздел 4); дальние объекты подключаются частями (`FarPart`) через реестр.
 *
 * Оси сцены — оси ИСК (LIF), метры, камера в начале координат (плавающее начало, src/render/engine.ts).
 * takram считает в ГСК (ECEF): ему нужна матрица «сцена → ГСК» = поворот ИСК → ГСК на дату и
 * перенос на положение камеры в ИСК.
 *
 * Что делает окружение:
 *  - фон сцены (`background`): свечение атмосферы вдоль луча взгляда и пропускание, на которое
 *    умножаются вклады частей в фон (звёзды, диск Солнца). Свои Солнце, Луна и звёзды takram
 *    выключены — их рисуют части. Лучи, упирающиеся в Землю, дают только дымку перед ней:
 *    поверхность рисует часть «Земля»;
 *  - свет атмосферы (Солнце и Луна с учётом пропускания и света неба) только для дальних
 *    материалов (`useFarLighting`): станцию освещает движок;
 *  - воздушная перспектива для кадра (`postNode`) и предел яркости LUMINANCE_LIMIT после неё;
 *  - готовность (`ready`): таблицы атмосферы считаются на видеокарте после первого кадра,
 *    до четвёртой части расчёта фон и дальние объекты скрыты.
 *
 * Яркости — в единицах после предэкспозиции, как у всего кадра. Множитель яркости takram
 * (luminanceScale) — экспозиция (src/render/exposure.ts), умноженная на отношение освещённости от
 * Солнца в приложении (SUN_ILLUMINANCE) к заложенной в таблицы takram (132 541 лк): небо, свет
 * атмосферы и дымка освещены тем же Солнцем, что и станция.
 *
 * Подключение к движку: `attach(scene)`, раз в кадр `update(...)`, выход цепочки кадра —
 * `postNode(цвет, глубина)` прохода сцены; съёмка ждёт `whenAllReady()`.
 */

import { Group, Matrix3, Matrix4, Quaternion, Vector3 } from 'three'
import type { Camera, Object3D, Scene } from 'three'
import { Node } from 'three/webgpu'
import type { LightsNode, NodeBuilder, NodeMaterial, WebGPURenderer } from 'three/webgpu'
import { Fn, If, context, dot, float, lights, min, normalWorldGeometry, select, uniform, vec2, vec3, vec4 } from 'three/tsl'
import {
  AtmosphereContext,
  AtmosphereLight,
  AtmosphereLightNode,
  aerialPerspective,
  getIndirectLuminance,
  type AtmosphereParameters,
  type LuminanceTransfer,
} from '../../vendor/takram/three-atmosphere/build/webgpu.js'
import { DEG, R_EARTH_EQ, R_EARTH_POLAR } from '../core/constants'
import { SUN_ILLUMINANCE } from '../render/exposure'
import { LUMINANCE_LIMIT } from '../render/post'
import { eciToEcef, eciToEcefMatrix, geodeticFromEcef } from '../sim/frames'

// ---------------------------------------------------------------------------------------------
// Геометрия кадра (без видеокарты; проверяется тестами tests/environment-frame.test.ts)

/** Положение камеры в ИСК: центр масс станции плюс смещение камеры от него (оси те же), м. */
export function cameraPositionEci(stationPosition: Vector3, cameraOffset: Vector3, out = new Vector3()): Vector3 {
  return out.addVectors(stationPosition, cameraOffset)
}

const _m3 = new Matrix3()
const _m4 = new Matrix4()
const _v = new Vector3()
const _up = new Vector3()

/**
 * Матрица «сцена → ГСК» для takram: M = R(jd)·T(камера). Точка сцены p (относительно камеры,
 * оси ИСК) переходит в ГСК как R·(p + камера); центр Земли в сцене (−камера) — в ноль.
 */
export function worldToEcefMatrix(jd: number, cameraEci: Vector3, out = new Matrix4()): Matrix4 {
  const r = eciToEcefMatrix(jd, _m3)
  const t = _v.copy(cameraEci).applyMatrix3(r)
  return out.setFromMatrix3(r).setPosition(t)
}

/** Единичное направление из ИСК в ГСК. */
export function directionToEcef(directionEci: Vector3, jd: number, out = new Vector3()): Vector3 {
  return eciToEcef(directionEci, jd, out).normalize()
}

/** Поворот ГСК → сцена (ИСК) на дату: для сеток, связанных с Землёй. */
export function ecefToSceneQuaternion(jd: number, out = new Quaternion()): Quaternion {
  // Обратный поворот — транспонированная матрица ИСК → ГСК.
  _m4.setFromMatrix3(eciToEcefMatrix(jd, _m3)).transpose()
  return out.setFromRotationMatrix(_m4)
}

/**
 * Расстояние вдоль луча до эллипсоида WGS-84 (ближнее пересечение впереди), м; −1, если луч Землю
 * не задевает. Начало и направление (единичное) — в ИСК: эллипсоид симметричен относительно оси Z,
 * общей у ИСК и ГСК, поэтому поворот на дату не нужен. Для начала внутри Земли — 0.
 */
export function earthRayDistance(origin: Vector3, direction: Vector3): number {
  const a = R_EARTH_EQ
  const b = R_EARTH_POLAR
  const ox = origin.x / a
  const oy = origin.y / a
  const oz = origin.z / b
  const dx = direction.x / a
  const dy = direction.y / a
  const dz = direction.z / b
  const qa = dx * dx + dy * dy + dz * dz
  const qb = ox * dx + oy * dy + oz * dz
  const qc = ox * ox + oy * oy + oz * oz - 1
  if (qc <= 0) return 0
  const disc = qb * qb - qa * qc
  if (disc < 0 || qb >= 0) return -1
  // Устойчивая форма ближнего корня: c / (−b + √D) вместо (−b − √D) / a.
  return qc / (-qb + Math.sqrt(disc))
}

/**
 * Параметры атмосферы takram по умолчанию (Bruneton 2017) — для расчётов на процессоре.
 * Коэффициенты — на метр для красного, зелёного, синего.
 */
export const ATMOSPHERE = {
  /** Радиус нижней границы (земной сферы модели), м. */
  bottomRadius: 6_360_000,
  /** Радиус верхней границы атмосферы, м. */
  topRadius: 6_420_000,
  rayleighScattering: [5.802e-6, 13.558e-6, 33.1e-6],
  rayleighScaleHeight: 8000,
  mieExtinction: 4.44e-6,
  mieScaleHeight: 1200,
  ozoneExtinction: [0.65e-6, 1.881e-6, 0.085e-6],
} as const

/** Относительная плотность озона: треугольник 10–25–40 км, как у takram. */
function ozoneDensity(h: number): number {
  const d = h < 25_000 ? h / 15_000 - 2 / 3 : -h / 15_000 + 8 / 3
  return Math.min(1, Math.max(0, d))
}

/**
 * Пропускание атмосферы (RGB) вдоль луча из точки `origin` (ИСК, м) по единичному направлению
 * `direction` до выхода из атмосферы; 0, если луч упирается в Землю.
 *
 * Геометрия — как у takram с поправкой высоты: Земля модели — сфера радиуса 6360 км, касающаяся
 * эллипсоида WGS-84 под точкой `origin` (по нормали), а точка стоит над ней на своей геодезической
 * высоте. Так пропускание совпадает с тем, что видно на небе (таблица пропускания takram),
 * с точностью до интерполяции таблицы. Численное интегрирование, `steps` шагов.
 */
export function atmosphereTransmittance(origin: Vector3, direction: Vector3, out = new Vector3(), steps = 500): Vector3 {
  const { bottomRadius, topRadius } = ATMOSPHERE
  const g = geodeticFromEcef(origin)
  const cosLat = Math.cos(g.latitude)
  // Нормаль к эллипсоиду под точкой; ИСК и ГСК различаются поворотом вокруг Z — на высоту не влияет.
  const longitude = Math.atan2(origin.y, origin.x)
  _up.set(cosLat * Math.cos(longitude), cosLat * Math.sin(longitude), Math.sin(g.latitude))
  // Начало относительно центра сферы модели.
  const r = bottomRadius + g.altitude
  const rmu = r * _up.dot(direction)
  // Земля: ближнее пересечение со сферой модели впереди.
  const discGround = rmu * rmu - r * r + bottomRadius * bottomRadius
  if (r < bottomRadius || (rmu < 0 && discGround >= 0)) return out.set(0, 0, 0)
  const discTop = rmu * rmu - r * r + topRadius * topRadius
  if (discTop <= 0) return out.set(1, 1, 1)
  const t1 = -rmu + Math.sqrt(discTop)
  if (t1 <= 0) return out.set(1, 1, 1)
  const t0 = Math.max(0, -rmu - Math.sqrt(discTop))
  const dt = (t1 - t0) / steps
  let tauR = 0
  let tauM = 0
  let tauO = 0
  for (let i = 0; i < steps; i++) {
    const t = t0 + (i + 0.5) * dt
    // Высота точки луча над сферой модели: |r·up + t·d| − R.
    const h = Math.sqrt(r * r + 2 * rmu * t + t * t) - bottomRadius
    if (h > topRadius - bottomRadius) continue
    tauR += Math.exp(-h / ATMOSPHERE.rayleighScaleHeight)
    tauM += Math.exp(-h / ATMOSPHERE.mieScaleHeight)
    tauO += ozoneDensity(h)
  }
  const [rr, rg, rb] = ATMOSPHERE.rayleighScattering
  const [or, og, ob] = ATMOSPHERE.ozoneExtinction
  const m = ATMOSPHERE.mieExtinction
  return out.set(
    Math.exp(-(rr * tauR + m * tauM + or * tauO) * dt),
    Math.exp(-(rg * tauR + m * tauM + og * tauO) * dt),
    Math.exp(-(rb * tauR + m * tauM + ob * tauO) * dt),
  )
}

/** Угловой радиус Солнца, рад (как у takram). */
export const SUN_ANGULAR_RADIUS = 0.004675

/**
 * Освещённость от Солнца в таблицах takram, лк: солнечная облучённость модели, переведённая в
 * световые единицы по каналам и сведённая по Rec. 709. Для параметров по умолчанию — 132 541 лк
 * (среднее расстояние до Солнца; в досье 05, 6.1 — 132 542 лк).
 */
export function atmosphereSunIlluminance(parameters: AtmosphereParameters): number {
  const e = parameters.solarIrradiance
  const k = parameters.sunRadianceToLuminance
  return 0.2126 * e.x * k.x + 0.7152 * e.y * k.y + 0.0722 * e.z * k.z
}

const _s = new Vector3()
const _q = new Vector3()
const _d = new Vector3()

/**
 * Доля солнечного света, доходящая до точки `origin` (ИСК, м), по каналам RGB: пропускание,
 * усреднённое по диску Солнца, вместе с частью диска, закрытой Землёй модели. Диск делится на
 * `strips` полос поперёк края Земли (вдоль края пропускание почти не меняется); в полосе — луч
 * через её середину, вес — длина хорды. Годится как множитель солнечного света станции на заходе.
 */
export function sunDiscTransmittance(origin: Vector3, sunDirection: Vector3, out = new Vector3(), strips = 16): Vector3 {
  const g = geodeticFromEcef(origin)
  const cosLat = Math.cos(g.latitude)
  const longitude = Math.atan2(origin.y, origin.x)
  _s.copy(sunDirection).normalize()
  // Направление поперёк края: в плоскости Солнца и вертикали (нормали к эллипсоиду) под точкой.
  _q.set(cosLat * Math.cos(longitude), cosLat * Math.sin(longitude), Math.sin(g.latitude))
  _q.addScaledVector(_s, -_q.dot(_s))
  if (_q.lengthSq() < 1e-12) return atmosphereTransmittance(origin, _s, out)
  _q.normalize()
  let r = 0
  let gr = 0
  let b = 0
  let total = 0
  for (let i = 0; i < strips; i++) {
    const u = -1 + (2 * (i + 0.5)) / strips
    const weight = Math.sqrt(1 - u * u)
    const a = u * SUN_ANGULAR_RADIUS
    _d.copy(_s).multiplyScalar(Math.cos(a)).addScaledVector(_q, Math.sin(a))
    atmosphereTransmittance(origin, _d, out)
    r += out.x * weight
    gr += out.y * weight
    b += out.z * weight
    total += weight
  }
  return out.set(r / total, gr / total, b / total)
}

/** Отношение освещённости от Луны к освещённости от Солнца в полнолуние (как у takram). */
export const MOON_TO_SUN = 2.5e-6

/**
 * Порог свечения неба от Луны: множитель Луны (MOON_TO_SUN · фаза) × экспозиция. Небо, освещённое
 * как Солнцем, не ярче примерно 1e5 кд/м², так что ниже порога вклад Луны в кадре меньше 1e-4 —
 * его не считаем (днём и в узкую фазу).
 */
export const MOON_SKY_MIN = 1e-9

/**
 * Блеск Луны относительно полнолуния по фазовому углу (Allen: m = −12,73 + 0,026·|α| + 4·10⁻⁹·α⁴,
 * α в градусах). Фазовый угол — 180° минус угол между Солнцем и Луной, видимыми с орбиты.
 */
export function moonPhaseFactor(sunDirection: Vector3, moonDirection: Vector3): number {
  const elongation = Math.acos(Math.min(1, Math.max(-1, sunDirection.dot(moonDirection)))) / DEG
  const alpha = 180 - elongation
  return 10 ** (-0.4 * (0.026 * alpha + 4e-9 * alpha ** 4))
}

// ---------------------------------------------------------------------------------------------
// Кадр и части

/** Что окружению нужно знать о кадре: только числа, без ссылок на мир и камеру приложения. */
export interface FarFrame {
  /** Юлианская дата. */
  jd: number
  /** Положение центра масс станции в ИСК, м. */
  stationPosition: Vector3
  /** Смещение камеры от центра масс станции в осях сцены (= ИСК), м (`rig.lifPosition`). */
  cameraOffset: Vector3
  /** Единичное направление на Солнце (от станции), ИСК. */
  sunDirection: Vector3
  /** Единичное направление на Луну (от станции), ИСК. */
  moonDirection: Vector3
  /** Множитель экспозиции (`exposureFromEv100`). */
  exposure: number
  /** Освещённость от Солнца вне атмосферы, лк; по умолчанию SUN_ILLUMINANCE (src/render/exposure.ts). */
  sunIlluminance?: number
}

/** Производные величины кадра, общие для частей. Обновляются в `FarEnvironment.update`. */
export interface FarState {
  jd: number
  exposure: number
  /** Положение центра масс станции в ИСК, м. */
  readonly stationPosition: Vector3
  /** Положение камеры в ИСК, м. */
  readonly cameraEci: Vector3
  /** Центр Земли в сцене (относительно камеры), м. */
  readonly earthCenter: Vector3
  /** Поворот ГСК → сцена (для сеток, связанных с Землёй). */
  readonly earthQuaternion: Quaternion
  /** Поворот ИСК → ГСК на дату. */
  readonly eciToEcef: Matrix3
  /** Матрица «сцена → ГСК» (то, что получает takram). */
  readonly worldToEcef: Matrix4
  readonly sunDirection: Vector3
  readonly moonDirection: Vector3
  readonly sunDirectionEcef: Vector3
  readonly moonDirectionEcef: Vector3
  /**
   * Доля солнечного света у камеры (RGB): пропускание, усреднённое по диску Солнца, вместе с частью
   * диска за Землёй модели (`sunDiscTransmittance`); 0 — Солнце за Землёй.
   */
  readonly sunTransmittance: Vector3
  /** Блеск Луны относительно полнолуния. */
  moonPhase: number
}

/**
 * Часть дальнего окружения. Координаты объектов — относительно камеры в осях ИСК, метры;
 * дальние материалы освещаются только светом атмосферы (`env.useFarLighting`).
 */
export interface FarPart {
  readonly name: string
  /**
   * Объект для дальней группы (сетка Земли, облаков…). Дальняя плоскость камеры — 10 000 км
   * (CAMERA_FAR в src/render/engine.ts): то, что дальше (Луна), рисуется в фоне или ставится
   * ближе с тем же угловым размером.
   */
  readonly object3d?: Object3D
  /**
   * Вклад в фон: яркость, кд/м² (без экспозиции), по единичному направлению взгляда в осях сцены.
   * Окружение умножает сумму вкладов на экспозицию и пропускание атмосферы и добавляет свечение неба.
   */
  background?(direction: Node<'vec3'>): Node<'vec3'>
  /** Обновление перед кадром, после пересчёта `env.state`. */
  update?(state: FarState): void
  /** Готовность части (загрузка, генерация); съёмка кадра ждёт её через `whenAllReady`. */
  readonly ready?: Promise<void>
  dispose?(): void
}

/** Запись реестра: как создать часть. */
export interface FarPartFactory {
  readonly name: string
  /** Порядок подключения: меньше — раньше (и раньше в сумме фона). */
  readonly order?: number
  create(env: FarEnvironment): FarPart
}

const factories = new Map<string, FarPartFactory>()

/** Регистрирует часть дальнего окружения (вызывается при загрузке модуля части). */
export function registerFarPart(factory: FarPartFactory): void {
  factories.set(factory.name, factory)
}

/** Зарегистрированные части в порядке подключения. */
export function registeredFarParts(): FarPartFactory[] {
  return [...factories.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name))
}

// ---------------------------------------------------------------------------------------------
// Узлы

/** Фон: пересобирается (новый ключ кэша), когда меняется состав частей. */
class FarBackgroundNode extends Node<'vec3'> {
  static get type(): string {
    return 'FarBackgroundNode'
  }

  constructor(private readonly env: FarEnvironment) {
    super('vec3')
  }

  override customCacheKey(): number {
    return this.env.partsVersion
  }

  override setup(_builder: NodeBuilder): Node<'vec3'> {
    return this.env.buildBackground()
  }
}

let lightRegistered = false

export interface FarEnvironmentOptions {
  /** Свечение неба от Луны (с учётом фазы) в фоне. По умолчанию включено. */
  moonScattering?: boolean
}

export class FarEnvironment {
  /** Контекст атмосферы takram (uniform-ы, таблицы). */
  readonly context = new AtmosphereContext()
  /** Свет Солнца для дальних объектов: пропускание атмосферы и свет неба. В сцену не добавляется. */
  readonly sunLight = new AtmosphereLight(1, 'sun')
  /** Свет Луны для дальних объектов (яркость — по фазе). */
  readonly moonLight = new AtmosphereLight(1, 'moon')
  /** Набор света для дальних материалов. */
  readonly lightsNode: LightsNode
  /** Группа дальних объектов: координаты относительно камеры, оси ИСК, м. */
  readonly group = new Group()
  /** Узел фона: присваивается `scene.backgroundNode`. */
  readonly background: Node<'vec3'>
  /** Экспозиция для шейдеров частей (вклады частей в фон окружение умножает на неё само). */
  readonly exposure = uniform(1)
  /** Освещённость от Солнца в таблицах takram, лк (`atmosphereSunIlluminance`). */
  readonly tableSunIlluminance: number
  /** Таблицы атмосферы посчитаны; до этого фон и дальняя группа скрыты. */
  readonly ready: Promise<void>
  readonly state: FarState
  /** Время от первого `update` до готовности таблиц, мс (NaN, пока не готовы). */
  lutMs = Number.NaN
  /** Меняется при добавлении и удалении частей (ключ кэша фона). */
  partsVersion = 0
  readonly moonScattering: boolean

  private readonly parts: FarPart[] = []
  private readonly shown = uniform(0)
  private readonly moonSky = uniform(0)
  private readonly cameraEciKm = uniform(new Vector3())
  private readonly previousContext: WebGPURenderer['contextNode']
  private lutUpdates = 0
  private firstUpdateAt = Number.NaN
  private isReady = false
  private disposed = false
  private resolveReady: () => void = () => {}

  constructor(
    readonly renderer: WebGPURenderer,
    readonly camera: Camera,
    options: FarEnvironmentOptions = {},
  ) {
    if (!lightRegistered) {
      AtmosphereLight.registerNode(AtmosphereLightNode)
      lightRegistered = true
    }
    this.moonScattering = options.moonScattering ?? true

    const ctx = this.context
    ctx.camera = camera
    // Без шумовой текстуры STBN (её файла нет на сайте) и без зерна в одиночном кадре (досье 05, 4.4).
    ctx.raymarchScattering = false
    this.tableSunIlluminance = atmosphereSunIlluminance(ctx.parameters)

    // Яркость Луны задаётся через intensity (её takram учитывает и в свете неба), а цвет узла
    // света — постоянная единица: иначе intensity вошла бы в прямой свет дважды.
    ;(this.moonLight as unknown as { colorNode: Node }).colorNode = vec3(1)
    this.lightsNode = lights([this.sunLight, this.moonLight])

    this.previousContext = renderer.contextNode
    renderer.contextNode = context({
      ...(renderer.contextNode.value as Record<string, unknown>),
      getAtmosphere: () => this.context,
    })

    this.group.name = 'Дальнее окружение'
    this.group.visible = false
    this.background = new FarBackgroundNode(this)

    this.state = {
      jd: 0,
      exposure: 1,
      stationPosition: new Vector3(),
      cameraEci: new Vector3(),
      earthCenter: new Vector3(),
      earthQuaternion: new Quaternion(),
      eciToEcef: new Matrix3(),
      worldToEcef: new Matrix4(),
      sunDirection: new Vector3(1, 0, 0),
      moonDirection: new Vector3(-1, 0, 0),
      sunDirectionEcef: new Vector3(1, 0, 0),
      moonDirectionEcef: new Vector3(-1, 0, 0),
      sunTransmittance: new Vector3(1, 1, 1),
      moonPhase: 1,
    }

    this.ready = new Promise<void>((resolve) => {
      this.resolveReady = resolve
    })
    ctx.lutNode.addEventListener('update', this.onLutUpdate)
  }

  /** Ставит фон и дальнюю группу в сцену. */
  attach(scene: Scene): void {
    scene.backgroundNode = this.background
    scene.add(this.group)
  }

  /** Убирает фон и дальнюю группу из сцены. */
  detach(scene: Scene): void {
    if (scene.backgroundNode === this.background) scene.backgroundNode = null
    scene.remove(this.group)
  }

  /** Подключает часть: её объект — в дальнюю группу, её вклад — в фон. */
  add(part: FarPart): FarPart {
    this.parts.push(part)
    if (part.object3d) this.group.add(part.object3d)
    if (part.background) this.touchBackground()
    return part
  }

  /** Отключает и освобождает часть. */
  remove(part: FarPart): void {
    const i = this.parts.indexOf(part)
    if (i < 0) return
    this.parts.splice(i, 1)
    if (part.object3d) this.group.remove(part.object3d)
    if (part.background) this.touchBackground()
    part.dispose?.()
  }

  /** Создаёт и подключает все зарегистрированные части (или только с перечисленными именами). */
  addRegistered(names?: readonly string[]): FarPart[] {
    const list = registeredFarParts().filter((f) => !names || names.includes(f.name))
    return list.map((f) => this.add(f.create(this)))
  }

  /** Подключённые части. */
  get partList(): readonly FarPart[] {
    return this.parts
  }

  /** Таблицы атмосферы и все подключённые части готовы. */
  whenAllReady(): Promise<void> {
    return Promise.all([this.ready, ...this.parts.map((p) => p.ready)]).then(() => undefined)
  }

  /**
   * Дальний материал: свет атмосферы вместо света сцены. С `lights = false` к материалу не
   * подключаются ни источники сцены, ни её карта окружения, ни затенение окружения: свет от Земли
   * и тени станции — для станции, не для Земли и Луны.
   */
  useFarLighting(material: NodeMaterial): void {
    material.lights = false
    material.lightsNode = this.lightsNode
    material.needsUpdate = true
  }

  /** Обновление перед кадром. */
  update(frame: FarFrame): void {
    if (Number.isNaN(this.firstUpdateAt)) this.firstUpdateAt = performance.now()
    const s = this.state
    s.jd = frame.jd
    s.exposure = frame.exposure
    s.stationPosition.copy(frame.stationPosition)
    cameraPositionEci(frame.stationPosition, frame.cameraOffset, s.cameraEci)
    s.earthCenter.copy(s.cameraEci).negate()
    eciToEcefMatrix(frame.jd, s.eciToEcef)
    worldToEcefMatrix(frame.jd, s.cameraEci, s.worldToEcef)
    ecefToSceneQuaternion(frame.jd, s.earthQuaternion)
    s.sunDirection.copy(frame.sunDirection)
    s.moonDirection.copy(frame.moonDirection)
    directionToEcef(frame.sunDirection, frame.jd, s.sunDirectionEcef)
    directionToEcef(frame.moonDirection, frame.jd, s.moonDirectionEcef)
    sunDiscTransmittance(s.cameraEci, frame.sunDirection, s.sunTransmittance)
    s.moonPhase = moonPhaseFactor(frame.sunDirection, frame.moonDirection)

    const ctx = this.context
    ctx.matrixWorldToECEF.value.copy(s.worldToEcef)
    ctx.matrixECIToECEF.value.setFromMatrix3(s.eciToEcef)
    ctx.sunDirectionECEF.value.copy(s.sunDirectionEcef)
    ctx.moonDirectionECEF.value.copy(s.moonDirectionEcef)
    // Солнце takram приводится к освещённости приложения: небо, свет атмосферы (и от Луны: её свет —
    // доля солнечного) и дымка меняются одним множителем.
    ctx.luminanceScaleUniform.value = frame.exposure * ((frame.sunIlluminance ?? SUN_ILLUMINANCE) / this.tableSunIlluminance)
    this.exposure.value = frame.exposure
    this.moonLight.intensity = s.moonPhase
    this.moonSky.value = MOON_TO_SUN * s.moonPhase
    this.cameraEciKm.value.copy(s.cameraEci).multiplyScalar(1e-3)

    for (const part of this.parts) part.update?.(s)
  }

  /**
   * Воздушная перспектива для кадра: `color` и `depth` — выходы прохода сцены. Фон не трогается
   * (небо в нём уже посчитано), ближние объекты не меняются: отрезок от камеры до них не задевает
   * атмосферу (проверка takram по ближайшей к центру Земли точке отрезка). После — предел яркости.
   */
  postNode(color: Node<'vec4'>, depth: Node): Node<'vec4'> {
    const ap = aerialPerspective(color, depth)
    ap.skyNode = null
    // Поправка takram сдвигает далёкие точки на эллипсоид — для Луны и звёзд это неверно, а
    // глубина здесь точная (обратная с плавающей точкой или логарифмическая).
    ap.correctGeometricError = false
    // Свечение от Луны takram берёт без фазы — в дымке над Землёй его нет (фон фазу учитывает).
    ap.moonScattering = false
    return vec4(min(ap.rgb, LUMINANCE_LIMIT), ap.a)
  }

  /** 1, если луч из камеры по направлению (оси сцены) упирается в Землю (эллипсоид WGS-84), иначе 0. */
  earthOcclusion(direction: Node<'vec3'>): Node<'float'> {
    // Эллипсоид, растянутый вдоль оси Z до сферы единичного радиуса; положение — в километрах:
    // так хватает одинарной точности.
    const stretch = vec3(1 / R_EARTH_EQ, 1 / R_EARTH_EQ, 1 / R_EARTH_POLAR).mul(1000)
    const ro = this.cameraEciKm.mul(stretch)
    const rd = direction.mul(vec3(1, 1, R_EARTH_EQ / R_EARTH_POLAR))
    const a = dot(rd, rd)
    const b = dot(ro, rd)
    const c = dot(ro, ro).sub(1)
    const disc = b.mul(b).sub(a.mul(c))
    return select(disc.greaterThanEqual(0).and(b.lessThan(0)), float(1), float(0))
  }

  /**
   * Пропускание атмосферы и свечение неба (уже с экспозицией) вдоль луча из камеры по направлению
   * в осях сцены: `.get('transmittance')`, `.get('luminance')`. Для лучей в Землю пропускание 0.
   */
  skyTransfer(direction: Node<'vec3'>): LuminanceTransfer {
    const ctx = this.context
    const directionEcef = ctx.matrixWorldToECEF.mul(vec4(direction, 0)).xyz.normalize()
    return getIndirectLuminance(ctx.cameraPositionUnit.add(ctx.altitudeCorrectionUnit), directionEcef, vec2(0), ctx.sunDirectionECEF)
  }

  /** Тело фона; вызывается узлом фона при сборке шейдера. */
  buildBackground(): Node<'vec3'> {
    const ctx = this.context
    const parts = this.parts.filter((p) => p.background)
    const moonScattering = this.moonScattering
    return Fn(() => {
      // Точное направление пикселя: фоновая сфера three.js стоит в камере, нормаль = радиус-вектор,
      // а линейная интерполяция по треугольнику с последующей нормировкой даёт ровно луч взгляда.
      const direction = normalWorldGeometry.normalize().toConst()
      const directionEcef = ctx.matrixWorldToECEF.mul(vec4(direction, 0)).xyz.normalize().toConst()
      const origin = ctx.cameraPositionUnit.add(ctx.altitudeCorrectionUnit).toConst()
      const solar = getIndirectLuminance(origin, directionEcef, vec2(0), ctx.sunDirectionECEF).toConst()
      const inscattering = solar.get('luminance').toVar()
      if (moonScattering) {
        // Второй проход по таблицам — только когда свечение от Луны может быть заметно (ветвь по
        // uniform-у, одинаковая для всех пикселей).
        If(this.moonSky.mul(ctx.luminanceScaleUniform).greaterThan(MOON_SKY_MIN), () => {
          const lunar = getIndirectLuminance(origin, directionEcef, vec2(0), ctx.moonDirectionECEF)
          inscattering.addAssign(lunar.get('luminance').mul(this.moonSky))
        })
      }
      let luminance: Node<'vec3'> = vec3(0)
      for (const part of parts) luminance = luminance.add(part.background!(direction))
      return luminance.mul(this.exposure).mul(solar.get('transmittance')).add(inscattering).mul(this.shown)
    })()
  }

  /** Освобождает таблицы, части и возвращает рендереру прежний контекст. */
  dispose(): void {
    this.disposed = true
    this.context.lutNode.removeEventListener('update', this.onLutUpdate)
    for (const part of [...this.parts]) this.remove(part)
    this.renderer.contextNode = this.previousContext
    this.background.dispose()
    this.context.dispose()
  }

  private touchBackground(): void {
    this.partsVersion++
    this.background.needsUpdate = true
  }

  private readonly onLutUpdate = (): void => {
    this.lutUpdates++
    if (this.lutUpdates !== 4) return
    // Четвёртая часть расчёта записана; флаг расчёта снимается на следующем шаге планировщика.
    const finish = (): void => {
      if (this.disposed || this.isReady) return
      if (this.context.lutNode.updating) {
        setTimeout(finish, 5)
        return
      }
      this.isReady = true
      this.lutMs = performance.now() - this.firstUpdateAt
      this.shown.value = 1
      this.group.visible = true
      this.resolveReady()
    }
    finish()
  }
}
