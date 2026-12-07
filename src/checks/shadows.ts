/**
 * Проверка теней от Солнца: свет рядом с тенью и отсутствие света в тени, отсутствие «ряби»
 * (самозатенения от погрешности глубины), ширина и положение полутени на каждом уровне карт, тень
 * у линии касания, косой и скользящий свет, приёмник за глубиной карт, тень тонкой заслонки.
 *
 * Сцена: серая ламбертовская карточка 6 × 6 м (альбедо 0,18) в плоскости z = −6 м; над ней —
 * непрозрачная пластина 1 × 1 м толщиной 2 мм с правым краем на x = 0,5 м, нижней гранью на высоте
 * H. Материалы односторонние, без `shadowSide`, как у приложения: в карты попадают те же грани, что
 * в кадр (sunShadow.ts, `LevelShadowNode`), в том числе освещённая сторона самой карточки, так что
 * пункты о ряби проверяют сравнение поверхности с самой собой. Света, кроме Солнца, нет: тень — ноль.
 *
 * Каскады подогнаны, как в приложении: к камере с полем зрения 45° (как по умолчанию) и кадром 16:9,
 * которая стоит там же и смотрит туда же, что и измеряющая. Измеряющая камера узкая, её пиксель на
 * карточке много меньше текселя карты, так что ширина полутени — та, что будет в кадре приложения,
 * рассмотренная в лупу. Уровень карты выбирается по глубине вида, а она у обеих камер одна. Область
 * карты комплекса — радиусом 10,5 м (столько движок берёт у одного «Салюта»), её центр сдвинут
 * от края на дробное число текселей: край не ложится на границу текселя.
 *
 * Ожидаемая ширина 10–90 % — 1,374 радиуса ядра (равномерный диск), а радиус ядра — как у фильтра:
 * физический d·tg α, но не меньше текселя и не больше предела выборок уровня, с передачей карте
 * комплекса и смешиванием уровней в полосе перехода (shadowMath.ts). Где карта позволяет, ожидаемое
 * равно физическому; уровень, тексель и физическое значение названы в тексте пункта.
 *
 *   shadow.lit, .umbra, .acne  H = 2 м, камера в 2,5 м: свет в 120 мм от края (0,1865, 3 %), тень
 *                              там же (ноль, ±0,002), разброс на освещённой части (≤ 2 %)
 *   shadow.penumbra            там же ширина (физически 12,79 мм, каскад 1,2–4 м); 10 %
 *   shadow.edge                там же середина полутени — на краю пластины, ±(½ текселя + ½ пикселя)
 *   shadow.penumbra.c0, .blend, .complex, .far   ширина на других уровнях: камера в 0,6 м (каскад
 *                              0–1,2 м), в 1,14 м (середина полосы перехода, 15 %), в 6 м (карта
 *                              комплекса), в 8 м при радиусе области 20 м (третий каскад «Среднего»
 *                              и «Ультра», у остальных — карта комплекса); 10 %
 *   shadow.penumbra.handoff    H = 5 м, камера в 0,6 м: ядро шире предела каскада 0–1,2 м, и тень
 *                              считает карта комплекса; физически 31,97 мм; 10 %
 *   shadow.near                H = 0,2 м, камера в 0,6 м: физически 1,28 мм, но ядро не уже текселя
 *                              (на «Ультра» — физическое); 15 %
 *   shadow.ratio               отношение ширин при 2 и 0,2 м (у Солнца 10); 15 %
 *   shadow.contact             куб 0,2 м стоит на карточке, Солнце под 45°: средняя яркость в полосе
 *                              0,5–3 текселя от линии касания внутри тени — не больше 2 % света
 *   shadow.tilt45.*, .tilt70.* Солнце под 45° и 70° к нормали и под 30° к перпендикуляру края,
 *                              H = 1 м: свет (E·cos θ, 3 %), ширина на карточке (физическая растянута
 *                              косым светом в √(Lx² + Lz²)/Lz² раз; 15 %), середина полутени (тень края
 *                              вдоль лучей с поправкой на сдвиг по нормали, ±(½ текселя + ½ пикселя))
 *   shadow.graze75.*, .graze85.*  скользящий свет, заслонки нет: средняя яркость (E·cos θ, 3 %) и доля
 *                              пикселей темнее 0,95 медианы (≤ 1 %)
 *   shadow.far.lit, .far.umbra радиус области 1 м, её центр в 2,5 м над карточкой: карточка дальше
 *                              дальней плоскости карт освещена, а тень пластины (она внутри области)
 *                              на ней есть; проверка идёт в обеих схемах глубины
 *   shadow.rod                 стержень 6 мм на высоте 2 м под углом к сетке карты, камера в 2,5 м:
 *                              доля полностью освещённых (≥ 0,9) пикселей середины его тени (полоса
 *                              ±1,5 мм по оси, средняя половина длины) ≤ 1 %
 *
 * Профиль поперёк края — яркость, усреднённая по 16 строкам кадра (вдоль края: поворот выборок
 * фильтра меняется от пикселя к пикселю) и делённая на освещённый уровень за полутенью; положение
 * столбца на карточке — пересечение луча его пикселя с плоскостью карточки.
 */

