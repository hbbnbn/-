/**
 * Тени от Солнца: вложенные карты теней и полутень от солнечного диска (решения Р10, Р11;
 * досье 07, раздел 4).
 *
 * Уровни. Несколько каскадов подогнаны к виду камеры: каскад k накрывает срез пирамиды вида
 * между глубинами splits[k−1] и splits[k] (нулевой — от ближней плоскости камеры); дальше
 * работает карта всего комплекса — квадрат со стороной в два радиуса `radius` вокруг `anchor`
 * (центра масс). Каждый уровень — своя карта со своим встроенным `ShadowNode` three.js; фрагмент
 * берёт уровень по своей глубине вида, на последних 10 % каскада вес плавно переходит к следующему
 * уровню (шва нет, в полосе перехода считаются оба). Каскад, срез которого не задевает шар
 * комплекса, не перерисовывается: на общем плане работает одна карта комплекса.
 *
 * Сторона карты каскада — наибольшее расстояние между вершинами его среза, поэтому она не зависит
 * от поворота камеры, а центр карты ставится на сетку текселей, привязанную к центру комплекса.
 * Сцена строится относительно камеры, и сетка, привязанная к началу координат сцены, ехала бы
 * вместе с камерой: край тени дрожал бы при каждом её сдвиге.
 *
 * Почему не `CSMShadowNode` из примеров three.js, хотя досье 07 его рекомендует: (1) копии
 * `light.shadow` для каскадов он делает через `LightShadow.copy`, а та не переносит `filterNode` —
 * собственная полутень в каскады не попадает; (2) он ровняет карты по сетке от начала координат,
 * то есть от камеры (см. выше); (3) за последним каскадом теней нет вовсе, а каскад 12–30 м
 * (тексель 28 мм при 2048²) грубее карты всего комплекса (18 мм), которая и нужна на общем плане.
 * Каскады, выбор между ними и смешивание устроены так же, как у него, и на тех же встроенных
 * `ShadowNode`, которые досье проверило со всеми схемами глубины. `SunLight` и `TileShadowNode`
 * ломаются при обратной или логарифмической глубине (досье 07, 4.5).
 *
 * Полутень (PCSS, фильтр `filterNode` каждого уровня):
 *   1. Поиск заслонок: тексель под точкой и выборки диска Фогеля радиусом в предельное ядро
 *      вокруг неё; заслонка — тексель, который ближе к Солнцу, чем плоскость приёмника в этом
 *      месте. Средняя высота заслонок над плоскостью приёмника — d, м.
 *   2. Ядро: диск радиусом d·tg α (α — угловой радиус Солнца). Равномерный диск выборок даёт
 *      поперёк прямого края ту же долю открытого солнечного диска, что и настоящее Солнце без
 *      потемнения к краю, так что ширина полутени физическая, а не подобранная.
 *   3. Ядро ограничено снизу одним текселем: уже ядро ничего не добавляет, край рисует тексель
 *      карты, и он ступенчатый. Сверху — 5·√(n/π) текселей при n выборках: при большем радиусе
 *      выборки отстоят друг от друга дальше чем на 5 текселей, и тень тонкой детали рассыпается
 *      в шум. Полутени шире предела обрезаются до него (в ближнем каскаде high это заслонки дальше
 *      ~4 м); на следующем уровне тексель крупнее, и там они уже физические.
 *   4. Плоскость приёмника: высота заслонки отсчитывается от плоскости приёмника, продолженной
 *      до центра каждого текселя по нормали поверхности (наклон не больше 2), с допуском
 *      «четверть текселя + 0,2 × удаление выборки». Иначе широкое ядро на наклонной поверхности
 *      затеняет её саму. Настоящая заслонка отбрасывается этим допуском, только если она ниже
 *      0,2 × удаление; заслонки, чья полутень достаёт до точки, выше в 215 раз. Круче 2 (у края
 *      освещённой стороны выпуклых тел, где косинус падения меньше 0,45) плоскость отстаёт от
 *      поверхности, и тонкие стойки покрывались тёмным крапом; его снимает сдвиг точки выборки
 *      по нормали на один тексель уровня (`normalBias` встроенного узла): на грани, обращённой
 *      к Солнцу, это сдвиг по глубине, у края — вбок не больше текселя.
 *   5. Поворот диска выборок от пикселя к пикселю (шум с чередующимся градиентом): вместо
 *      полос — мелкое зерно в полутени.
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
 * Формулы (ширина полутени, пределы ядра, охват и вес каскадов) — в src/render/shadowMath.ts.
 */

