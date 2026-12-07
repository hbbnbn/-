/**
 * Тени от Солнца: вложенные карты теней и полутень от солнечного диска (решения Р10, Р11;
 * досье 07, раздел 4).
 *
 * Уровни. Несколько каскадов подогнаны к виду камеры: каскад k накрывает срез пирамиды вида
 * между глубинами splits[k−1] и splits[k] (нулевой — от ближней плоскости камеры); дальше
 * работает карта всего комплекса — квадрат со стороной в два радиуса `radius` вокруг `anchor`
 * (центра масс); радиус движок берёт по содержимому станции (`shadowAreaRadius`). Каждый уровень —
 * своя карта со своим узлом тени (`LevelShadowNode`); фрагмент берёт уровень по своей глубине вида,
 * на последних 10 % каскада вес плавно переходит к следующему уровню (шва нет, в полосе перехода
 * считаются оба). Каскад не рисуется, и его вес отдаётся карте комплекса, если его срез не задевает
 * шар комплекса (на общем плане работает одна карта комплекса) или его тексель крупнее 0,8 текселя
 * карты комплекса (при широком поле зрения, у дальнего каскада небольшого комплекса): такой каскад
 * стоил бы целого прохода, а тень не улучшил бы или огрубил.
 *
 * Сторона карты каскада — наибольшее расстояние между вершинами его среза, поэтому она не зависит
 * от поворота камеры, а центр карты ставится на сетку текселей, привязанную к центру комплекса.
 * Сцена строится относительно камеры, и сетка, привязанная к началу координат сцены, ехала бы
 * вместе с камерой: край тени дрожал бы при каждом её сдвиге.
 *
 * Почему не `CSMShadowNode` из примеров three.js, хотя досье 07 его рекомендует: (1) копии
 * `light.shadow` для каскадов он делает через `LightShadow.copy`, а та не переносит `filterNode` —
 * собственная полутень в каскады не попадает; (2) он ровняет карты по сетке от начала координат,
 * то есть от камеры (см. выше); (3) за последним каскадом теней нет вовсе, а дальний каскад грубее
 * карты всего комплекса, которая и нужна на общем плане. Каскады, выбор между ними и смешивание
 * устроены так же, как у него. `SunLight` и `TileShadowNode` ломаются при обратной или
 * логарифмической глубине (досье 07, 4.5).
 *
 * Узел уровня — встроенный `ShadowNode` с тремя отличиями (`LevelShadowNode`):
 *   - в карту рисуются те же грани, что в кадре (у обычного материала — лицевые). r187 по умолчанию
 *     рисует в карту изнанку односторонних материалов (`Renderer`, `_shadowSide`): тогда в карте
 *     лежит дальняя сторона заслонки, и у линии касания она всего на δ/cos выше приёмника — меньше
 *     допуска сравнения, так что вдоль каждой линии касания тень отходила от заслонки на 1,5–2
 *     текселя («висящие» тени). С лицевыми гранями в карте лежит освещённая поверхность, и от
 *     самозатенения её бережёт плоскость приёмника (п. 4 ниже). Явный `material.shadowSide` сильнее;
 *   - карта — только буфер глубины: цветовой буфер, который r187 заводит рядом (Р11), читается
 *     лишь при `renderer.shadowMap.transmitted`, а он выключен. 4 байта на тексель вместо 8;
 *   - проверку выхода за карту делает фильтр, и только поперёк лучей: вдоль лучей обе схемы глубины
 *     ведут себя одинаково (см. «Вне области» ниже).
 *
 * Полутень (PCSS, фильтр каждого уровня):
 *   1. Поиск заслонок: тексель под точкой, восемь его соседей и выборки диска Фогеля радиусом
 *      в предельное ядро; заслонка — тексель, который ближе к Солнцу, чем плоскость приёмника в этом
 *      месте. Соседи ловят тонкие детали (тросы, штыри) у самой тени: между выборками диска больше
 *      5 текселей, и деталь в один-два текселя он находит не всегда. Средняя высота заслонок над
 *      плоскостью приёмника — d, м.
 *   2. Ядро: диск радиусом d·tg α (α — угловой радиус Солнца). Равномерный диск выборок даёт
 *      поперёк прямого края ту же долю открытого солнечного диска, что и настоящее Солнце без
 *      потемнения к краю, так что ширина полутени физическая, а не подобранная.
 *   3. Ядро ограничено снизу одним текселем: уже ядро ничего не добавляет, край рисует тексель
 *      карты, и он ступенчатый. Сверху — 5·√(n/π) текселей при n выборках: при большем радиусе
 *      выборки отстоят друг от друга дальше чем на 5 текселей, и тень тонкой детали рассыпается
 *      в шум. Предел — в текселях, то есть в метрах он у каждой карты свой (у каскада 0–1,2 м
 *      «Ультра» вдвое меньше, чем у «Высокого»). Поэтому каскад, у которого ядро упёрлось бы
 *      в предел, отдаёт фрагмент карте комплекса (`handoff`): от 80 до 100 % предела вес линейно
 *      переходит к ней, дальше её считает только она. Тексель карты комплекса крупнее, но такое
 *      ядро накрывает несколько её текселей, и ширина полутени остаётся физической до предела
 *      уже самой карты комплекса (у «Высокого» заслонки дальше ~18 м при радиусе 10,5 м). Если
 *      тексель карты комплекса крупнее предела каскада («Низкий» с кораблями), переход идёт
 *      от предела каскада до её текселя: там одно ядро уже, другое шире физического, и при
 *      линейной доле их среднее — ровно физическое (`shadowMath.handoffShare`). Полутень высокой
 *      заслонки тянется и дальше предела ядра каскада, куда его поиск заслонок не достаёт: точку
 *      без заслонок рядом каскад проверяет ещё кольцом из восьми выборок на пределе ядра карты
 *      комплекса и, если там есть заслонка с полутенью шире его предела, тоже отдаёт её карте
 *      комплекса — та сама решает, достаёт ли полутень. Без кольца у заслонки в 5 м полутень
 *      обрывалась в 16 мм от края вместо 23 мм, и ширина 10–90 % была на 10 % меньше.
 *   4. Плоскость приёмника: высота заслонки отсчитывается от плоскости приёмника, продолженной
 *      до центра каждого текселя по нормали поверхности, с допуском «четверть текселя +
 *      0,2 × удаление выборки». Иначе широкое ядро на наклонной поверхности затеняет её саму.
 *      Настоящая заслонка отбрасывается этим допуском, только если она ниже 0,2 × удаление;
 *      заслонки, чья полутень достаёт до точки, выше в 215 раз. Наклон плоскости не больше 2
 *      (падение до 63°): у края освещённой стороны выпуклых тел нормаль вершин неточна, и круче
 *      плоскость промахивалась бы на много текселей. Дальше плоскость отстаёт от поверхности,
 *      и само отставание (разность настоящего и учтённого наклона) прибавляется к конусу допуска:
 *      без этого сама поверхность попадала в заслонки — полутень у настоящей заслонки сужалась
 *      или расплывалась с тёмной каймой. Конус остаётся меньше 215 до падения 89,7°, так что
 *      настоящие заслонки он не отбрасывает. Кроме того, точка выборки сдвинута по нормали на один
 *      тексель уровня (`normalBias` встроенного узла): без этого тонкие стойки покрывались тёмным
 *      крапом. На грани, обращённой к Солнцу, это сдвиг по глубине; при косом свете тень ложится
 *      так, будто заслонка на тексель ниже: сдвиг на тексель × tg угла падения.
 *   5. Поворот диска выборок от пикселя к пикселю (шум с чередующимся градиентом): вместо
 *      полос — мелкое зерно в полутени. Зерно привязано к пикселям экрана, а не к поверхности;
 *      менять поворот от кадра к кадру имеет смысл вместе с временным сглаживанием.
 *   6. Грань, отвёрнутая от Солнца (по нормали вершин), тени не считает: она затенена сама собой.
 *      Пока Солнце погашено (тень Земли, свет гаснет яркостью), карты не читаются вовсе.
 *
 * Вне области. Глубина карт — от 2r перед центром до 2r за ним: заслонки и приёмники чуть за шаром
 * не теряются, а точность глубины не страдает (2²⁴ уровней на 4r). Очищенный тексель (s = 1) —
 * пустое место, а не заслонка; приёмник дальше дальней плоскости сравнивается как лежащий на ней
 * и получает тень от заслонок внутри области. При обратной глубине пустая карта читается как
 * s = 1 и раньше затеняла такой приёмник целиком, при логарифмической встроенная проверка его
 * просто пропускала — теперь обе схемы дают одно и то же. Приёмник вне квадрата карты комплекса
 * освещён.
 *
 * Схемы глубины: при обратной глубине теневые камеры тоже обратные (ближняя плоскость = 1),
 * и все сравнения глубин переворачиваются (досье 07, 4.5); фильтр работает с «удалением от
 * Солнца» s ∈ [0; 1], одинаковым в обеих схемах. При логарифмической глубине карты теней
 * ортографические и хранят обычную линейную глубину (`NodeMaterial.setupDepth`).
 *
 * Перестроек материалов при работе нет: уровни создаются один раз, заместители источника —
 * `DirectionalLight` вне сцены (в сцене они были бы новыми источниками света, а это пересборка
 * всех материалов, досье 07, 8.3); каждый кадр меняются только числа: положения заместителей,
 * униформы и флаги `autoUpdate`. В обновлении нет выделения памяти.
 *
 * Формулы (ширина полутени, пределы ядра, охват, вес и полезность каскадов) — в
 * src/render/shadowMath.ts.
 */

