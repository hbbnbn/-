/**
 * Проверка теней от Солнца: освещённость рядом с тенью, отсутствие света в тени, отсутствие
 * «ряби» (самозатенения от погрешности глубины) на освещённой поверхности и ширина полутени.
 *
 * Сцена: серая ламбертовская карточка (альбедо 0,18) в плоскости z = −6 м, Солнце светит вдоль
 * −Z (перпендикулярно карточке), в 2 м перед ней — непрозрачная квадратная заслонка 1 × 1 м
 * с правым краем на x = 0,5 м. Камера сбоку, из точки (3; 0; 0), смотрит на край тени узким
 * углом (1,5°), так что пиксель на карточке — около 1,4 мм. Карта теней настроена как в
 * приложении: та же сторона (пресет) и тот же охват (радиус 18 м), поэтому ширина полутени
 * в отчёте — та, что будет в кадре.
 *
 *   shadow.lit       освещённая часть карточки в 120 мм от края: 0,1865 (как в фотометрии), 3 %
 *   shadow.umbra     тень в 120 мм от края: ноль (свет в тень не просачивается), ±0,002
 *   shadow.acne      разброс по квадрату 16 × 16 пикселей на освещённой части: не больше 2 %
 *   shadow.penumbra  ширина полутени по уровням 10–90 % при заслонке в 2 м. Справочно: у настоящего
 *                    Солнца (диск 0,533°) это 12,8 мм.
 *   shadow.contact   то же при заслонке в 0,2 м: у настоящего Солнца 1,28 мм — в десять раз уже.
 *                    Карта теней с фильтрацией PCF даёт ширину, зависящую от размера текселя,
 *                    а не от расстояния до заслонки, поэтому совпасть с физикой может лишь один
 *                    из двух пунктов. Пока нет мягкой тени с переменной полутенью, оба пункта
 *                    справочные и в итог не входят.
 */

import { BoxGeometry, Color, Mesh, MeshLambertNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu'
import type { UrlState } from '../app/urlState'
import { setMaterialExposure } from '../materials/library'
import { Engine } from '../render/engine'
import { SUN_ILLUMINANCE, exposureFromEv100 } from '../render/exposure'
import { QUALITY } from '../render/quality'
import { type CheckItem, type CheckReport, compare } from './index'

const EV100 = 15
const ALBEDO = 0.18
/** Угловой радиус Солнца (средний), рад. */
const SUN_ANGULAR_RADIUS = ((0.5332 / 2) * Math.PI) / 180
const OCCLUDER_DISTANCE = 2
const EDGE_X = 0.5
const CARD_Z = -6

/** Ширина полутени по уровням 10–90 % для края, освещённого диском углового радиуса α, на расстоянии d. */
export function penumbraWidth1090(distance: number, angularRadius: number): number {
  // Доля площади единичного круга левее прямой x = u.
  const area = (u: number): number => (u * Math.sqrt(1 - u * u) + Math.asin(u)) / Math.PI + 0.5
  let lo = 0
  let hi = 1
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (area(mid) < 0.9) lo = mid
    else hi = mid
  }
  return 2 * lo * distance * Math.tan(angularRadius)
}

