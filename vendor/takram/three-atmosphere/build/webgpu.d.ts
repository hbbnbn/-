/**
 * Объявления типов для вендоренной сборки @takram/three-atmosphere 0.19.1 (вход /webgpu) с заплатками
 * из ../../patches. Написаны вручную под @types/three 0.187 и покрывают используемую часть;
 * поля и сигнатуры — по исходникам пакета (src/webgpu/*.ts в архиве npm).
 */

import type { Camera, DirectionalLight, EventDispatcher, Vector3 } from 'three'
import type { AnalyticLightNode, Node, NodeBuilder, UniformNode } from 'three/webgpu'
import type { Ellipsoid } from '../../three-geospatial/build/index.js'

export interface DensityProfileLayer {
  width: number
  expTerm: number
  expScale: number
  linearTerm: number
  constantTerm: number
}

export interface DensityProfile {
  layers: [DensityProfileLayer, DensityProfileLayer]
}

/** Параметры модели атмосферы Брюнетона; длины — в метрах, worldToUnit переводит их в единицы LUT. */
export declare class AtmosphereParameters {
  worldToUnit: number
  solarIrradiance: Vector3
  sunAngularRadius: number
  bottomRadius: number
  topRadius: number
  rayleighDensity: DensityProfile
  rayleighScattering: Vector3
  mieDensity: DensityProfile
  mieScattering: Vector3
  mieExtinction: Vector3
  miePhaseFunctionG: number
  absorptionDensity: DensityProfile
  absorptionExtinction: Vector3
  groundAlbedo: Vector3
  minCosLight: number
  sunRadianceToLuminance: Vector3
  skyRadianceToLuminance: Vector3
  luminanceScale: number
  constructor(options?: Partial<AtmosphereParameters>)
  update(): void
}

/** Поля структуры параметров в шейдере. */
export interface AtmosphereParametersNodeFields {
  worldToUnit: Node<'float'>
  solarIrradiance: Node<'vec3'>
  sunAngularRadius: Node<'float'>
  bottomRadius: Node<'float'>
  topRadius: Node<'float'>
  miePhaseFunctionG: Node<'float'>
  groundAlbedo: Node<'vec3'>
  sunRadianceToLuminance: Node<'vec3'>
  skyRadianceToLuminance: Node<'vec3'>
  luminanceScale: Node<'float'>
}

export type AtmosphereLUTTextureName = 'transmittance' | 'multipleScattering' | 'irradiance'
export type AtmosphereLUTTexture3DName = 'scattering' | 'singleMieScattering' | 'higherOrderScattering'

/**
 * Таблицы (LUT) атмосферы. Считаются на видеокарте после первого кадра, частями в
 * requestIdleCallback; после каждой части — событие 'update' (всего четыре).
 */
export interface AtmosphereLUTNode extends EventDispatcher<{ update: object }> {
  parameters: AtmosphereParameters
  /** Идёт ли расчёт таблиц (в исходнике поле закрытое). */
  readonly updating: boolean
  version: number
  needsUpdate: boolean
  getTextureNode(name: AtmosphereLUTTextureName | AtmosphereLUTTexture3DName): Node
  dispose(): void
}

/** Контекст атмосферы: передаётся материалам через `renderer.contextNode` (getAtmosphere). */
export declare class AtmosphereContext {
  readonly parameters: AtmosphereParameters
  readonly parametersNode: Node & AtmosphereParametersNodeFields
  lutNode: AtmosphereLUTNode

  matrixWorldToECEF: UniformNode<'mat4'>
  matrixECIToECEF: UniformNode<'mat4'>
  sunDirectionECEF: UniformNode<'vec3'>
  moonDirectionECEF: UniformNode<'vec3'>
  matrixMoonFixedToECEF: UniformNode<'mat4'>
  scatteringSampleCount: UniformNode<'vec2'>
  /** Транспонированная matrixWorldToECEF (годится только для направлений); пересчитывается при отрисовке. */
  matrixECEFToWorld: UniformNode<'mat4'>
  cameraPositionECEF: UniformNode<'vec3'>
  altitudeCorrectionECEF: UniformNode<'vec3'>
  cameraHeight: UniformNode<'float'>
  cameraPositionUnit: Node<'vec3'>
  altitudeCorrectionUnit: Node<'vec3'>
  /** Заплатка 02: множитель яркости неба и света атмосферы (предэкспозиция) как uniform. */
  luminanceScaleUniform: UniformNode<'float'>