import {
  type BufferGeometry,
  DepthTexture,
  DirectionalLight,
  type DirectionalLightShadow,
  type LightShadow,
  type Material,
  Matrix4,
  type Mesh,
  NearestFilter,
  type Node,
  type NodeBuilder,
  type Object3D,
  type PerspectiveCamera,
  RenderTarget,
  type Scene,
  ShadowBaseNode,
  ShadowNode,
  Sphere,
  Vector3,
} from 'three/webgpu'
import {
  Fn,
  If,
  Loop,
  clamp,
  cos,
  dot,
  float,
  floor,
  int,
  interleavedGradientNoise,
  length,
  max,
  min,
  negateOnBackSide,
  normalWorldGeometry,
  positionView,
  property,
  renderGroup,
  screenCoordinate,
  select,
  sin,
  texture,
  uniform,
  vec2,
  vogelDiskSample,
} from 'three/tsl'
import type { SunShadowPreset } from './quality'
import {
  CASCADE_BLEND,
  HANDOFF_START,
  MIN_KERNEL_TEXELS,
  SUN_ANGULAR_RADIUS,
  cascadeRanges,
  cascadeUseful,
  frustumTangents,
  mapWidth,
  marginTexels,
  maxKernelTexels,
  sliceDiameter,
  snap,
} from './shadowMath'