import { BoxGeometry, Color, Mesh, MeshLambertNodeMaterial, PerspectiveCamera, PlaneGeometry, Vector3 } from 'three/webgpu'
import type { UrlState } from '../app/urlState'
import { setMaterialExposure } from '../materials/library'
import { CAMERA_FAR, CAMERA_NEAR, Engine } from '../render/engine'
import { SUN_ILLUMINANCE, exposureFromEv100 } from '../render/exposure'
import { QUALITY } from '../render/quality'
import { SUN_ANGULAR_RADIUS, edgeMiddle, edgeWidth1090, handoffShare, levelWeight, maxKernelTexels, penumbraWidth1090 } from '../render/shadowMath'
import type { ShadowLevel } from '../render/sunShadow'
import { type CheckItem, type CheckReport, compare } from './index'

const EV100 = 15
const ALBEDO = 0.18
const CARD_Z = -6
const CARD_SIZE = 6
const EDGE_X = 0.5
/** Сторона и толщина пластины-заслонки, м. */
const PLATE = 1
const PLATE_THICKNESS = 0.002
/** Куб, стоящий на карточке: ребро и положение его левой грани по x, м. */
const BLOCK = 0.2
const BLOCK_X = 0.3
/** Стержень: сечение, длина и высота над карточкой, м; угол к оси x (и к сетке карты), рад. */
const ROD = 0.006
const ROD_LENGTH = 1.2
const ROD_HEIGHT = 2
const ROD_ANGLE = (20 * Math.PI) / 180
/** Радиус области карты комплекса, м: у одного «Салюта» и с кораблями. */
const RADIUS = 10.5
const RADIUS_SHIPS = 20
/** Сдвиг центра области от края, м: дробное число текселей на всех уровнях. */
const ANCHOR_OFFSET = new Vector3(0.0371, 0.0213, 0)
/** Направление от точки наблюдения к камере: со стороны света, 37° от нормали карточки. */
const VIEW_DIR = new Vector3(0.6, 0, 0.8)
/** При косом свете камера ниже (53°): иначе пластина закрыла бы ей тень своего края. */
const VIEW_DIR_LOW = new Vector3(0.8, 0, 0.6)
/** Для линии касания — со стороны тени. */
const VIEW_DIR_SHADOW = new Vector3(-0.6, 0, 0.8)
/** Камера приложения, к которой подгоняются каскады (поле зрения — как по умолчанию в urlState). */
const FIT_FOV = 45
const FIT_ASPECT = 16 / 9
/** Сколько строк кадра усредняется вдоль края. */
const ROWS = 16
/** Ширина 10–90 % края, размытого равномерным диском, в радиусах диска (1,374). */
const EDGE_1090 = penumbraWidth1090(1) / Math.tan(SUN_ANGULAR_RADIUS)

/** Яркость по Rec. 709 из линейных RGB. */
function luma(d: Float32Array, i: number): number {
  return 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0)
}

function mean(values: readonly number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length
}

function mm(metres: number): string {
  return (metres * 1000).toFixed(2).replace('.', ',')
}

function num(value: number): string {
  return String(+value.toFixed(2)).replace('.', ',')
}

