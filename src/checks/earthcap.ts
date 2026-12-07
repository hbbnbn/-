/**
 * Проверка света от Земли: окружение «шапка Земли» (src/render/earthCap.ts) на обоих бэкендах.
 *
 * Сцена: камера в начале координат смотрит вдоль −Z, в 6 м перед ней — две площадки, обращённые
 * к камере (+Z), зеркальный шар и лесенка шаров по шероховатости. Источников света нет, только
 * окружение; фон — тот же диск отдельным узлом. Высота 350 км (α = 71,43°), Солнце в зените
 * подспутниковой точки, альбедо Земли 0,3: яркость диска L = 0,3·128 000·(0,8984/0,9012)/π
 * ≈ 12 186 кд/м², в буфере L·k при EV100 15. Направление на Землю d меняется от пункта к пункту;
 * β — угол между нормалью площадки и d.
 *
 *   cap.facing    матовая площадка ρ = 0,5 (Physical, шероховатость 1, без зеркальной части),
 *                 β = 0: ρ·L·sin²α (sin²α = 0,8986). Допуск 2 %.
 *   cap.metal     белый металл с шероховатостью 1 там же: L·sin²α (вся энергия отражается). 2 %.
 *   cap.side      β = 90°: ρ·L·FF(0) = ρ·L·0,3007, треть от «лицом». Пункт идёт после cap.facing:
 *                 замёрзшая униформа направления дала бы прежнее значение. 2 %.
 *   cap.oblique   β = 120°: ρ·L·FF(−0,5) = ρ·L·0,1018. 3 %.
 *   cap.away      β = 162° (диск целиком под горизонтом площадки с 161,43°): ноль, ±10⁻⁵.
 *   cap.back      β = 180°: ноль, ±10⁻⁵.
 *   cap.altitude  β = 0 с высоты 1000 км (α = 59,8°): ρ·L·sin²α — униформа углового радиуса живая. 2 %.
 *   cap.sun60     β = 0, Солнце под 60° к зениту: L по g(60°) = 0,4492 — униформа яркости живая. 2 %.
 *   cap.mirror.in   зеркальный шар (белый металл, шероховатость 0), d = −Y: пиксели, отражение
 *                   которых внутри диска не ближе 8° к краю, видят L. 3 %.
 *   cap.mirror.out  то же снаружи диска: почти ноль (остаётся многократное рассеяние, около 1 %
 *                   от L·FF по нормали). ±0,03·L.
 *   cap.mirror.edge угол между отражённым лучом и d, на котором яркость падает вдвое, — край диска
 *                   на угле α. Луч каждого пикселя пересекается с шаром точно, отражённое направление
 *                   считается по нормали шара; берутся пиксели с нормалью не дальше 60° от взгляда.
 *                   Допуск 0,5°.
 *   cap.background  фон внизу последнего кадра (внутри диска): L. 1 %.
 *
 * Последний кадр — для глаза: Земля внизу (край диска на 5° ниже середины кадра), справа лесенка
 * шаров по шероховатости 0,05 / 0,2 / 0,35 / 0,5 / 0,75 / 1: металл и белый диэлектрик.
 *
 * Значения читаются из буфера сцены до ореола и тональной кривой.
 */

import { Color, type Light, Mesh, MeshPhysicalNodeMaterial, type Object3D, PlaneGeometry, SphereGeometry, Vector3 } from 'three/webgpu'
import type { UrlState } from '../app/urlState'
import { DEG, R_EARTH_MEAN } from '../core/constants'
import { EarthCapEnvironment, capFormFactor, earthAngularRadius, earthCapLuminance } from '../render/earthCap'
import { Engine } from '../render/engine'
import { exposureFromEv100 } from '../render/exposure'
import { QUALITY } from '../render/quality'
import { type CheckItem, type CheckReport, compare } from './index'