/** Наибольший учитываемый наклон плоскости приёмника к лучам (тангенс; 2 — это 63°). */
const MAX_RECEIVER_SLOPE = 2

/** Допуск сравнения глубин: постоянная часть в текселях и часть, растущая с удалением выборки. */
const BIAS_TEXELS = 0.25
const BIAS_CONE = 0.2

/** Сдвиг точки выборки по нормали поверхности, текселей уровня (п. 4 в начале файла). */
const NORMAL_BIAS_TEXELS = 1

/**
 * Выборок в кольце, которым каскад ищет высокие заслонки за пределом своего ядра (п. 3): полуплоскость
 * заслонки, край которой ближе cos 22,5° ≈ 0,92 радиуса кольца, кольцо находит при любом повороте.
 */
const RING_TAPS = 8

/** Глубина, начиная с которой тексель считается очищенным (пустым), в долях глубины карты. */
const EMPTY_TEXEL = 1 - 1e-6

/** Запас радиуса области над самой дальней точкой содержимого, м (повороты батарей, округление). */
const AREA_MARGIN = 1

/** Наименьший радиус области, м (одна мелкая деталь в режиме просмотра). */
const AREA_MIN_RADIUS = 2

type F = Node<'float'>
type V2 = Node<'vec2'>
type V3 = Node<'vec3'>
type FloatUniform = ReturnType<typeof uniform<'float'>>

/*
 * Величины фрагмента, общие для всех уровней: переменные шейдера (как `shadowPositionWorld`
 * в three.js), а не узлы одной сборки. Пишет их `SunShadowNode.setup` до ветвей уровней, читают
 * фильтры уровней. Встроенный узел тени собирает свой граф один раз и отдаёт его всем материалам,
 * поэтому передавать фильтрам узлы конкретной сборки нельзя: остальные материалы получили бы
 * чужие узлы.
 */
/** Наклон плоскости приёмника: рост глубины на единицу смещения поперёк лучей по осям карты. */
const receiverSlope = property('vec2', 'sunShadowSlope')
/** На сколько настоящий наклон приёмника больше учтённого (длина разности; 0, если не прижат). */
const receiverLag = property('float', 'sunShadowLag')
/** Поворот диска выборок, рад. */
const sampleTurn = property('float', 'sunShadowTurn')
/** Доля веса, которую каскад отдаёт карте комплекса (п. 3 в начале файла): пишет фильтр каскада. */
const handoff = property('float', 'sunShadowHandoff')

/** Один уровень вложенных теней. */
export interface ShadowLevel {
  /** Название для отчётов: «каскад 0–1,2 м» или «комплекс». */
  readonly name: string
  /** Каскад (а не карта всего комплекса). */
  readonly cascade: boolean
  /** Заместитель источника: носитель положения и карты; в сцену не добавляется. */
  readonly light: DirectionalLight
  readonly shadow: DirectionalLightShadow
  /** Узел тени этого уровня. */
  readonly node: Node
  /** Сторона карты, текселей. */
  readonly mapSize: number
  /** Пределы по глубине вида, м (у карты комплекса дальний — бесконечность). */
  readonly from: number
  readonly to: number
  /** Сторона карты, м (униформа фильтра). */
  readonly width: FloatUniform
  /** Глубина карты вдоль лучей, м (униформа фильтра). */
  readonly depth: FloatUniform
  /** 1 — каскад работает в этом кадре, 0 — его вес отдан карте комплекса (униформа). */
  readonly use: FloatUniform
  /** Тексель каскада не крупнее 0,8 текселя карты комплекса (при последней подгонке сторон). */
  finer: boolean
  /** Карта нужна в этом кадре: срез задевает шар комплекса, и каскад заметно мельче карты комплекса. */
  active: boolean
}