import {
  type DepthTexture,
  DirectionalLight,
  type DirectionalLightShadow,
  Matrix4,
  NearestFilter,
  type Node,
  type NodeBuilder,
  type PerspectiveCamera,
  ShadowBaseNode,
  Vector3,
} from 'three/webgpu'
import {
  Fn,
  If,
  Loop,
  clamp,
  dot,
  float,
  floor,
  int,
  interleavedGradientNoise,
  length,
  max,
  min,
  normalWorldGeometry,
  positionView,
  renderGroup,
  screenCoordinate,
  select,
  shadow as shadowNodeFor,
  texture,
  uniform,
  vec2,
  vogelDiskSample,
} from 'three/tsl'
import type { SunShadowPreset } from './quality'
import {
  CASCADE_BLEND,
  MIN_KERNEL_TEXELS,
  SUN_ANGULAR_RADIUS,
  cascadeRanges,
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

/** Запас глубины теневых камер за шаром комплекса с каждой стороны, м. */
const DEPTH_MARGIN = 1

/** Сдвиг точки выборки по нормали поверхности, текселей уровня (см. п. 4 в начале файла). */
const NORMAL_BIAS_TEXELS = 1

type F = Node<'float'>
type V2 = Node<'vec2'>
type V3 = Node<'vec3'>
type FloatUniform = ReturnType<typeof uniform<'float'>>

/** Один уровень вложенных теней. */
export interface ShadowLevel {
  /** Название для отчётов: «каскад 0–1,2 м» или «комплекс». */
  readonly name: string
  /** Заместитель источника: носитель положения и карты; в сцену не добавляется. */
  readonly light: DirectionalLight
  readonly shadow: DirectionalLightShadow
  /** Встроенный узел тени three.js для этого уровня. */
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
  /** Карта нужна в этом кадре (её срез задевает шар комплекса). */
  active: boolean
}

/** Что встроенный `ShadowNode` передаёт фильтру. */
type FilterInputs = {
  readonly depthTexture: DepthTexture
  readonly shadowCoord: V3
}

/**
 * Общие для всех уровней величины фрагмента. Считаются в начале узла, вне условных веток:
 * `normalWorldGeometry` объявляет переменную при первом обращении, и внутри ветки одного уровня
 * она была бы не видна ветке другого.
 */
interface FragmentShared {
  /** Наклон плоскости приёмника: рост глубины на единицу смещения поперёк лучей по осям карты. */
  slope: V2
  /** Поворот диска выборок, рад. */
  phi: F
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

  /** Величины фрагмента текущей сборки материала (см. FragmentShared). */
  private shared: FragmentShared | null = null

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
      this.levels.push(this.makeLevel(name, preset.cascadeSize, from, to))
    })
    const last = preset.splits.length > 0 ? preset.splits[preset.splits.length - 1]! : 0
    this.levels.push(this.makeLevel('комплекс', preset.stationSize, last * (1 - CASCADE_BLEND), Infinity))
  }

  private makeLevel(name: string, mapSize: number, from: number, to: number): ShadowLevel {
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
      light,
      shadow,
      node: shadowNodeFor(light, shadow),
      mapSize,
      from,
      to,
      width: uniform(1).setGroup(renderGroup),
      depth: uniform(1).setGroup(renderGroup),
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
    return Fn((inputs: FilterInputs, builder: NodeBuilder): F => {
      const { depthTexture, shadowCoord } = inputs
      const shared = this.shared
      if (!shared) throw new Error('sun.shadow: фильтр уровня собирается вне узла SunShadowNode')
      const reversed = (builder.renderer as { reversedDepthBuffer?: boolean }).reversedDepthBuffer === true
      // Глубины читаются как есть, без аппаратного сравнения; без NearestFilter текстура глубины
      // на WebGL2 неполна, и каждое чтение даёт 0 (досье 07, сниппеты).
      depthTexture.compareFunction = null
      depthTexture.minFilter = NearestFilter
      depthTexture.magFilter = NearestFilter

      const W = level.width
      const D = level.depth
      const texelM = W.div(n)
      const toS = (d: F): F => (reversed ? float(1).sub(d) : d)
      const sR = toS(shadowCoord.z)
      const uvR = shadowCoord.xy
      const grad = shared.slope.mul(W.div(D))
      const bias0 = texelM.mul(BIAS_TEXELS).div(D)
      const biasK = W.mul(BIAS_CONE).div(D)

      // Выборка в центре своего текселя: плоскость приёмника продолжается именно туда.
      // gap — насколько сохранённая поверхность ближе к Солнцу, чем плоскость приёмника (доли D).
      const probe = (offset: V2): { gap: F; tolerance: F } => {
        const uv = floor(uvR.add(offset).mul(n)).add(0.5).div(n)
        const delta = uv.sub(uvR)
        const stored = toS(texture(depthTexture, uv).x as F)
        return { gap: sR.add(dot(grad, delta)).sub(stored), tolerance: bias0.add(length(delta).mul(biasK)) }
      }

      const blockerSum = float(0).toVar()
      const blockerCount = float(0).toVar()
      const addBlocker = (offset: V2): void => {
        const p = probe(offset)
        If(p.gap.greaterThan(p.tolerance), () => {
          blockerSum.addAssign(p.gap)
          blockerCount.addAssign(1)
        })
      }
      addBlocker(vec2(0, 0))
      Loop(blockerSamples, ({ i }) => {
        addBlocker(vogelDiskSample(i, int(blockerSamples), shared.phi).mul(kernelMax / n))
      })

      const lit = float(1).toVar()
      If(blockerCount.greaterThan(0), () => {
        const distance = blockerSum.div(blockerCount).mul(D)
        const radius = clamp(distance.mul(tanSun), texelM.mul(MIN_KERNEL_TEXELS), texelM.mul(kernelMax)).div(W)
        const sum = float(0).toVar()
        Loop(filterSamples, ({ i }) => {
          const p = probe(vogelDiskSample(i, int(filterSamples), shared.phi.add(1.7)).mul(radius))
          sum.addAssign(select(p.gap.greaterThan(p.tolerance), float(0), float(1)))
        })
        lit.assign(sum.div(filterSamples))
      })
      return lit
    })
  }

  override setup(builder: NodeBuilder): Node {
    const levels = this.levels
    const splits = this.preset.splits
    return Fn(() => {
      this.setupShadowPosition(builder)

      // Плоскость приёмника в осях карты: по u — ось x света, по v — минус ось y (координата v
      // перевёрнута в ShadowNode); глубина растёт от Солнца, отсюда −n_x/n_z → +n_x/n_z.
      const nrm = normalWorldGeometry
      const nz = dot(nrm, this.axisZ)
      const nzSafe = select(nz.greaterThanEqual(0), max(nz, 1e-3), min(nz, -1e-3))
      const slope = vec2(dot(nrm, this.axisX), dot(nrm, this.axisY).negate())
        .div(nzSafe)
        .clamp(-MAX_RECEIVER_SLOPE, MAX_RECEIVER_SLOPE)
        .toVar()
      const phi = interleavedGradientNoise(screenCoordinate.xy).mul(2 * Math.PI).toVar()
      this.shared = { slope, phi }

      const z = positionView.z.negate().toVar()
      const result = float(1).toVar()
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
        const w = weight.toVar()
        If(w.greaterThan(0), () => {
          result.subAssign(float(1).sub(level.node as F).mul(w))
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

    const radius = Math.max(0.1, this.radius)
    const lift = radius + DEPTH_MARGIN
    frustumTangents(camera.fov, camera.aspect, camera.zoom, _tangents)
    const tanX = _tangents[0]
    const tanY = _tangents[1]
    this.refit(tanX, tanY, camera.near, radius)

    _fwd.set(0, 0, -1).transformDirection(camera.matrixWorld)
    _a.setFromMatrixPosition(camera.matrixWorld)
    const anchorDepth = _b.subVectors(this.anchor, _a).dot(_fwd)
    const sunOn = sun.shadow.autoUpdate

    const levels = this.levels
    for (let l = 0; l < levels.length; l++) {
      const level = levels[l]!
      let cx = 0
      let cy = 0
      if (Number.isFinite(level.to)) {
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
        level.active = anchorDepth + radius >= near && anchorDepth - radius <= level.to
      } else {
        level.active = true
      }
      level.light.position.copy(this.anchor).addScaledVector(_x, cx).addScaledVector(_y, cy).addScaledVector(_z, lift)
      level.light.target.position.copy(level.light.position).sub(_z)
      level.light.updateMatrixWorld()
      level.light.target.updateMatrixWorld()
      level.shadow.autoUpdate = sunOn && level.active
    }
    return undefined
  }

  /** Стороны и глубины карт: каскадов — по полю зрения камеры, комплекса — по радиусу. Только при их смене. */
  private refit(tanX: number, tanY: number, near: number, radius: number): void {
    if (tanX === this.fitTanX && tanY === this.fitTanY && near === this.fitNear && radius === this.fitRadius) return
    this.fitTanX = tanX
    this.fitTanY = tanY
    this.fitNear = near
    this.fitRadius = radius
    const margin = marginTexels(this.preset.filterSamples)
    const depth = 2 * (radius + DEPTH_MARGIN)
    for (let l = 0; l < this.levels.length; l++) {
      const level = this.levels[l]!
      const span = Number.isFinite(level.to) ? sliceDiameter(Math.max(near, level.from), level.to, tanX, tanY) : 2 * radius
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
  }

  override dispose(): void {
    for (const level of this.levels) {
      level.node.dispose()
      level.light.dispose()
    }
    super.dispose()
  }
}
