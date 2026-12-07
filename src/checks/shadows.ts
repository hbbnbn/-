/**
 * Проверка теней от Солнца: освещённость рядом с тенью, отсутствие света в тени, отсутствие
 * «ряби» (самозатенения от погрешности глубины) на освещённой поверхности и ширина полутени
 * у далёкой и близкой заслонки.
 *
 * Сцена: серая ламбертовская карточка (альбедо 0,18) в плоскости z = −6 м, Солнце светит вдоль
 * −Z (перпендикулярно карточке); над ней — непрозрачная пластина 1 × 1 м толщиной 2 мм с правым
 * краем на x = 0,5 м, нижней гранью сначала в 2 м от карточки, потом в 0,2 м. Карточка сама тоже
 * попадает в карты теней (тень отбрасывают обе её стороны), поэтому пункт о ряби проверяет
 * сравнение глубин поверхности с самой собой, а не пустую карту.
 *
 * Каскады подогнаны так, как в приложении: к камере с полем зрения 50° и кадром 16:9, которая
 * стоит там же и смотрит туда же, что и измеряющая. Измеряющая камера узкая, её пиксель на
 * карточке много меньше текселя карты, так что ширина полутени в отчёте — та, что будет в кадре
 * приложения, рассмотренная в лупу. Уровень карты выбирается по глубине вида, а она у обеих
 * камер одна. Карта всего комплекса — с охватом как в приложении (радиус 18 м вокруг края).
 *
 * A. Камера в 2,5 м от края со стороны света, под 37° к нормали карточки; пиксель поперёк края
 *    около 1,25 мм; на пресете high край попадает в каскад 1,2–4 м (тексель около 3,8 мм):
 *   shadow.lit       освещённая часть карточки в 120 мм от края: 0,1865 (как в фотометрии), 3 %
 *   shadow.umbra     тень в 120 мм от края: ноль (свет в тень не просачивается), ±0,002
 *   shadow.acne      разброс по квадрату 16 × 16 пикселей на освещённой части: не больше 2 %
 *   shadow.penumbra  ширина полутени по уровням 10–90 % при заслонке в 2 м. У Солнца (диск 0,533°,
 *                    без потемнения к краю) 12,79 мм; допуск 25 %.
 * B. Камера в 0,6 м; пиксель поперёк края около 0,19 мм; каскад 0–1,2 м (тексель около 1,13 мм):
 *   shadow.contact   то же при заслонке в 0,2 м: физически 1,279 мм. Карта не различает край точнее
 *                    текселя: ядро фильтра не уже текселя (sunShadow.ts, п. 3), и ширина 10–90 %
 *                    у края не меньше 1,37 текселя. Поэтому допуск — один тексель покрывающего
 *                    каскада; уровень и его тексель названы в тексте пункта.
 *   shadow.ratio     отношение двух ширин: у Солнца 10, у полутени постоянной ширины было бы 1.
 *                    Нужно не меньше 5.
 *
 * Профиль поперёк края — яркость, усреднённая по 16 строкам кадра (вдоль края: поворот выборок
 * фильтра меняется от пикселя к пикселю) и делённая на освещённый уровень; положение столбца
 * на карточке — пересечение луча его пикселя с плоскостью карточки.
 */

import { BoxGeometry, Color, DoubleSide, Mesh, MeshLambertNodeMaterial, PerspectiveCamera, PlaneGeometry, Vector3 } from 'three/webgpu'
import type { UrlState } from '../app/urlState'
import { setMaterialExposure } from '../materials/library'
import { CAMERA_FAR, CAMERA_NEAR, Engine } from '../render/engine'
import { SUN_ILLUMINANCE, exposureFromEv100 } from '../render/exposure'
import { QUALITY } from '../render/quality'
import { levelAt, penumbraWidth1090 } from '../render/shadowMath'
import { type CheckItem, type CheckReport, atLeast, compare } from './index'

const EV100 = 15
const ALBEDO = 0.18
const CARD_Z = -6
const EDGE_X = 0.5
/** Сторона и толщина пластины-заслонки, м. */
const PLATE = 1
const PLATE_THICKNESS = 0.002
/** Высоты нижней грани пластины над карточкой, м. */
const FAR_HEIGHT = 2
const NEAR_HEIGHT = 0.2
/** Направление от края к камере: со стороны света, 37° от нормали карточки. */
const VIEW_DIR = new Vector3(0.6, 0, 0.8)
/** Камера приложения, к которой подгоняются каскады. */
const FIT_FOV = 50
const FIT_ASPECT = 16 / 9
/** Сколько строк кадра усредняется вдоль края. */
const ROWS = 16