const EV100 = 15
/** Альбедо матовой площадки (линейное). */
const RHO = 0.5
/** Альбедо Земли на верхней границе атмосферы. */
const EARTH_ALBEDO = 0.3
const ALTITUDE = 350e3
const HIGH_ALTITUDE = 1000e3
const DISTANCE = 6
const PLATE = 1.3
const MIRROR_RADIUS = 1.45
/** Предельный угол нормали к взгляду для пикселей зеркального шара. */
const MIRROR_MAX_TILT = 60 * DEG
/** Полоса вокруг края для поиска половинного уровня и отступ для «внутри/снаружи», градусы. */
const EDGE_BAND = 8
const EDGE_BIN = 0.25
const LADDER = [0.05, 0.2, 0.35, 0.5, 0.75, 1]

/** Яркость по Rec. 709 из линейных RGB. */
function luma(d: Float32Array, i: number): number {
  return 0.2126 * (d[i] ?? Number.NaN) + 0.7152 * (d[i + 1] ?? Number.NaN) + 0.0722 * (d[i + 2] ?? Number.NaN)
}

function physical(color: number, roughness: number, metalness: number, specularIntensity = 1): MeshPhysicalNodeMaterial {
  const material = new MeshPhysicalNodeMaterial({ color: new Color(color, color, color), roughness, metalness })
  material.specularIntensity = specularIntensity
  return material
}