export async function runShadows(canvas: HTMLCanvasElement, state: UrlState): Promise<CheckReport> {
  const t0 = performance.now()
  const width = state.w ?? 256
  const height = state.h ?? 128
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  const engine = await Engine.create({ canvas, backend: state.backend, quality: QUALITY[state.q], studio: true })
  engine.setSize(width, height, 1)
  const { scene, camera, sunLight: sun } = engine
  scene.background = new Color(0, 0, 0)
  for (const light of [engine.earthLight, engine.ambient]) {
    light.intensity = 0
    light.visible = false
  }
  const exposure = exposureFromEv100(EV100)
  setMaterialExposure(exposure)

  const edge = new Vector3(EDGE_X, 0, CARD_Z)
  camera.position.set(3, 0, 0)
  camera.fov = 1.5
  camera.updateProjectionMatrix()
  camera.lookAt(edge)
  camera.updateMatrixWorld()

  // Солнце и карта теней — с охватом как в приложении (радиус engine.shadowRadius).
  sun.visible = true
  sun.intensity = SUN_ILLUMINANCE * exposure
  sun.position.copy(edge).add(new Vector3(0, 0, 16))
  sun.target.position.copy(edge)
  sun.castShadow = true
  const r = engine.shadowRadius
  const sc = sun.shadow.camera
  sc.left = -r
  sc.right = r
  sc.top = r
  sc.bottom = -r
  sc.near = 1
  sc.far = 40
  sc.updateProjectionMatrix()

  const grey = new MeshLambertNodeMaterial({ color: new Color(ALBEDO, ALBEDO, ALBEDO) })
  const card = new Mesh(new PlaneGeometry(3, 3), grey)
  card.position.copy(edge)
  card.receiveShadow = true
  card.castShadow = false
  const occluder = new Mesh(new BoxGeometry(1, 1, 0.02), grey)
  occluder.position.set(EDGE_X - 0.5, 0, CARD_Z + OCCLUDER_DISTANCE)
  occluder.castShadow = true
  occluder.receiveShadow = false
  scene.add(card, occluder)

  for (let i = 0; i < 3; i++) engine.render()
  await engine.finish()

  const size = engine.sceneBufferSize
  const toPixel = (p: Vector3): [number, number] => {
    const ndc = p.clone().project(camera)
    return [Math.floor(((ndc.x + 1) / 2) * size.width), Math.floor(((1 - ndc.y) / 2) * size.height)]
  }
  const luma = (d: Float32Array, i: number): number => 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0)
  const block = async (p: Vector3, n: number): Promise<number[]> => {
    const [x, y] = toPixel(p)
    const data = await engine.readSceneLinear(x - n / 2, y - n / 2, n, n)
    const out: number[] = []
    for (let i = 0; i < n * n; i++) out.push(luma(data, i * 4))
    return out
  }

  const lit = (ALBEDO * SUN_ILLUMINANCE * exposure) / Math.PI
  const items: CheckItem[] = []
  const litBlock = await block(new Vector3(EDGE_X + 0.12, 0, CARD_Z), 16)
  const litMean = litBlock.reduce((s, v) => s + v, 0) / litBlock.length
  items.push(compare('shadow.lit', 'освещённая часть карточки в 120 мм от края тени', lit, litMean, 0.03, true))
  const umbraBlock = await block(new Vector3(EDGE_X - 0.12, 0, CARD_Z), 16)
  items.push(compare('shadow.umbra', 'тень в 120 мм от края: свет не просачивается', 0, Math.max(...umbraBlock), 0.002, false))
  const spread = (Math.max(...litBlock) - Math.min(...litBlock)) / Math.max(1e-9, litMean)
  items.push(compare('shadow.acne', 'разброс яркости на освещённой части (рябь от погрешности глубины)', 0, spread, 0.02, false))

  // Профиль поперёк края с шагом 1 мм: где доля света проходит 10 % и 90 %.
  const penumbraWidth = async (): Promise<number> => {
    const profile: { x: number; f: number }[] = []
    for (let i = -60; i <= 60; i++) {
      const x = EDGE_X + i * 0.001
      const [px, py] = toPixel(new Vector3(x, 0, CARD_Z))
      const d = await engine.readSceneLinear(px, py, 1, 1)
      profile.push({ x, f: luma(d, 0) / Math.max(1e-9, litMean) })
    }
    const crossing = (level: number): number => {
      for (let i = 1; i < profile.length; i++) {
        const a = profile[i - 1]!
        const b = profile[i]!
        if (a.f < level && b.f >= level) return a.x + ((level - a.f) / Math.max(1e-9, b.f - a.f)) * (b.x - a.x)
      }
      return Number.NaN
    }
    return crossing(0.9) - crossing(0.1)
  }
  const far = compare(
    'shadow.penumbra',
    'ширина полутени 10–90 % при заслонке в 2 м, м (справочно)',
    penumbraWidth1090(OCCLUDER_DISTANCE, SUN_ANGULAR_RADIUS),
    await penumbraWidth(),
    0.25,
    true,
  )
  far.informational = true
  items.push(far)

  occluder.position.z = CARD_Z + 0.2
  for (let i = 0; i < 2; i++) engine.render()
  await engine.finish()
  const near = compare(
    'shadow.contact',
    'ширина полутени 10–90 % при заслонке в 0,2 м, м (справочно)',
    penumbraWidth1090(0.2, SUN_ANGULAR_RADIUS),
    await penumbraWidth(),
    0.25,
    true,
  )
  near.informational = true
  items.push(near)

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