/** Что встроенный `ShadowNode` передаёт фильтру. */
type FilterInputs = {
  readonly depthTexture: DepthTexture
  readonly shadowCoord: V3
}

type RenderObjectFunction = ReturnType<ShadowBaseNode['getShadowRenderObjectFunction']>

/** То, что функция отрисовки в карту зовёт у рендерера и объекта (типы three.js тут неточны). */
type ShadowDrawRenderer = {
  renderObject(...args: Parameters<RenderObjectFunction>): void
}
type ShadowHooks = {
  onBeforeShadow(...args: unknown[]): void
  onAfterShadow(...args: unknown[]): void
}

/**
 * Встроенный узел тени с тремя отличиями (см. начало файла): те же грани, что в кадре; карта —
 * только глубина; проверка выхода за карту — в фильтре.
 */
class LevelShadowNode extends ShadowNode {
  private drawFunction: RenderObjectFunction | null = null
  private drawRenderer: unknown = null

  /** Карта — только буфер глубины (вместо `ShadowNode.setupRenderTarget`, который заводит и цветовой). */
  setupRenderTarget(shadow: LightShadow): { shadowMap: RenderTarget; depthTexture: DepthTexture } {
    const { width, height } = shadow.mapSize
    const depthTexture = new DepthTexture(width, height)
    depthTexture.name = 'ShadowDepthTexture'
    // Фильтр читает глубины как есть, без аппаратного сравнения; без NearestFilter текстура глубины
    // на WebGL2 неполна, и каждое чтение даёт 0 (досье 07, сниппеты).
    depthTexture.compareFunction = null
    const shadowMap = new RenderTarget(width, height, { count: 0, depthTexture })
    return { shadowMap, depthTexture }
  }

  /** Фильтр без проверки выхода за карту: её делает сам фильтр (см. начало файла). */
  setupShadowFilter(_builder: NodeBuilder, inputs: { filterFn: (inputs: FilterInputs) => Node } & FilterInputs): Node {
    return inputs.filterFn({ depthTexture: inputs.depthTexture, shadowCoord: inputs.shadowCoord })
  }

  /**
   * Отрисовка объекта в карту: как у three.js, но материал без явного `shadowSide` рисуется теми же
   * гранями, что в кадре. `shadowSide` ставится только на время вызова: в ключ кэша прохода сцены
   * он не попадает, а ключ прохода теней строится по стороне на момент отрисовки.
   */
  override getShadowRenderObjectFunction(renderer: unknown, shadow?: LightShadow): RenderObjectFunction {
    if (this.drawFunction && this.drawRenderer === renderer) return this.drawFunction
    const draw = renderer as ShadowDrawRenderer
    const shadowCamera = (shadow ?? (this as unknown as { shadow: LightShadow }).shadow).camera
    const fn: RenderObjectFunction = (object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId) => {
      if (object.castShadow !== true) return
      const hooks = object as unknown as ShadowHooks
      const shadowMaterial = (scene as Scene).overrideMaterial
      hooks.onBeforeShadow(renderer, object, camera, shadowCamera, geometry, shadowMaterial, group)
      const own = (material as Material).shadowSide
      if (own === null) material.shadowSide = material.side
      try {
        draw.renderObject(object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId)
      } finally {
        material.shadowSide = own
      }
      hooks.onAfterShadow(renderer, object, camera, shadowCamera, geometry, shadowMaterial, group)
    }
    this.drawFunction = fn
    this.drawRenderer = renderer
    return fn
  }
}

// Рабочие объекты обновления: кадр не выделяет память.
const _a = new Vector3()
const _b = new Vector3()
const _x = new Vector3()
const _y = new Vector3()
const _z = new Vector3()
const _fwd = new Vector3()
const _corner = new Vector3()
const _basis = new Matrix4()
const _origin = new Vector3()
const _up = new Vector3(0, 1, 0)
const _tangents: [number, number] = [0, 0]

/**
 * Узел тени Солнца: ставится в `sun.shadow.shadowNode`. Создаётся один раз на всё время жизни
 * движка; пресет (число уровней, размеры карт, число выборок) после создания не меняется.
 */