export async function runEarthcap(canvas: HTMLCanvasElement, state: UrlState): Promise<CheckReport> {
  const t0 = performance.now()
  const width = state.w ?? 480
  const height = state.h ?? 270
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  const engine = await Engine.create({ canvas, backend: state.backend, depth: state.depth, quality: QUALITY[state.q], studio: true })
  engine.setSize(width, height, 1)
  const { scene, camera } = engine
  // Источники движка гасятся и прячутся до первого кадра (материалы ещё не собраны): свет только от диска.
  scene.traverse((object: Object3D) => {
    const light = object as Light
    if (light.isLight) {
      light.intensity = 0
      light.visible = false
    }
  })
  const exposure = exposureFromEv100(EV100)
  const cap = new EarthCapEnvironment()
  scene.background = null
  scene.backgroundNode = cap.backgroundNode()
  scene.environmentNode = cap.node

  camera.position.set(0, 0, 0)
  camera.quaternion.identity()
  camera.fov = 40
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()

  const place = (mesh: Mesh, x: number, y: number): Mesh => {
    mesh.position.set(x, y, -DISTANCE)
    mesh.castShadow = false
    mesh.receiveShadow = false
    mesh.updateMatrixWorld()
    scene.add(mesh)
    return mesh
  }
  const plane = new PlaneGeometry(PLATE, PLATE)
  const matte = place(new Mesh(plane, physical(RHO, 1, 0, 0)), -2.9, 0.85)
  const roughMetal = place(new Mesh(plane, physical(1, 1, 1)), -2.9, -0.85)
  const mirror = place(new Mesh(new SphereGeometry(MIRROR_RADIUS, 192, 96), physical(1, 0, 1)), -0.3, 0)
  const ball = new SphereGeometry(0.3, 64, 32)
  LADDER.forEach((roughness, i) => {
    const y = 1.75 - i * 0.7
    place(new Mesh(ball, physical(1, roughness, 1)), 2.25, y)
    place(new Mesh(ball, physical(0.8, roughness, 0)), 3.15, y)
  })

  /**
   * Кадр в своём кадре анимации: проход сцены three.js перерисовывается раз за кадр анимации,
   * и несколько отрисовок подряд без ожидания дали бы одну и ту же картинку.
   */
  const frame = async (): Promise<void> => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    engine.render()
  }
  /**
   * Направление на Землю, высота, зенитный угол Солнца — и два кадра. Возвращает яркость диска
   * в буфере L·k: цвет света от Земли единичной яркости, так что яркость по Rec. 709 равна ей.
   */
  const setup = async (direction: Vector3, altitude: number, sunZenith: number): Promise<number> => {
    const luminance = earthCapLuminance(sunZenith, EARTH_ALBEDO)
    cap.direction.copy(direction).normalize()
    cap.angularRadius = earthAngularRadius(R_EARTH_MEAN + altitude)
    cap.setLuminance(luminance, exposure)
    for (let i = 0; i < 2; i++) await frame()
    await engine.finish()
    return luminance * exposure
  }
  // Размер буфера сцены известен после первого кадра.
  await frame()
  const size = engine.sceneBufferSize
  const toPixel = (p: Vector3): [number, number] => {
    const ndc = p.clone().project(camera)
    return [Math.floor(((ndc.x + 1) / 2) * size.width), Math.floor(((1 - ndc.y) / 2) * size.height)]
  }
  /** Средняя яркость квадрата n × n пикселей вокруг точки. */
  const block = async (p: Vector3, n = 11): Promise<number> => {
    const [x, y] = toPixel(p)
    const data = await engine.readSceneLinear(x - (n >> 1), y - (n >> 1), n, n)
    let sum = 0
    for (let i = 0; i < n * n; i++) sum += luma(data, i * 4)
    return sum / (n * n)
  }
  const at = (mesh: Mesh): Vector3 => new Vector3().setFromMatrixPosition(mesh.matrixWorld)
  const tilt = (beta: number): Vector3 => new Vector3(Math.sin(beta * DEG), 0, Math.cos(beta * DEG))

  const items: CheckItem[] = []
  const alpha = earthAngularRadius(R_EARTH_MEAN + ALTITUDE)
  const ff = (beta: number, a = alpha): number => capFormFactor(Math.cos(beta * DEG), a)

  let lk = await setup(tilt(0), ALTITUDE, 0)
  items.push(compare('cap.facing', 'матовая площадка ρ = 0,5 лицом к Земле: ρ·L·sin²α', RHO * lk * ff(0), await block(at(matte)), 0.02, true))
  items.push(compare('cap.metal', 'белый металл, шероховатость 1, лицом к Земле: L·sin²α', lk * ff(0), await block(at(roughMetal)), 0.02, true))

  lk = await setup(tilt(90), ALTITUDE, 0)
  items.push(compare('cap.side', 'та же площадка боком к Земле (β = 90°): ρ·L·FF(0)', RHO * lk * ff(90), await block(at(matte)), 0.02, true))

  lk = await setup(tilt(120), ALTITUDE, 0)
  items.push(compare('cap.oblique', 'площадка под β = 120°: ρ·L·FF(−0,5)', RHO * lk * ff(120), await block(at(matte)), 0.03, true))

  await setup(tilt(162), ALTITUDE, 0)
  items.push(compare('cap.away', 'площадка под β = 162°: диск целиком за горизонтом', 0, await block(at(matte)), 1e-5, false))

  await setup(tilt(180), ALTITUDE, 0)
  items.push(compare('cap.back', 'площадка спиной к Земле (β = 180°)', 0, await block(at(matte)), 1e-5, false))

  lk = await setup(tilt(0), HIGH_ALTITUDE, 0)
  const highAlpha = earthAngularRadius(R_EARTH_MEAN + HIGH_ALTITUDE)
  items.push(
    compare('cap.altitude', 'лицом к Земле с высоты 1000 км: ρ·L·sin²α, α = 59,8°', RHO * lk * ff(0, highAlpha), await block(at(matte)), 0.02, true),
  )

  lk = await setup(tilt(0), ALTITUDE, 60 * DEG)
  items.push(compare('cap.sun60', 'лицом к Земле, Солнце под 60° к зениту: L по g(60°)', RHO * lk * ff(0), await block(at(matte)), 0.02, true))

  // Зеркальный шар: d = −Y, край диска проходит чуть ниже середины шара.
  const down = new Vector3(0, -1, 0)
  lk = await setup(down, ALTITUDE, 0)
  const centre = at(mirror)
  const [cx, cy] = toPixel(centre)
  const top = toPixel(centre.clone().add(new Vector3(0, MIRROR_RADIUS, 0)))
  const span = Math.ceil(Math.abs(cy - top[1]) * 1.1)
  const x0 = Math.max(0, cx - span)
  const y0 = Math.max(0, cy - span)
  const w = Math.min(size.width, cx + span) - x0
  const h = Math.min(size.height, cy + span) - y0
  const data = await engine.readSceneLinear(x0, y0, w, h)
  const alphaDeg = alpha / DEG
  const bins = Math.round((2 * EDGE_BAND) / EDGE_BIN)
  const binSum = new Float64Array(bins)
  const binCount = new Float64Array(bins)
  let inSum = 0
  let inCount = 0
  let outSum = 0
  let outCount = 0
  const ray = new Vector3()
  const oc = new Vector3()
  const normal = new Vector3()
  const reflected = new Vector3()
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const px = x0 + col
      const py = y0 + row
      ray.set(((px + 0.5) / size.width) * 2 - 1, 1 - ((py + 0.5) / size.height) * 2, 0.5).unproject(camera).normalize()
      // Пересечение луча из начала координат с шаром: |t·ray − c|² = r².
      oc.copy(centre).negate()
      const b = oc.dot(ray)
      const disc = b * b - (oc.lengthSq() - MIRROR_RADIUS * MIRROR_RADIUS)
      if (disc <= 0) continue
      const t = -b - Math.sqrt(disc)
      normal.copy(ray).multiplyScalar(t).sub(centre).normalize()
      const cosView = -normal.dot(ray)
      if (cosView < Math.cos(MIRROR_MAX_TILT)) continue
      reflected.copy(ray).addScaledVector(normal, 2 * cosView)
      const beta = Math.acos(Math.min(1, Math.max(-1, reflected.dot(down)))) / DEG
      const v = luma(data, (row * w + col) * 4) / lk
      if (beta < alphaDeg - EDGE_BAND) {
        inSum += v
        inCount++
      } else if (beta > alphaDeg + EDGE_BAND) {
        outSum += v
        outCount++
      } else {
        const bin = Math.min(bins - 1, Math.floor((beta - (alphaDeg - EDGE_BAND)) / EDGE_BIN))
        binSum[bin] = (binSum[bin] ?? 0) + v
        binCount[bin] = (binCount[bin] ?? 0) + 1
      }
    }
  }
  items.push(compare('cap.mirror.in', `зеркальный шар, отражение внутри диска (${inCount} пикс.): L`, 1, inSum / inCount, 0.03, true))
  items.push(compare('cap.mirror.out', `зеркальный шар, отражение вне диска (${outCount} пикс.): ноль`, 0, outSum / outCount, 0.03, false))
  // Половинный уровень: первый переход средней по полоске яркости через 0,5 при росте угла.
  let edge = Number.NaN
  let previous: { beta: number; v: number } | null = null
  for (let i = 0; i < bins; i++) {
    const count = binCount[i] ?? 0
    if (count < 4) continue
    const current = { beta: alphaDeg - EDGE_BAND + (i + 0.5) * EDGE_BIN, v: (binSum[i] ?? 0) / count }
    if (previous && previous.v >= 0.5 && current.v < 0.5) {
      edge = previous.beta + ((previous.v - 0.5) / (previous.v - current.v)) * (current.beta - previous.beta)
      break
    }
    previous = current
  }
  items.push(compare('cap.mirror.edge', 'угол края диска в зеркальном шаре по половинному уровню, градусы (α)', alphaDeg, edge, 0.5, false))

  // Кадр для глаза: край диска на 5° ниже середины кадра.
  const view = 76.43 * DEG
  lk = await setup(new Vector3(0, -Math.sin(view), -Math.cos(view)), ALTITUDE, 0)
  const bottom = await engine.readSceneLinear(Math.floor(size.width / 2) - 4, size.height - 12, 8, 8)
  let bottomSum = 0
  for (let i = 0; i < 64; i++) bottomSum += luma(bottom, i * 4)
  items.push(compare('cap.background', 'фон внизу кадра внутри диска (отдельный узел фона): L', lk, bottomSum / 64, 0.01, true))

  return {
    check: 'earthcap',
    backend: engine.backend,
    depthMode: engine.depthMode,
    width: size.width,
    height: size.height,
    items,
    pass: items.every((i) => i.pass || i.informational === true),
    ms: Math.round(performance.now() - t0),
  }
}