  camera?: Camera
  ellipsoid: Ellipsoid
  correctAltitude: boolean
  constrainCamera: boolean
  showGround: boolean
  accurateShadowScattering: boolean
  raymarchScattering: boolean

  constructor(parameters?: AtmosphereParameters, lutNode?: AtmosphereLUTNode)
  dispose(): void
}

export declare function getAtmosphereContext(builder: NodeBuilder): AtmosphereContext

/** Направленный свет Солнца (или Луны) с пропусканием атмосферы и светом неба. */
export declare class AtmosphereLight extends DirectionalLight {
  /** Расстояние от цели до положения света. */
  distance: number
  body: 'sun' | 'moon'
  direct: UniformNode<'bool'>
  indirect: UniformNode<'bool'>
  constructor(distance?: number, body?: 'sun' | 'moon')
}

export declare class AtmosphereLightNode extends AnalyticLightNode<AtmosphereLight> {
  constructor(light?: AtmosphereLight | null)
}

/** Узел воздушной перспективы: цвет и глубина прохода сцены → цвет с рассеянием до точки. */
export declare class AerialPerspectiveNode extends Node<'vec4'> {
  colorNode: Node
  depthNode: Node
  normalNode?: Node | null
  /** Небо для пикселей фона; null — фон не трогается. */
  skyNode?: Node | null
  shadowLengthNode?: Node | null
  correctGeometricError: boolean
  lighting: boolean
  transmittance: boolean
  inscattering: boolean
  moonScattering: boolean
  constructor(colorNode: Node, depthNode: Node, normalNode?: Node | null, shadowLengthNode?: Node | null)
}

export declare function aerialPerspective(
  colorNode: Node,
  depthNode: Node,
  normalNode?: Node | null,
  shadowLengthNode?: Node | null,
): AerialPerspectiveNode

/** Структура {luminance, transmittance}: свечение (с учётом luminanceScale) и пропускание. */
export type LuminanceTransfer = {
  get(name: 'luminance' | 'transmittance'): Node<'vec3'>
  toConst(name?: string): LuminanceTransfer
} & Node

/** Структура {direct, indirect}: освещённость от светила и от неба (с учётом luminanceScale). */
export type SplitIlluminance = {
  get(name: 'direct' | 'indirect'): Node<'vec3'>
  toConst(name?: string): SplitIlluminance
} & Node

/**
 * Свечение неба и пропускание вдоль луча до бесконечности. Положение — в единицах LUT
 * (ГСК × worldToUnit), направления — единичные в ГСК.
 */
export declare function getIndirectLuminance(
  camera: Node<'vec3'>,
  rayDirection: Node<'vec3'>,
  shadowLength: Node<'vec2'>,
  lightDirection: Node<'vec3'>,
): LuminanceTransfer

/** То же до точки `point` (единицы LUT, ГСК). */
export declare function getIndirectLuminanceToPoint(
  camera: Node<'vec3'>,
  point: Node<'vec3'>,
  shadowLength: Node<'vec2'>,
  lightDirection: Node<'vec3'>,
): LuminanceTransfer

/** Освещённость площадки в точке (единицы LUT, ГСК) с нормалью `normal`. */
export declare function getSplitIlluminance(
  point: Node<'vec3'>,
  normal: Node<'vec3'>,
  lightDirection: Node<'vec3'>,
): SplitIlluminance

export declare function getIndirectIlluminance(
  point: Node<'vec3'>,
  normal: Node<'vec3'>,
  lightDirection: Node<'vec3'>,
): Node<'vec3'>

/** Средняя яркость диска Солнца над атмосферой (с учётом luminanceScale). */
export declare function getSolarLuminance(): Node<'vec3'>

/**
 * Небо takram: свечение и пропускание вдоль луча взгляда, поверх — звёзды, диски Солнца и Луны.
 * Свечение от Луны (moonScattering) — с постоянным множителем 2,5·10⁻⁶, без фазы.
 */
export declare class SkyNode extends Node<'vec3'> {
  showSun: boolean
  showMoon: boolean
  showStars: boolean
  moonScattering: boolean
  useContextCamera: boolean
  shadowLengthNode?: Node | null
}

/** Небо для полноэкранного прохода (направление — по камере контекста). */
export declare function sky(shadowLengthNode?: Node | null): SkyNode

/** Небо для `scene.backgroundNode` (направление — по развёртке фоновой сферы). */
export declare function skyBackground(shadowLengthNode?: Node | null): SkyNode