export class SunShadowNode extends ShadowBaseNode {
  /** Камера, к виду которой подгоняются каскады (обычно — камера кадра). */
  camera: PerspectiveCamera | null = null
  /** Центр области, которую накрывает карта всего комплекса, в осях сцены, м. */
  readonly anchor = new Vector3()
  /** Радиус этой области (шар, в котором лежат все отбрасывающие и принимающие тень), м. */
  radius = 18

  readonly levels: ShadowLevel[] = []
  readonly preset: SunShadowPreset

  /** Оси светового пространства (как у теневых камер): x, y поперёк лучей, z — на Солнце. */
  private readonly axisX = uniform(new Vector3(1, 0, 0)).setGroup(renderGroup)
  private readonly axisY = uniform(new Vector3(0, 1, 0)).setGroup(renderGroup)
  private readonly axisZ = uniform(new Vector3(0, 0, 1)).setGroup(renderGroup)
  /** 1 — Солнце светит (карты читаются), 0 — погашено. */
  private readonly sunOn = uniform(1).setGroup(renderGroup)
  /** Тексель карты комплекса, м: с ним считается доля, которую каскад отдаёт ей (п. 3). */
  private readonly complexTexel = uniform(0.01).setGroup(renderGroup)

  /** С какими полем зрения, ближней плоскостью и радиусом подогнаны стороны карт. */
  private fitTanX = Number.NaN
  private fitTanY = Number.NaN
  private fitNear = Number.NaN
  private fitRadius = Number.NaN

  constructor(light: DirectionalLight, preset: SunShadowPreset) {
    super(light)
    this.preset = preset
    const fmt = (v: number): string => String(+v.toFixed(2)).replace('.', ',')
    cascadeRanges(preset.splits, 0).forEach(([from, to], k) => {
      const name = `каскад ${fmt(k === 0 ? 0 : preset.splits[k - 1]!)}–${fmt(to)} м`
      this.levels.push(this.makeLevel(name, true, preset.cascadeSize, from, to))
    })
    const last = preset.splits.length > 0 ? preset.splits[preset.splits.length - 1]! : 0
    this.levels.push(this.makeLevel('комплекс', false, preset.stationSize, last * (1 - CASCADE_BLEND), Infinity))
  }

  private makeLevel(name: string, cascade: boolean, mapSize: number, from: number, to: number): ShadowLevel {
    const light = new DirectionalLight(0xffffff, 0)
    light.name = `sun.shadow: ${name}`
    light.castShadow = true
    const shadow = light.shadow
    shadow.mapSize.set(mapSize, mapSize)
    // Смещение по глубине не нужно: допуск сравнения считает фильтр; сдвиг по нормали ставит refit
    // (п. 4 в начале файла).
    shadow.bias = 0
    shadow.normalBias = 0
    const level: ShadowLevel = {
      name,
      cascade,
      light,
      shadow,
      node: new LevelShadowNode(light, shadow) as unknown as Node,
      mapSize,
      from,
      to,
      width: uniform(1).setGroup(renderGroup),
      depth: uniform(1).setGroup(renderGroup),
      use: uniform(1).setGroup(renderGroup),
      finer: true,
      active: true,
    }
    ;(shadow as unknown as { filterNode: unknown }).filterNode = this.makeFilter(level)
    return level
  }

  /** Тексель уровня, м (по размерам, выставленным в последнем обновлении). */
  texel(level: ShadowLevel): number {
    return level.width.value / level.mapSize
  }

