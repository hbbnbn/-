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
 * Яркости — в единицах после предэкспозиции, как у всего кадра: множитель яркости takram
 * (luminanceScale) равен экспозиции (src/render/exposure.ts).
 */

import { Group, Matrix3, Matrix4, Quaternion, Vector3 } from 'three'
import type { Camera, Object3D } from 'three'
import { Node } from 'three/webgpu'
import type { LightsNode, Material, NodeBuilder, UniformNode, WebGPURenderer } from 'three/webgpu'
import { Fn, context, dot, float, lights, min, normalWorldGeometry, select, uniform, vec2, vec3, vec4 } from 'three/tsl'
import {
  AtmosphereContext,
  AtmosphereLight,
  AtmosphereLightNode,
  aerialPerspective,
  getIndirectLuminance,
  type LuminanceTransfer,
} from '../../vendor/takram/three-atmosphere/build/webgpu.js'
import { DEG, R_EARTH_EQ, R_EARTH_POLAR } from '../core/constants'
import { LUMINANCE_LIMIT } from '../render/post'
import { eciToEcef, eciToEcefMatrix } from '../sim/frames'

// ---------------------------------------------------------------------------------------------
// Геометрия кадра (без видеокарты; проверяется тестами tests/environment-frame.test.ts)

/** Положение камеры в ИСК: центр масс станции плюс смещение камеры от него (оси те же), м. */
export function cameraPositionEci(stationPosition: Vector3, cameraOffset: Vector3, out = new Vector3()): Vector3 {
  return out.addVectors(stationPosition, cameraOffset)
}

const _m3 = new Matrix3()
const _v = new Vector3()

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

/** Высота точки над эллипсоидом WGS-84 по нормали к сфере (приближение геодезической), м. */
export function ellipsoidHeight(p: Vector3): number {
  const r = p.length()
  if (r === 0) return -R_EARTH_EQ
  const sinLat = p.z / r
  const cos2 = 1 - sinLat * sinLat
  // Геоцентрический радиус эллипсоида на широте точки.
  const a2 = R_EARTH_EQ * R_EARTH_EQ
  const b2 = R_EARTH_POLAR * R_EARTH_POLAR
  const radius = Math.sqrt((a2 * b2) / (b2 * cos2 + a2 * sinLat * sinLat))
  return r - radius
}

/**
 * Параметры атмосферы для расчёта пропускания на процессоре — те же, что у takram по умолчанию
 * (Bruneton 2017): коэффициенты на метр для красного, зелёного, синего.
 */