/** Яркость по Rec. 709 из линейных RGB. */
function luma(d: Float32Array, i: number): number {
  return 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0)
}

/**
 * Ширина перехода профиля края от 10 до 90 %: `xs` по возрастанию (от тени к свету), `fs` — доля
 * света. Уровень 10 % ищется от тени, 90 % — от света, так что шум на плато не мешает.
 */
export function edgeWidth1090(xs: readonly number[], fs: readonly number[]): number {
  const n = Math.min(xs.length, fs.length)
  const at = (i: number, level: number): number => {
    const a = fs[i - 1]!
    const b = fs[i]!
    return xs[i - 1]! + ((level - a) / Math.max(1e-12, b - a)) * (xs[i]! - xs[i - 1]!)
  }
  let x10 = Number.NaN
  for (let i = 1; i < n; i++) {
    if (fs[i - 1]! < 0.1 && fs[i]! >= 0.1) {
      x10 = at(i, 0.1)
      break
    }
  }
  let x90 = Number.NaN
  for (let i = n - 1; i > 0; i--) {
    if (fs[i - 1]! < 0.9 && fs[i]! >= 0.9) {
      x90 = at(i, 0.9)
      break
    }
  }
  return x90 - x10
}

function mm(metres: number): string {
  return (metres * 1000).toFixed(2).replace('.', ',')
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

  const edge = new Vector3(EDGE_X, 0, CARD_Z)
  sun.intensity = SUN_ILLUMINANCE * exposure
  sun.position.copy(edge).add(new Vector3(0, 0, 10))
  sun.target.position.copy(edge)
  sun.shadow.autoUpdate = true
  sunShadow.anchor.copy(edge)
  sunShadow.radius = engine.shadowRadius
  const fit = new PerspectiveCamera(FIT_FOV, FIT_ASPECT, CAMERA_NEAR, CAMERA_FAR)
  sunShadow.camera = fit

  const grey = new Color(ALBEDO, ALBEDO, ALBEDO)
  const cardMaterial = new MeshLambertNodeMaterial({ color: grey })
  cardMaterial.shadowSide = DoubleSide
  const card = new Mesh(new PlaneGeometry(3, 3), cardMaterial)
  card.position.copy(edge)
  card.castShadow = true
  card.receiveShadow = true
  const plate = new Mesh(new BoxGeometry(PLATE, PLATE, PLATE_THICKNESS), new MeshLambertNodeMaterial({ color: grey }))
  plate.castShadow = true
  plate.receiveShadow = false
  scene.add(card, plate)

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
  /** Ставит пластину на высоту `lift` и узкую камеру в `distance` от края с пикселем `pixel` (м поперёк луча). */
  const setup = async (lift: number, distance: number, pixel: number): Promise<void> => {
    plate.position.set(EDGE_X - PLATE / 2, 0, CARD_Z + lift + PLATE_THICKNESS / 2)
    camera.position.copy(edge).addScaledVector(VIEW_DIR, distance)
    camera.up.set(0, 1, 0)
    camera.lookAt(edge)
    camera.fov = (2 * Math.atan(((size.height / 2) * pixel) / distance) * 180) / Math.PI
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    fit.position.copy(camera.position)
    fit.quaternion.copy(camera.quaternion)
    fit.updateMatrixWorld()
    for (let i = 0; i < 3; i++) await frame()
    await engine.finish()
  }
  const toPixel = (p: Vector3): [number, number] => {
    const ndc = p.clone().project(camera)
    return [Math.floor(((ndc.x + 1) / 2) * size.width), Math.floor(((1 - ndc.y) / 2) * size.height)]
  }
  const block = async (p: Vector3, n: number): Promise<number[]> => {
    const [x, y] = toPixel(p)
    const data = await engine.readSceneLinear(x - n / 2, y - n / 2, n, n)
    const out: number[] = []
    for (let i = 0; i < n * n; i++) out.push(luma(data, i * 4))
    return out
  }
  /** Профиль поперёк края по строкам вокруг середины кадра: положение на карточке (м) и яркость. */
  const profile = async (): Promise<{ xs: number[]; ls: number[] }> => {
    const yTop = Math.round(size.height / 2 - ROWS / 2)
    const data = await engine.readSceneLinear(0, yTop, size.width, ROWS)
    const origin = camera.position
    const ray = new Vector3()
    const ndcY = 1 - ((size.height / 2 + 0.5) / size.height) * 2
    const points: { x: number; l: number }[] = []
    for (let c = 0; c < size.width; c++) {
      ray.set(((c + 0.5) / size.width) * 2 - 1, ndcY, 0.5).unproject(camera).sub(origin)
      const x = origin.x + ((CARD_Z - origin.z) / ray.z) * ray.x
      let l = 0
      for (let r = 0; r < ROWS; r++) l += luma(data, (r * size.width + c) * 4)
      points.push({ x, l: l / ROWS })
    }
    points.sort((a, b) => a.x - b.x)
    return { xs: points.map((p) => p.x), ls: points.map((p) => p.l) }
  }
  /** Уровень карты, накрывающий край при взгляде с расстояния `distance`, и его тексель, м. */
  const covering = (distance: number): { name: string; texel: number } => {
    const level = sunShadow.levels[levelAt(distance, sunShadow.preset.splits)]!
    return { name: level.name, texel: sunShadow.texel(level) }
  }

  const items: CheckItem[] = []

  // A: заслонка в 2 м, камера в 2,5 м.
  const farDistance = 2.5
  await setup(FAR_HEIGHT, farDistance, 0.001)
  const lit = (ALBEDO * SUN_ILLUMINANCE * exposure) / Math.PI
  const litBlock = await block(new Vector3(EDGE_X + 0.12, 0, CARD_Z), 16)
  const litMean = litBlock.reduce((s, v) => s + v, 0) / litBlock.length
  items.push(compare('shadow.lit', 'освещённая часть карточки в 120 мм от края тени', lit, litMean, 0.03, true))
  const umbraBlock = await block(new Vector3(EDGE_X - 0.12, 0, CARD_Z), 16)
  items.push(compare('shadow.umbra', 'тень в 120 мм от края: свет не просачивается', 0, Math.max(...umbraBlock), 0.002, false))
  const spread = (Math.max(...litBlock) - Math.min(...litBlock)) / Math.max(1e-9, litMean)
  items.push(compare('shadow.acne', 'разброс яркости на освещённой части (рябь от погрешности глубины)', 0, spread, 0.02, false))
  const far = await profile()
  const farWidth = edgeWidth1090(
    far.xs,
    far.ls.map((l) => l / Math.max(1e-9, litMean)),
  )
  const farLevel = covering(farDistance)
  items.push(
    compare(
      'shadow.penumbra',
      `ширина полутени 10–90 % при заслонке в 2 м, м (${farLevel.name}, тексель ${mm(farLevel.texel)} мм)`,
      penumbraWidth1090(FAR_HEIGHT),
      farWidth,
      0.25,
      true,
    ),
  )

  // B: заслонка в 0,2 м, камера в 0,6 м.
  const nearDistance = 0.6
  await setup(NEAR_HEIGHT, nearDistance, 0.00015)
  const near = await profile()
  const plateau = near.ls.filter((_, i) => near.xs[i]! > EDGE_X + 0.008)
  const nearLit = plateau.reduce((s, v) => s + v, 0) / Math.max(1, plateau.length)
  const nearWidth = edgeWidth1090(
    near.xs,
    near.ls.map((l) => l / Math.max(1e-9, nearLit)),
  )
  const nearLevel = covering(nearDistance)
  items.push(
    compare(
      'shadow.contact',
      `ширина полутени 10–90 % при заслонке в 0,2 м, м; допуск — тексель (${nearLevel.name}, ${mm(nearLevel.texel)} мм)`,
      penumbraWidth1090(NEAR_HEIGHT),
      nearWidth,
      nearLevel.texel,
      false,
    ),
  )
  items.push(
    atLeast(
      'shadow.ratio',
      'отношение ширин полутени при заслонке в 2 м и в 0,2 м (у Солнца 10)',
      penumbraWidth1090(FAR_HEIGHT) / penumbraWidth1090(NEAR_HEIGHT),
      farWidth / nearWidth,
      5,
    ),
  )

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