  /** Фильтр PCSS для одного уровня (см. начало файла). */
  private makeFilter(level: ShadowLevel) {
    const { blockerSamples, filterSamples } = this.preset
    const n = level.mapSize
    const kernelMax = maxKernelTexels(filterSamples)
    const tanSun = Math.tan(SUN_ANGULAR_RADIUS)
    const complexTexel = this.complexTexel
    return Fn((inputs: FilterInputs, builder: NodeBuilder): F => {
      const { depthTexture, shadowCoord } = inputs
      const reversed = (builder.renderer as { reversedDepthBuffer?: boolean }).reversedDepthBuffer === true
      // Встроенный узел после создания карты ставит фильтрацию по типу карты: читаем без неё.
      depthTexture.compareFunction = null
      depthTexture.minFilter = NearestFilter
      depthTexture.magFilter = NearestFilter

      const W = level.width
      const D = level.depth
      const texelM = W.div(n)
      const toS = (d: F): F => (reversed ? float(1).sub(d) : d)
      // Приёмник дальше дальней плоскости сравнивается как лежащий на ней (см. «Вне области»).
      const sR = min(toS(shadowCoord.z), 1)
      const uvR = shadowCoord.xy
      const grad = receiverSlope.mul(W.div(D))
      const bias0 = texelM.mul(BIAS_TEXELS).div(D)
      // Конус допуска растёт на отставание прижатой плоскости от поверхности (п. 4).
      const biasK = W.mul(receiverLag.add(BIAS_CONE)).div(D)

      // Выборка в центре своего текселя: плоскость приёмника продолжается именно туда.
      // gap — насколько сохранённая поверхность ближе к Солнцу, чем плоскость приёмника (доли D);
      // у очищенного текселя (пустое место) — заведомо отрицательный.
      const probe = (offset: V2): { gap: F; tolerance: F } => {
        const uv = floor(uvR.add(offset).mul(n)).add(0.5).div(n)
        const delta = uv.sub(uvR)
        const stored = toS(texture(depthTexture, uv).x as F)
        const gap = select(stored.lessThan(EMPTY_TEXEL), sR.add(dot(grad, delta)).sub(stored), float(-1))
        return { gap, tolerance: bias0.add(length(delta).mul(biasK)) }
      }

      const lit = float(1).toVar()
      if (level.cascade) handoff.assign(0)
      const inside = uvR.x.greaterThanEqual(0).and(uvR.x.lessThanEqual(1)).and(uvR.y.greaterThanEqual(0)).and(uvR.y.lessThanEqual(1))
      const branch = If(inside, () => {
        const blockerSum = float(0).toVar()
        const blockerCount = float(0).toVar()
        const addBlocker = (offset: V2): void => {
          const p = probe(offset)
          If(p.gap.greaterThan(p.tolerance), () => {
            blockerSum.addAssign(p.gap)
            blockerCount.addAssign(1)
          })
        }
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) addBlocker(vec2(dx / n, dy / n))
        Loop(blockerSamples, ({ i }) => {
          addBlocker(vogelDiskSample(i, int(blockerSamples), sampleTurn).mul(kernelMax / n))
        })

        const limit = texelM.mul(kernelMax)
        const found = If(blockerCount.greaterThan(0), () => {
          const physical = blockerSum.div(blockerCount).mul(D).mul(tanSun).toVar()
          const filter = (): void => {
            const radius = clamp(physical, texelM.mul(MIN_KERNEL_TEXELS), limit).div(W)
            const sum = float(0).toVar()
            Loop(filterSamples, ({ i }) => {
              const p = probe(vogelDiskSample(i, int(filterSamples), sampleTurn.add(1.7)).mul(radius))
              sum.addAssign(select(p.gap.greaterThan(p.tolerance), float(0), float(1)))
            })
            lit.assign(sum.div(filterSamples))
          }
          if (level.cascade) {
            // Доля карте комплекса — как shadowMath.handoffShare: растёт там, где ядро каскада уже
            // прижато пределом, а её ядро ещё прижато её текселем, и среднее остаётся физическим.
            const start = min(max(limit.mul(HANDOFF_START), complexTexel), limit)
            const end = max(limit, complexTexel)
            const share = clamp(physical.sub(start).div(max(end.sub(start), texelM.mul(1e-3))), 0, 1).toVar()
            handoff.assign(share)
            If(share.lessThan(1), filter)
          } else {
            filter()
          }
        })
        if (level.cascade) {
          // Рядом заслонок нет, но высокая заслонка дальше предела ядра может бросать сюда полутень,
          // которой каскад не нарисует. Кольцо выборок на пределе ядра карты комплекса (дальше её
          // полутень не рисует и она): нашлась заслонка с полутенью шире предела каскада — точку
          // считает карта комплекса и решает сама, достаёт ли полутень.
          found.Else(() => {
            const reach = complexTexel.mul(kernelMax).div(W)
            Loop(RING_TAPS, ({ i }) => {
              const angle = sampleTurn.add(float(i).mul((2 * Math.PI) / RING_TAPS))
              const p = probe(vec2(cos(angle), sin(angle)).mul(reach))
              If(p.gap.greaterThan(p.tolerance).and(p.gap.mul(D).mul(tanSun).greaterThan(limit)), () => {
                handoff.assign(1)
              })
            })
          })
        }
      })
      // Точка вне каскада (у подогнанных каскадов не бывает) — к карте комплекса; вне карты
      // комплекса — освещена.
      if (level.cascade) {
        branch.Else(() => {
          handoff.assign(1)
        })
      }
      return lit
    })
  }

  override setup(builder: NodeBuilder): Node {
    const levels = this.levels
    const splits = this.preset.splits
    const complex = levels.length - 1
    return Fn(() => {
      this.setupShadowPosition(builder)
      const result = float(1).toVar()

      // Нормаль вершин со стороны видимой грани; отвёрнутая от Солнца грань затенена сама собой.
      const nrm = negateOnBackSide(normalWorldGeometry) as V3
      const nz = dot(nrm, this.axisZ).toVar()
      If(this.sunOn.lessThan(0.5), () => {
        result.assign(1)
      })
        .ElseIf(nz.lessThanEqual(0), () => {
          result.assign(0)
        })
        .Else(() => {
          // Плоскость приёмника в осях карты: по u — ось x света, по v — минус ось y (координата v
          // перевёрнута в ShadowNode); глубина растёт от Солнца, отсюда −n_x/n_z → +n_x/n_z.
          const slope = vec2(dot(nrm, this.axisX), dot(nrm, this.axisY).negate())
            .div(max(nz, 1e-3))
            .toVar()
          const used = slope.clamp(-MAX_RECEIVER_SLOPE, MAX_RECEIVER_SLOPE).toVar()
          receiverSlope.assign(used)
          receiverLag.assign(length(slope.sub(used)))
          sampleTurn.assign(interleavedGradientNoise(screenCoordinate.xy).mul(2 * Math.PI))

          const z = positionView.z.negate().toVar()
          // Вес, который каскады отдали карте комплекса: выключенные целиком, работающие — долю `handoff`.
          const carry = float(0).toVar()
          levels.forEach((level, k) => {
            // Вес — как levelWeight: подъём в полосе перехода из предыдущего каскада, спад в своей.
            let weight: F = float(1)
            if (k > 0) {
              const before = splits[k - 1]!
              weight = weight.mul(clamp(z.sub(before * (1 - CASCADE_BLEND)).div(before * CASCADE_BLEND), 0, 1))
            }
            if (k < splits.length) {
              const end = splits[k]!
              weight = weight.mul(clamp(float(end).sub(z).div(end * CASCADE_BLEND), 0, 1))
            }
            if (k < complex) {
              const full = weight.toVar()
              const w = full.mul(level.use).toVar()
              carry.addAssign(full.sub(w))
              If(w.greaterThan(0), () => {
                const lit = (level.node as F).toVar()
                result.subAssign(float(1).sub(lit).mul(w).mul(float(1).sub(handoff)))
                carry.addAssign(w.mul(handoff))
              })
            } else {
              const w = weight.add(carry).toVar()
              If(w.greaterThan(0), () => {
                result.subAssign(float(1).sub(level.node as F).mul(w))
              })
            }
          })
        })
      return result
    })() as unknown as Node
  }

  override build(builder: NodeBuilder, output?: string | Node | null): string | Node | null {
    // Обновление этого узла (расстановка карт) должно идти раньше обновлений уровней (их отрисовки).
    ;(builder as unknown as { addSequentialNode(node: Node): void }).addSequentialNode(this)
    return super.build(builder, output)
  }

  /** Расставляет карты под текущие камеру, Солнце и комплекс. Раз за отрисовку, до карт уровней. */
  override updateBefore(): undefined {
    const camera = this.camera
    const sun = this.light as DirectionalLight
    if (!camera) return undefined

    // Оси света — те же, что получат теневые камеры в LightShadow.updateMatrices (lookAt, верх +Y).
    _a.setFromMatrixPosition(sun.matrixWorld)
    _b.setFromMatrixPosition(sun.target.matrixWorld)
    _a.sub(_b)
    if (_a.lengthSq() < 1e-20) _a.set(0, 0, 1)
    _basis.lookAt(_a.normalize(), _origin, _up)
    _x.setFromMatrixColumn(_basis, 0)
    _y.setFromMatrixColumn(_basis, 1)
    _z.setFromMatrixColumn(_basis, 2)
    this.axisX.value.copy(_x)
    this.axisY.value.copy(_y)
    this.axisZ.value.copy(_z)
    this.sunOn.value = sun.intensity > 0 ? 1 : 0

    const radius = Math.max(0.1, this.radius)
    // Плоскость теневых камер — в 2r от центра к Солнцу, глубина карт — 4r (см. «Вне области»).
    const lift = 2 * radius
    frustumTangents(camera.fov, camera.aspect, camera.zoom, _tangents)
    const tanX = _tangents[0]
    const tanY = _tangents[1]
    this.refit(tanX, tanY, camera.near, radius)

    _fwd.set(0, 0, -1).transformDirection(camera.matrixWorld)
    _a.setFromMatrixPosition(camera.matrixWorld)
    const anchorDepth = _b.subVectors(this.anchor, _a).dot(_fwd)
    // Карты перерисовываются, пока перерисовывалась бы карта самого Солнца; разовое обновление
    // (`needsUpdate`) передаётся работающим уровням.
    const redraw = sun.shadow.autoUpdate
    const refresh = sun.shadow.needsUpdate

    const levels = this.levels
    for (let l = 0; l < levels.length; l++) {
      const level = levels[l]!
      let cx = 0
      let cy = 0
      if (level.cascade) {
        // Каскад: середина проекции его среза на плоскость поперёк лучей, от центра комплекса,
        // на сетке текселей.
        let minX = Infinity
        let maxX = -Infinity
        let minY = Infinity
        let maxY = -Infinity
        const near = Math.max(camera.near, level.from)
        for (let i = 0; i < 8; i++) {
          const d = i < 4 ? near : level.to
          _corner.set((i & 1 ? 1 : -1) * tanX * d, (i & 2 ? 1 : -1) * tanY * d, -d).applyMatrix4(camera.matrixWorld).sub(this.anchor)
          const px = _corner.dot(_x)
          const py = _corner.dot(_y)
          minX = Math.min(minX, px)
          maxX = Math.max(maxX, px)
          minY = Math.min(minY, py)
          maxY = Math.max(maxY, py)
        }
        const texel = this.texel(level)
        cx = snap((minX + maxX) / 2, texel)
        cy = snap((minY + maxY) / 2, texel)
        level.active = level.finer && anchorDepth + radius >= near && anchorDepth - radius <= level.to
        level.use.value = level.active ? 1 : 0
      } else {
        level.active = true
      }
      level.light.position.copy(this.anchor).addScaledVector(_x, cx).addScaledVector(_y, cy).addScaledVector(_z, lift)
      level.light.target.position.copy(level.light.position).sub(_z)
      level.light.updateMatrixWorld()
      level.light.target.updateMatrixWorld()
      level.shadow.autoUpdate = redraw && level.active
      if (refresh && level.active) level.shadow.needsUpdate = true
    }
    sun.shadow.needsUpdate = false
    return undefined
  }

  /**
   * Стороны и глубины карт: каскадов — по полю зрения камеры, комплекса — по радиусу; какие каскады
   * стоят своего прохода рядом с картой комплекса. Только при их смене.
   */
  private refit(tanX: number, tanY: number, near: number, radius: number): void {
    if (tanX === this.fitTanX && tanY === this.fitTanY && near === this.fitNear && radius === this.fitRadius) return
    this.fitTanX = tanX
    this.fitTanY = tanY
    this.fitNear = near
    this.fitRadius = radius
    const margin = marginTexels(this.preset.filterSamples)
    const depth = 4 * radius
    for (const level of this.levels) {
      const span = level.cascade ? sliceDiameter(Math.max(near, level.from), level.to, tanX, tanY) : 2 * radius
      const width = mapWidth(span, level.mapSize, margin)
      const cam = level.shadow.camera
      cam.left = -width / 2
      cam.right = width / 2
      cam.top = width / 2
      cam.bottom = -width / 2
      cam.near = 0
      cam.far = depth
      cam.updateProjectionMatrix()
      level.width.value = width
      level.depth.value = depth
      level.shadow.normalBias = (NORMAL_BIAS_TEXELS * width) / level.mapSize
    }
    const complexTexel = this.texel(this.levels[this.levels.length - 1]!)
    this.complexTexel.value = complexTexel
    for (const level of this.levels) level.finer = !level.cascade || cascadeUseful(this.texel(level), complexTexel)
  }

  override dispose(): void {
    for (const level of this.levels) {
      level.node.dispose()
      level.light.dispose()
    }
    super.dispose()
  }
}