/** Направление на Солнце под углом θ к нормали карточки (+z) и φ к оси x — перпендикуляру края, градусы. */
function sunAt(theta: number, phi: number): Vector3 {
  const t = (theta * Math.PI) / 180
  const p = (phi * Math.PI) / 180
  return new Vector3(Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p), Math.cos(t))
}

/** Положение сцены для одного замера. */
interface Pose {
  /** Направление на Солнце. */
  sun: Vector3
  /** Точка карточки в центре кадра. */
  target: Vector3
  /** Расстояние камеры от неё, м, и пиксель поперёк луча там, м. */
  distance: number
  pixel: number
  /** Направление от точки к камере (по умолчанию VIEW_DIR). */
  view?: Vector3
  /** Заслонка в кадре и высота нижней грани пластины, м. */
  caster: Mesh | null
  height?: number
  /** Радиус области карты комплекса, м, и её центр (по умолчанию — у края пластины). */
  radius?: number
  anchor?: Vector3
}

/** Ожидаемое по уровням, которые считают точку. */
interface Expectation {
  /** Средний радиус ядра, м (поперёк лучей). */
  kernel: number
  /** Наибольший тексель среди уровней, м. */
  texel: number
  /** Средний сдвиг точки выборки по нормали, м. */
  normalBias: number
  /** Уровни и их тексели — для текста пункта. */
  about: string
}

