/**
 * Фотометрическая проверка: сходятся ли значения в буфере кадра с расчётом.
 *
 * Сцена: камера в начале координат смотрит вдоль −Z, перед ней на расстоянии 5 м стоят квадраты
 * 1,6 × 1,6 м; Солнце светит вдоль −Z, фон чёрный, других источников нет. Экспозиция EV100 15.
 *
 *   card.normal   серая карточка, ламбертовская, альбедо 0,18 (линейное), перпендикулярно Солнцу:
 *                 яркость L = ρ·E/π, в буфере L·k, где k = 1/(1,2·2^EV100);
 *                 при E = 128 000 лк это 0,18 · 40 744 · 2,543·10⁻⁵ ≈ 0,1865. Допуск 3 %.
 *   card.oblique  такая же карточка, повёрнутая на 60°: косинус падения 0,5. Допуск 3 %.
 *   dark.card     та же карточка без Солнца: ноль (нет посторонней подсветки). Допуск 10⁻⁴.
 *   light.white   светящийся материал каталога: собственная яркость из паспорта × экспозиция
 *                 (проверка проводки экспозиции в материалы). Допуск 3 %.
 *   clamp         поверхность ярче предела (2,5·10⁵ в единицах буфера, как диск Солнца при
 *                 дневной экспозиции): в буфере ровно предел LUMINANCE_LIMIT, а не бесконечность.
 *
 * Значения читаются из буфера сцены до ореола и тональной кривой, по квадрату 3 × 3 пикселя
 * в центре каждой цели.
 */

import { Color, Mesh, MeshBasicNodeMaterial, MeshLambertNodeMaterial, PlaneGeometry, Vector3 } from 'three/webgpu'
import { vec3 } from 'three/tsl'
import type { UrlState } from '../app/urlState'
import { getMaterial, setMaterialExposure } from '../materials/library'
import { materialSpec } from '../materials/ids'
import { Engine } from '../render/engine'
import { SUN_ILLUMINANCE, exposureFromEv100 } from '../render/exposure'
import { LUMINANCE_LIMIT } from '../render/post'
import { QUALITY } from '../render/quality'
import { type CheckItem, type CheckReport, compare } from './index'

const EV100 = 15
const ALBEDO = 0.18
const DISTANCE = 5
const SIZE = 1.6
const OVER_LIMIT = 2.5e5

/** Яркость по Rec. 709 из линейных RGB. */
function luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export async function runPhotometry(canvas: HTMLCanvasElement, state: UrlState): Promise<CheckReport> {
  const t0 = performance.now()
  const width = state.w ?? 256
  const height = state.h ?? 128
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  const engine = await Engine.create({ canvas, backend: state.backend, depth: state.depth, quality: QUALITY[state.q], studio: true })
  engine.setSize(width, height, 1)
  const { scene, camera, sunLight: sun } = engine
  scene.background = new Color(0, 0, 0)
  for (const light of [engine.earthLight, engine.ambient]) {
    light.intensity = 0
    light.visible = false
  }
  const exposure = exposureFromEv100(EV100)
  setMaterialExposure(exposure)

  camera.position.set(0, 0, 0)
  camera.quaternion.identity()
  camera.fov = 45
  camera.updateProjectionMatrix()

  sun.position.set(0, 0, 10)
  sun.target.position.set(0, 0, 0)
  sun.castShadow = false

  const plane = new PlaneGeometry(SIZE, SIZE)
  const place = (mesh: Mesh, x: number, y: number): Mesh => {
    mesh.position.set(x, y, -DISTANCE)
    mesh.castShadow = false
    mesh.receiveShadow = false
    scene.add(mesh)
    return mesh
  }
  const grey = new MeshLambertNodeMaterial({ color: new Color(ALBEDO, ALBEDO, ALBEDO) })
  const card = place(new Mesh(plane, grey), -2.4, 0.95)
  const oblique = place(new Mesh(plane, grey), -2.4, -0.95)
  oblique.rotation.y = Math.PI / 3
  const lamp = place(new Mesh(plane, getMaterial('light.white')), 0, 0.95)
  const hot = new MeshBasicNodeMaterial()
  hot.colorNode = vec3(OVER_LIMIT)
  const over = place(new Mesh(plane, hot), 2.4, 0.95)

  const render = async (): Promise<void> => {
    // Два кадра: первый может уйти на создание конвейеров и размеров целей.
    for (let i = 0; i < 2; i++) engine.render()
    await engine.finish()
  }
  const sample = async (mesh: Mesh): Promise<[number, number, number]> => {
    mesh.updateMatrixWorld()
    const p = new Vector3().setFromMatrixPosition(mesh.matrixWorld).project(camera)
    const size = engine.sceneBufferSize
    const x = Math.round(((p.x + 1) / 2) * size.width) - 1
    const y = Math.round(((1 - p.y) / 2) * size.height) - 1
    const data = await engine.readSceneLinear(x, y, 3, 3)
    let r = 0
    let g = 0
    let b = 0
    for (let i = 0; i < 9; i++) {
      r += data[i * 4] ?? Number.NaN
      g += data[i * 4 + 1] ?? Number.NaN
      b += data[i * 4 + 2] ?? Number.NaN
    }
    return [r / 9, g / 9, b / 9]
  }

  const items: CheckItem[] = []
  const lit = (ALBEDO * SUN_ILLUMINANCE * exposure) / Math.PI

  sun.visible = true
  sun.intensity = SUN_ILLUMINANCE * exposure
  await render()
  const cardRgb = await sample(card)
  items.push(compare('card.normal', 'серая карточка 0,18 перпендикулярно Солнцу, EV100 15', lit, luma(...cardRgb), 0.03, true))
  items.push(compare('card.oblique', 'та же карточка под углом 60° к лучам', lit * 0.5, luma(...(await sample(oblique))), 0.03, true))

  sun.visible = false
  sun.intensity = 0
  await render()
  items.push(compare('dark.card', 'карточка без Солнца: посторонней подсветки нет', 0, luma(...(await sample(card))), 1e-4, false))
  const spec = materialSpec('light.white')
  const c = new Color(spec.color)
  items.push(compare('light.white', 'светящийся материал: яркость из паспорта × экспозиция', luma(c.r, c.g, c.b) * (spec.luminance ?? 0) * exposure, luma(...(await sample(lamp))), 0.03, true))
  const overRgb = await sample(over)
  items.push(compare('clamp', 'сверхъяркая поверхность обрезается пределом, а не переполняет буфер', LUMINANCE_LIMIT, Math.max(...overRgb), 1, false))

  const size = engine.sceneBufferSize
  return {
    check: 'photometry',
    backend: engine.backend,
    depthMode: engine.depthMode,
    width: size.width,
    height: size.height,
    items,
    pass: items.every((i) => i.pass),
    ms: Math.round(performance.now() - t0),
  }
}