/**
 * Радиус шара вокруг `centre`, в котором лежит всё содержимое `root` (по ограничивающим сферам
 * геометрии), с запасом на повороты подвижных частей; в осях `root`, м. Вызывается при смене
 * содержимого (пересборка станции, стенд диагностики), не каждый кадр.
 */
export function shadowAreaRadius(root: Object3D, centre: Vector3): number {
  root.updateMatrixWorld(true)
  const toRoot = new Matrix4().copy(root.matrixWorld).invert()
  const local = new Matrix4()
  const sphere = new Sphere()
  let far = 0
  root.traverse((object) => {
    const mesh = object as Mesh & { isMesh?: boolean; isInstancedMesh?: boolean; boundingSphere?: Sphere | null; computeBoundingSphere?: () => void }
    if (mesh.isMesh !== true || (!mesh.castShadow && !mesh.receiveShadow)) return
    let bounds: Sphere | null
    if (mesh.isInstancedMesh === true) {
      if (!mesh.boundingSphere) mesh.computeBoundingSphere?.()
      bounds = mesh.boundingSphere ?? null
    } else {
      const geometry = mesh.geometry as BufferGeometry
      if (!geometry.boundingSphere) geometry.computeBoundingSphere()
      bounds = geometry.boundingSphere
    }
    if (!bounds || bounds.isEmpty()) return
    local.multiplyMatrices(toRoot, mesh.matrixWorld)
    sphere.copy(bounds).applyMatrix4(local)
    far = Math.max(far, sphere.center.distanceTo(centre) + sphere.radius)
  })
  // Округление вверх до 0,5 м: стороны карт не меняются от мелких правок состава.
  return Math.max(AREA_MIN_RADIUS, Math.ceil((far + AREA_MARGIN) * 2) / 2)
}