export async function runShadows(canvas: HTMLCanvasElement, state: UrlState): Promise<CheckReport> {
  const t0 = performance.now()
  const width = state.w ?? 256
  const height = state.h ?? 128
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  const engine = await Engine.create({ canvas, backend: state.backend, depth: state.depth, quality: QUALITY[state.q], studio: true })
  engine.setSize(width, height, 1)
  const { scene, camera, sunLight: sun, sunShadow } = engine
  scene.background = new Color(0, 0, 0)
  for (const light of [engine.earthLight, engine.ambient]) {
    light.intensity = 0
    light.visible = false
  }
  const exposure = exposureFromEv100(EV100)
  setMaterialExposure(exposure)
  /** Яркость карточки при Солнце по нормали. */
  const lit = (ALBEDO * SUN_ILLUMINANCE * exposure) / Math.PI

  const edge = new Vector3(EDGE_X, 0, CARD_Z)
  sun.intensity = SUN_ILLUMINANCE * exposure
  sun.shadow.autoUpdate = true
  const fit = new PerspectiveCamera(FIT_FOV, FIT_ASPECT, CAMERA_NEAR, CAMERA_FAR)
  sunShadow.camera = fit

  const grey = new Color(ALBEDO, ALBEDO, ALBEDO)
  const card = new Mesh(new PlaneGeometry(CARD_SIZE, CARD_SIZE), new MeshLambertNodeMaterial({ color: grey }))
  card.position.copy(edge)
  card.castShadow = true
  card.receiveShadow = true
  const casterMaterial = new MeshLambertNodeMaterial({ color: grey })
  const plate = new Mesh(new BoxGeometry(PLATE, PLATE, PLATE_THICKNESS), casterMaterial)
  const block = new Mesh(new BoxGeometry(BLOCK, BLOCK, BLOCK), casterMaterial)
  block.position.set(BLOCK_X + BLOCK / 2, 0, CARD_Z + BLOCK / 2)
  const rod = new Mesh(new BoxGeometry(ROD_LENGTH, ROD, ROD), casterMaterial)
  rod.position.set(EDGE_X, 0, CARD_Z + ROD_HEIGHT)
  rod.rotation.z = ROD_ANGLE
  const casters = [plate, block, rod]
  for (const mesh of casters) {
    mesh.castShadow = true
    mesh.receiveShadow = false
  }
  scene.add(card, ...casters)

  /**
   * Кадр в своём кадре анимации: проход сцены three.js перерисовывается раз за кадр анимации,
   * и несколько отрисовок подряд без ожидания дали бы одну и ту же картинку.
   */
  const frame = async (): Promise<void> => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    engine.render()
  }
  // Размер буфера сцены известен после первого кадра.
  await frame()
  const size = engine.sceneBufferSize

  const place = async (pose: Pose): Promise<void> => {
    for (const mesh of casters) mesh.visible = mesh === pose.caster
    if (pose.height !== undefined) plate.position.set(EDGE_X - PLATE / 2, 0, CARD_Z + pose.height + PLATE_THICKNESS / 2)
    const anchor = pose.anchor ?? edge.clone().add(ANCHOR_OFFSET)
    sunShadow.anchor.copy(anchor)
    sunShadow.radius = pose.radius ?? RADIUS
    sun.target.position.copy(anchor)
    sun.position.copy(anchor).addScaledVector(pose.sun, 10)
    camera.position.copy(pose.target).addScaledVector(pose.view ?? VIEW_DIR, pose.distance)
    camera.up.set(0, 1, 0)
    camera.lookAt(pose.target)
    camera.fov = (2 * Math.atan(((size.height / 2) * pose.pixel) / pose.distance) * 180) / Math.PI
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    fit.position.copy(camera.position)
    fit.quaternion.copy(camera.quaternion)
    fit.updateMatrixWorld()
    for (let i = 0; i < 3; i++) await frame()
    await engine.finish()
  }

  /** Точка карточки под центром пикселя (c, r) от левого верхнего угла кадра. */
  const ray = new Vector3()
  const cardPoint = (c: number, r: number, out: Vector3): Vector3 => {
    ray.set(((c + 0.5) / size.width) * 2 - 1, 1 - ((r + 0.5) / size.height) * 2, 0.5).unproject(camera).sub(camera.position)
    return out.copy(camera.position).addScaledVector(ray, (CARD_Z - camera.position.z) / ray.z)
  }
  /** Яркости квадрата n × n пикселей вокруг проекции точки. */
  const square = async (p: Vector3, n: number): Promise<number[]> => {
    const ndc = p.clone().project(camera)
    const x = Math.floor(((ndc.x + 1) / 2) * size.width)
    const y = Math.floor(((1 - ndc.y) / 2) * size.height)
    const data = await engine.readSceneLinear(x - n / 2, y - n / 2, n, n)
    const out: number[] = []
    for (let i = 0; i < n * n; i++) out.push(luma(data, i * 4))
    return out
  }
  /** Яркости всех пикселей кадра, у которых точка карточки удовлетворяет `keep`. */
  const select = async (keep: (p: Vector3) => boolean): Promise<number[]> => {
    const data = await engine.readSceneLinear(0, 0, size.width, size.height)
    const p = new Vector3()
    const out: number[] = []
    for (let r = 0; r < size.height; r++) {
      for (let c = 0; c < size.width; c++) if (keep(cardPoint(c, r, p))) out.push(luma(data, (r * size.width + c) * 4))
    }
    return out
  }
  /** Профиль поперёк края по строкам вокруг середины кадра: x на карточке (м) и яркость. */
  const profile = async (): Promise<{ xs: number[]; ls: number[] }> => {
    const yTop = Math.round(size.height / 2 - ROWS / 2)
    const data = await engine.readSceneLinear(0, yTop, size.width, ROWS)
    const p = new Vector3()
    const points: { x: number; l: number }[] = []
    for (let c = 0; c < size.width; c++) {
      let l = 0
      for (let r = 0; r < ROWS; r++) l += luma(data, (r * size.width + c) * 4)
      points.push({ x: cardPoint(c, size.height / 2, p).x, l: l / ROWS })
    }
    points.sort((a, b) => a.x - b.x)
    return { xs: points.map((q) => q.x), ls: points.map((q) => q.l) }
  }

  const samples = sunShadow.preset.filterSamples
  const levels = sunShadow.levels
  const complex = levels[levels.length - 1]!
  /** Радиус ядра уровня, м, при физическом радиусе `rho` (как у фильтра) и доля, отданная карте комплекса. */
  const kernelOf = (level: ShadowLevel, rho: number): { radius: number; share: number } => {
    const clamp = (l: ShadowLevel): number => {
      const texel = sunShadow.texel(l)
      return Math.min(maxKernelTexels(samples) * texel, Math.max(texel, rho))
    }
    if (!level.cascade) return { radius: clamp(level), share: 0 }
    const share = handoffShare(rho, sunShadow.texel(level), samples, sunShadow.texel(complex))
    return { radius: (1 - share) * clamp(level) + share * clamp(complex), share }
  }
  /** Что дадут уровни, которые считают точку на глубине вида z (выключенный каскад отдаёт вес карте комплекса). */
  const expectAt = (z: number, rho: number): Expectation => {
    const splits = sunShadow.preset.splits
    let carry = 0
    const result: Expectation = { kernel: 0, texel: 0, normalBias: 0, about: '' }
    const parts: string[] = []
    levels.forEach((level, k) => {
      let weight = levelWeight(z, k, splits)
      if (level.cascade && !level.active) {
        carry += weight
        return
      }
      if (!level.cascade) weight += carry
      if (weight <= 0) return
      const { radius, share } = kernelOf(level, rho)
      const own = sunShadow.texel(level)
      const coarse = sunShadow.texel(complex)
      result.kernel += weight * radius
      result.normalBias += weight * ((1 - share) * level.shadow.normalBias + share * complex.shadow.normalBias)
      result.texel = Math.max(result.texel, share < 1 ? own : 0, share > 0 ? coarse : 0)
      const where =
        share >= 1
          ? `${level.name} → комплекс, тексель ${mm(coarse)} мм`
          : share > 0
            ? `${level.name} (тексель ${mm(own)} мм) и комплекс (${mm(coarse)} мм), доля ${num(share)}`
            : `${level.name}, тексель ${mm(own)} мм`
      parts.push(weight < 1 ? `${where}, вес ${num(weight)}` : where)
    })
    result.about = parts.join('; ')
    return result
  }
  /**
   * Край тени пластины (нижняя грань на высоте `h`) в середине кадра при Солнце `l`: измеренные
   * ширина 10–90 % и середина по x карточки и ожидаемые по уровням, которые считают глубину вида `z`.
   * Край пластины параллелен оси y, поэтому поперёк края на карточке — ось x, а расстояние поперёк
   * лучей переходит в неё с растяжением √(Lx² + Lz²)/Lz.
   */
  const measureEdge = async (h: number, l: Vector3, z: number) => {
    const e = expectAt(z, (h / l.z) * Math.tan(SUN_ANGULAR_RADIUS))
    const stretch = Math.hypot(l.x, l.z) / l.z
    const middle = EDGE_X - ((h - e.normalBias) * l.x) / l.z
    const { xs, ls } = await profile()
    const pixel = (xs[xs.length - 1]! - xs[0]!) / (xs.length - 1)
    // Освещённый уровень — за полутенью (ядро — диск, дальше его радиуса тень не достаёт).
    const from = middle + 1.5 * e.kernel * stretch + 3 * pixel
    const plateau = mean(ls.filter((_, i) => xs[i]! >= from))
    const fs = ls.map((v) => v / plateau)
    return {
      width: edgeWidth1090(xs, fs),
      middle: edgeMiddle(xs, fs),
      expectedWidth: EDGE_1090 * e.kernel * stretch,
      expectedMiddle: middle,
      middleTolerance: 0.5 * e.texel * stretch + 0.5 * pixel,
      physical: penumbraWidth1090(h / l.z) * stretch,
      about: e.about,
    }
  }

  const items: CheckItem[] = []
  const normal = new Vector3(0, 0, 1)
  const offset = (dx: number): Vector3 => edge.clone().add(new Vector3(dx, 0, 0))

  // Заслонка в 2 м, камера в 2,5 м: свет, тень, рябь, ширина и середина полутени.
  await place({ sun: normal, target: edge, distance: 2.5, pixel: 0.001, caster: plate, height: 2 })
  const litBlock = await square(offset(0.12), 16)
  const litMean = mean(litBlock)
  items.push(compare('shadow.lit', 'освещённая часть карточки в 120 мм от края тени', lit, litMean, 0.03, true))
  const umbraBlock = await square(offset(-0.12), 16)
  items.push(compare('shadow.umbra', 'тень в 120 мм от края: свет не просачивается', 0, Math.max(...umbraBlock), 0.002, false))
  const spread = (Math.max(...litBlock) - Math.min(...litBlock)) / Math.max(1e-9, litMean)
  items.push(compare('shadow.acne', 'разброс яркости на освещённой части (рябь от погрешности глубины)', 0, spread, 0.02, false))
  const far = await measureEdge(2, normal, 2.5)
  items.push(
    compare(
      'shadow.penumbra',
      `ширина полутени 10–90 % при заслонке в 2 м, м (физически ${mm(far.physical)} мм; ${far.about})`,
      far.expectedWidth,
      far.width,
      0.1,
      true,
    ),
  )
  items.push(
    compare('shadow.edge', 'середина полутени (50 %) по x, м: на краю пластины, ±(½ текселя + ½ пикселя)', far.expectedMiddle, far.middle, far.middleTolerance, false),
  )

  // Заслонка в 0,2 м, камера в 0,6 м: ядро упирается в тексель каскада.
  await place({ sun: normal, target: edge, distance: 0.6, pixel: 0.00015, caster: plate, height: 0.2 })
  const near = await measureEdge(0.2, normal, 0.6)
  items.push(
    compare(
      'shadow.near',
      `ширина полутени при заслонке в 0,2 м, м: физически ${mm(near.physical)} мм, ядро не уже текселя (${near.about})`,
      near.expectedWidth,
      near.width,
      0.15,
      true,
    ),
  )
  items.push(
    compare(
      'shadow.ratio',
      'отношение ширин полутени при заслонке в 2 м и в 0,2 м (у Солнца 10)',
      far.expectedWidth / near.expectedWidth,
      far.width / near.width,
      0.15,
      true,
    ),
  )

  // Ширина полутени на остальных уровнях.
  const levelCases = [
    { name: 'shadow.penumbra.c0', what: 'камера в 0,6 м', distance: 0.6, pixel: 0.0003, h: 2, tolerance: 0.1, radius: RADIUS },
    { name: 'shadow.penumbra.blend', what: 'камера в 1,14 м (полоса перехода)', distance: 1.14, pixel: 0.0003, h: 2, tolerance: 0.15, radius: RADIUS },
    { name: 'shadow.penumbra.complex', what: 'камера в 6 м', distance: 6, pixel: 0.0015, h: 2, tolerance: 0.1, radius: RADIUS },
    { name: 'shadow.penumbra.far', what: 'камера в 8 м, радиус области 20 м', distance: 8, pixel: 0.002, h: 2, tolerance: 0.1, radius: RADIUS_SHIPS },
    { name: 'shadow.penumbra.handoff', what: 'камера в 0,6 м', distance: 0.6, pixel: 0.0005, h: 5, tolerance: 0.1, radius: RADIUS },
  ]
  for (const c of levelCases) {
    await place({ sun: normal, target: edge, distance: c.distance, pixel: c.pixel, caster: plate, height: c.h, radius: c.radius })
    const m = await measureEdge(c.h, normal, c.distance)
    items.push(
      compare(
        c.name,
        `ширина полутени 10–90 % при заслонке в ${num(c.h)} м, ${c.what}, м (физически ${mm(m.physical)} мм; ${m.about})`,
        m.expectedWidth,
        m.width,
        c.tolerance,
        true,
      ),
    )
  }

  // Куб на карточке, Солнце под 45°: тень начинается у самой линии касания.
  {
    const l = sunAt(45, 30)
    const base = new Vector3(BLOCK_X, 0, CARD_Z)
    await place({ sun: l, target: base, distance: 0.4, pixel: 0.0001, view: VIEW_DIR_SHADOW, caster: block })
    const e = expectAt(0.4, 0)
    const band = await select((p) => BLOCK_X - p.x >= 0.5 * e.texel && BLOCK_X - p.x <= 3 * e.texel && Math.abs(p.y) <= BLOCK / 4)
    items.push(
      compare(
        'shadow.contact',
        `яркость тени в 0,5–3 текселях от линии касания куба с карточкой, доля света (${e.about}; пикселей ${band.length})`,
        0,
        mean(band) / (lit * l.z),
        0.02,
        false,
      ),
    )
  }

  // Косой свет с двух сторон: плоскость приёмника наклонена по обеим осям карты.
  for (const theta of [45, 70]) {
    const l = sunAt(theta, 30)
    const h = 1
    const target = new Vector3(EDGE_X - (h * l.x) / l.z, (-h * l.y) / l.z, CARD_Z)
    await place({ sun: l, target, distance: 2.5, pixel: 0.001, view: VIEW_DIR_LOW, caster: plate, height: h })
    const litLevel = lit * l.z
    items.push(compare(`shadow.tilt${theta}.lit`, `свет при падении ${theta}°: E·cos θ`, litLevel, mean(await square(target.clone().setX(target.x + 0.12), 16)), 0.03, true))
    const m = await measureEdge(h, l, 2.5)
    items.push(
      compare(
        `shadow.tilt${theta}.width`,
        `ширина полутени поперёк края на карточке при падении ${theta}° и заслонке в 1 м, м (физически ${mm(m.physical)} мм; ${m.about})`,
        m.expectedWidth,
        m.width,
        0.15,
        true,
      ),
    )
    items.push(
      compare(
        `shadow.tilt${theta}.edge`,
        `середина полутени по x при падении ${theta}°, м: тень края вдоль лучей с поправкой на сдвиг по нормали, ±(½ текселя + ½ пикселя)`,
        m.expectedMiddle,
        m.middle,
        m.middleTolerance,
        false,
      ),
    )
  }

  // Скользящий свет без заслонки: карточка сравнивается сама с собой.
  for (const theta of [75, 85]) {
    const l = sunAt(theta, 30)
    await place({ sun: l, target: edge, distance: 2.5, pixel: 0.001, caster: null })
    const values = await square(edge, 64)
    const sorted = [...values].sort((a, b) => a - b)
    const median = sorted[sorted.length >> 1]!
    items.push(compare(`shadow.graze${theta}.lit`, `свет при падении ${theta}°: E·cos θ`, lit * l.z, mean(values), 0.03, true))
    items.push(
      compare(
        `shadow.graze${theta}.acne`,
        `доля пикселей темнее 0,95 медианы при падении ${theta}° (самозатенение)`,
        0,
        values.filter((v) => v < 0.95 * median).length / values.length,
        0.01,
        false,
      ),
    )
  }

  // Приёмник дальше дальней плоскости карт: область радиусом 1 м с центром в 2,5 м над карточкой.
  {
    const anchor = edge.clone().add(ANCHOR_OFFSET).setZ(CARD_Z + 2.5)
    await place({ sun: normal, target: edge, distance: 2.5, pixel: 0.001, caster: plate, height: 2, radius: 1, anchor })
    items.push(compare('shadow.far.lit', 'карточка за дальней плоскостью карт (в 2,5 м за центром области радиусом 1 м): освещена', lit, mean(await square(offset(0.12), 16)), 0.03, true))
    items.push(compare('shadow.far.umbra', 'тень пластины (она внутри области) на такой карточке', 0, Math.max(...(await square(offset(-0.12), 16))), 0.002, false))
  }

  // Тонкий стержень под углом к сетке карты: его тень не рассыпается на освещённые точки.
  {
    await place({ sun: normal, target: edge, distance: 2.5, pixel: 0.001, caster: rod })
    const e = expectAt(2.5, ROD_HEIGHT * Math.tan(SUN_ANGULAR_RADIUS))
    const sin = Math.sin(ROD_ANGLE)
    const cos = Math.cos(ROD_ANGLE)
    // Полоса ±¼ сечения вдоль оси тени и только в средней половине длины стержня: за его концами
    // тени нет, и кадр крупнее 256 × 128 (пиксель тот же, 1 мм) захватывал бы освещённое продолжение.
    const shadow = await select((p) => {
      const dx = p.x - EDGE_X
      return Math.abs(cos * p.y - sin * dx) <= ROD / 4 && Math.abs(cos * dx + sin * p.y) <= ROD_LENGTH / 4
    })
    items.push(
      compare(
        'shadow.rod',
        `доля полностью освещённых пикселей в середине тени стержня ${num(ROD * 1000)} мм на высоте 2 м (${e.about}; пикселей ${shadow.length})`,
        0,
        shadow.filter((v) => v >= 0.9 * lit).length / Math.max(1, shadow.length),
        0.01,
        false,
      ),
    )
  }

  return {
    check: 'shadows',
    backend: engine.backend,
    depthMode: engine.depthMode,
    width: size.width,
    height: size.height,
    items,
    pass: items.every((i) => i.pass || i.informational === true),
    ms: Math.round(performance.now() - t0),
  }
}