export const ATMOSPHERE = {
  /** Толщина слоя над поверхностью, м (6420 − 6360 км). */
  top: 60_000,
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
 * Пропускание атмосферы (RGB) вдоль луча из точки `origin` (ИСК, м) по направлению `direction`
 * (единичное) до выхода из атмосферы; 0, если луч упирается в Землю. Численное интегрирование
 * с параметрами takram — для расчётов на процессоре (цвет солнечного света на станции при заходе,
 * диск Солнца); в шейдерах то же даёт `FarEnvironment.skyTransfer`.
 */
export function atmosphereTransmittance(origin: Vector3, direction: Vector3, out = new Vector3(), steps = 400): Vector3 {
  if (earthRayDistance(origin, direction) >= 0) return out.set(0, 0, 0)
  // Отрезок луча внутри сферы радиуса R_экв + верх атмосферы (охватывает весь слой).
  const top = R_EARTH_EQ + ATMOSPHERE.top
  const b = origin.dot(direction)
  const c = origin.lengthSq() - top * top
  const disc = b * b - c
  if (disc <= 0) return out.set(1, 1, 1)
  const s = Math.sqrt(disc)
  const t0 = Math.max(0, -b - s)
  const t1 = -b + s
  if (t1 <= 0) return out.set(1, 1, 1)
  const dt = (t1 - t0) / steps
  let tauR = 0
  let tauM = 0
  let tauO = 0
  const p = new Vector3()
  for (let i = 0; i < steps; i++) {
    p.copy(origin).addScaledVector(direction, t0 + (i + 0.5) * dt)
    const h = Math.max(0, ellipsoidHeight(p))
    if (h > ATMOSPHERE.top) continue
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

/** Отношение освещённости от Луны к освещённости от Солнца в полнолуние (как у takram). */
export const MOON_TO_SUN = 2.5e-6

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
}

/** Производные величины кадра, общие для частей. Обновляются в `FarEnvironment.update`. */
export interface FarState {
  jd: number
  exposure: number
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
  /** Пропускание атмосферы от камеры к Солнцу (RGB); 0 — Солнце за Землёй. */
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
  /** Объект для дальней группы (сетка Земли, облаков, Луны…). */
  readonly object3d?: Object3D
  /**
   * Вклад в фон: яркость, кд/м² (без экспозиции), по единичному направлению взгляда в осях сцены.
   * Окружение умножает сумму вкладов на экспозицию и пропускание атмосферы и добавляет свечение неба.
   */
  background?(direction: Node<'vec3'>): Node<'vec3'>
  /** Обновление перед кадром, после пересчёта `env.state`. */
  update?(state: FarState): void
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
  /** Экспозиция (= luminanceScale takram) для шейдеров частей. */
  readonly exposure: UniformNode<'float'>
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
    private readonly renderer: WebGPURenderer,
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
    this.exposure = ctx.luminanceScaleUniform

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

  /** Дальний материал: свет атмосферы вместо света сцены, без окружения сцены (свет от Земли — для станции). */
  useFarLighting(material: Material): void {
    const m = material as Material & { lightsNode?: LightsNode | null; envNode?: Node | null }
    m.lightsNode = this.lightsNode
    if ('envNode' in m) m.envNode = vec3(0)
    material.needsUpdate = true
  }

  /** Обновление перед кадром. */
  update(frame: FarFrame): void {
    if (Number.isNaN(this.firstUpdateAt)) this.firstUpdateAt = performance.now()
    const s = this.state
    s.jd = frame.jd
    s.exposure = frame.exposure
    cameraPositionEci(frame.stationPosition, frame.cameraOffset, s.cameraEci)
    s.earthCenter.copy(s.cameraEci).negate()
    eciToEcefMatrix(frame.jd, s.eciToEcef)
    worldToEcefMatrix(frame.jd, s.cameraEci, s.worldToEcef)
    // ГСК → сцена: обратный (транспонированный) поворот.
    _m4.setFromMatrix3(s.eciToEcef).transpose()
    s.earthQuaternion.setFromRotationMatrix(_m4)
    s.sunDirection.copy(frame.sunDirection)
    s.moonDirection.copy(frame.moonDirection)
    directionToEcef(frame.sunDirection, frame.jd, s.sunDirectionEcef)
    directionToEcef(frame.moonDirection, frame.jd, s.moonDirectionEcef)
    atmosphereTransmittance(s.cameraEci, frame.sunDirection, s.sunTransmittance)
    s.moonPhase = moonPhaseFactor(frame.sunDirection, frame.moonDirection)

    const ctx = this.context
    ctx.matrixWorldToECEF.value.copy(s.worldToEcef)
    ctx.matrixECIToECEF.value.setFromMatrix3(s.eciToEcef)
    ctx.sunDirectionECEF.value.copy(s.sunDirectionEcef)
    ctx.moonDirectionECEF.value.copy(s.moonDirectionEcef)
    ctx.luminanceScaleUniform.value = frame.exposure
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
  postNode(color: Node<'vec4'>, depth: Node<'float'>): Node<'vec4'> {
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
    // В километрах, приведённых к единичной сфере: так хватает одинарной точности.
    const radii = vec3(R_EARTH_EQ / 1000, R_EARTH_EQ / 1000, R_EARTH_POLAR / 1000)
    const ro = this.cameraEciKm.div(radii)
    const rd = direction.div(radii)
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
      // Точное направление пикселя: фоновая сфера three.js стоит в камере, нормаль = радиус-вектор.
      const direction = normalWorldGeometry.normalize().toConst()
      const directionEcef = ctx.matrixWorldToECEF.mul(vec4(direction, 0)).xyz.normalize().toConst()
      const origin = ctx.cameraPositionUnit.add(ctx.altitudeCorrectionUnit).toConst()
      const solar = getIndirectLuminance(origin, directionEcef, vec2(0), ctx.sunDirectionECEF).toConst()
      let inscattering: Node<'vec3'> = solar.get('luminance')
      if (moonScattering) {
        const lunar = getIndirectLuminance(origin, directionEcef, vec2(0), ctx.moonDirectionECEF)
        inscattering = inscattering.add(lunar.get('luminance').mul(this.moonSky))
      }
      let luminance: Node<'vec3'> = vec3(0)
      for (const part of parts) luminance = luminance.add(part.background!(direction))
      return luminance.mul(ctx.luminanceScaleUniform).mul(solar.get('transmittance')).add(inscattering).mul(this.shown)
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

const _m4 = new Matrix4()
