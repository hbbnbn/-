/**
 * Проверка света от Земли: окружение «шапка Земли» (src/render/earthCap.ts) на обоих бэкендах.
 *
 * Сцена: камера в начале координат смотрит вдоль −Z; в 6 м перед ней две площадки 1,3 × 1,3 м,
 * обращённые к камере (+Z), зеркальный шар и лесенка шаров по шероховатости. Источников света нет,
 * только окружение; фон — тот же диск отдельным узлом. Высота 350 км (α = 71,43°), яркость диска
 * L = 0,3·128 000/π ≈ 12 223 кд/м² (альбедо 0,3, Солнце в зените, равномерная шапка), в буфере
 * L·k при EV100 15. Направление на Землю d меняется от пункта к пункту; β — угол между нормалью
 * площадки и d. Матовая площадка: ρ = 0,5, Physical с шероховатостью 1 без зеркальной части,
 * то есть чистый Ламберт: в буфере ρ·L·k·FF(β), FF — замкнутая формула (`capFormFactor`).
 *
 *   cap.facing      β = 0: ρ·L·sin²α (sin²α = 0,8986).
 *   cap.metal       белый металл с шероховатостью 1 там же: L·sin²α (вся энергия отражается).
 *   cap.live.dim    только яркость диска уменьшена вчетверо — один кадр — значение вчетверо меньше.
 *   cap.live.night  яркость 0 (ночная сторона) — один кадр — ноль.
 *   cap.live.day    яркость снова L — один кадр — прежнее значение.
 *   cap.altitude    только угловой радиус: 1000 км (α = 59,81°), β = 0: ρ·L·sin²α = ρ·L·0,7471.
 *   cap.tilt30 … cap.away  только направление, по кадру на пункт: β = 30°, 60°, 90° (cap.side,
 *                   FF = 0,3007 — треть от «лицом», и cap.metal.side), 120°, 150°, 161,5°
 *                   (cap.horizon: диск целиком под горизонтом площадки с 90° + α = 161,43°)
 *                   и 180° (cap.away): ноль.
 *   cap.mirror.in   зеркальный шар (белый металл, шероховатость 0), d = −Y: пиксели, отражение
 *                   которых внутри диска не ближе 8° к краю, видят L.
 *   cap.mirror.out  то же снаружи диска: ноль.
 *   cap.mirror.edge угол между отражённым лучом и d, на котором яркость падает вдвое, — край диска
 *                   на угле α. Луч каждого пикселя пересекается с шаром точно, отражённое направление
 *                   считается по нормали шара; берутся пиксели с нормалью не дальше 60° от взгляда.
 *   cap.sky.earth   фон без предметов, d на 76,43° ниже оси взгляда (край диска на 5° ниже середины
 *                   кадра): средний столбец кадра ниже края — L.
 *   cap.sky.space   там же выше края — ноль (чёрный космос, а не диск во всё небо).
 *   cap.sky.limb    угол луча, на котором яркость фона падает вдвое, от d — α.
 *
 * Каждый пункт после первого снят через один кадр после смены одной-двух униформ при неподвижных
 * предметах с материалами без узлов — ровно там, где обычная униформа окружения замерзает
 * (досье 07, раздел 5.3). Замёрзшее окружение провалило бы все пункты после первого.
 *
 * Последний кадр — для глаза: тот же фон, справа лесенка шаров по шероховатости 0,05 / 0,2 / 0,35 /
 * 0,5 / 0,75 / 1 (металл и белый диэлектрик). Значения читаются из буфера сцены до ореола
 * и тональной кривой.
 */

import { Color, Group, type Light, Mesh, MeshPhysicalNodeMaterial, type Object3D, PlaneGeometry, SphereGeometry, Vector3 } from 'three/webgpu'
import type { UrlState } from '../app/urlState'
import { DEG, R_EARTH_MEAN } from '../core/constants'
import { EarthCapEnvironment, capEnvironmentFactor, capFormFactor, earthAngularRadius } from '../render/earthCap'
import { Engine } from '../render/engine'
import { SUN_ILLUMINANCE, exposureFromEv100 } from '../render/exposure'
import { QUALITY } from '../render/quality'
import { type CheckItem, type CheckReport, compare } from './index'

const EV100 = 15
/** Альбедо матовой площадки (линейное). */
const RHO = 0.5
/** Альбедо Земли на верхней границе атмосферы (среднее, досье 05, раздел 6.4). */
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
/** Отступ от края фона для «внутри/снаружи», градусы. */
const SKY_MARGIN = 1
/** Угол между осью взгляда и направлением на Землю в последнем кадре: край на 5° ниже середины. */
const VIEW_TO_EARTH = 76.43
const LADDER = [0.05, 0.2, 0.35, 0.5, 0.75, 1]
/** Наклоны площадки к направлению на Землю, градусы. */
const TILTS: readonly (readonly [string, number])[] = [
  ['cap.tilt30', 30],
  ['cap.tilt60', 60],
  ['cap.side', 90],
  ['cap.tilt120', 120],
  ['cap.tilt150', 150],
  ['cap.horizon', 161.5],
  ['cap.away', 180],
]

/** Яркость по Rec. 709 из линейных RGB. */
function luma(d: Float32Array, i: number): number {
  return 0.2126 * (d[i] ?? Number.NaN) + 0.7152 * (d[i + 1] ?? Number.NaN) + 0.0722 * (d[i + 2] ?? Number.NaN)
}

function physical(color: number, roughness: number, metalness: number, specularIntensity = 1): MeshPhysicalNodeMaterial {
  const material = new MeshPhysicalNodeMaterial({ color: new Color(color, color, color), roughness, metalness })
  material.specularIntensity = specularIntensity
  return material
}

function fmt(x: number, digits = 4): string {
  return x.toFixed(digits).replace('.', ',')
}

/** Первый спад средней по полоскам яркости через 0,5 при росте угла: угол половинного уровня. */
function halfLevel(bins: { beta: number; v: number }[]): number {
  for (let i = 1; i < bins.length; i++) {
    const a = bins[i - 1]!
    const b = bins[i]!
    if (a.v >= 0.5 && b.v < 0.5) return a.beta + ((a.v - 0.5) / (a.v - b.v)) * (b.beta - a.beta)
  }
  return Number.NaN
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

  const stand = new Group()
  scene.add(stand)
  const place = (mesh: Mesh, x: number, y: number): Mesh => {
    mesh.position.set(x, y, -DISTANCE)
    mesh.castShadow = false
    mesh.receiveShadow = false
    stand.add(mesh)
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
  stand.updateMatrixWorld(true)

  /**
   * Кадр в своём кадре анимации: проход сцены three.js перерисовывается раз за кадр анимации,
   * и несколько отрисовок подряд без ожидания дали бы одну и ту же картинку.
   */
  const frame = async (): Promise<void> => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    engine.render()
  }
  /** Ровно один кадр после смены униформ: значение обязано уже следовать за ними. */
  const step = async (): Promise<void> => {
    await frame()
    await engine.finish()
  }

  const luminance = (EARTH_ALBEDO * SUN_ILLUMINANCE) / Math.PI
  const lk = luminance * exposure
  const alpha = earthAngularRadius(R_EARTH_MEAN + ALTITUDE)
  const alphaHigh = earthAngularRadius(R_EARTH_MEAN + HIGH_ALTITUDE)
  const alphaDeg = alpha / DEG
  const ff = (beta: number, a = alpha): number => capFormFactor(Math.cos(beta * DEG), a)
  /** Направление на Землю под углом `beta` (градусы) к нормали площадок +Z. */
  const aim = (beta: number): void => {
    cap.direction.set(Math.sin(beta * DEG), 0, Math.cos(beta * DEG))
  }

  // Первые два кадра собирают материалы и цели; размер буфера сцены известен после первого.
  aim(0)
  cap.angularRadius = alpha
  cap.setLuminance(luminance, exposure)
  await frame()
  await step()
  const size = engine.sceneBufferSize
  const toPixel = (p: Vector3): [number, number] => {
    const ndc = p.clone().project(camera)
    return [Math.floor(((ndc.x + 1) / 2) * size.width), Math.floor(((1 - ndc.y) / 2) * size.height)]
  }
  /** Средняя яркость квадрата n × n пикселей вокруг середины предмета. */
  const block = async (mesh: Mesh, n = 11): Promise<number> => {
    const [x, y] = toPixel(new Vector3().setFromMatrixPosition(mesh.matrixWorld))
    const data = await engine.readSceneLinear(x - (n >> 1), y - (n >> 1), n, n)
    let sum = 0
    for (let i = 0; i < n * n; i++) sum += luma(data, i * 4)
    return sum / (n * n)
  }
  /** Направление луча через середину пикселя в осях сцены. */
  const rayAt = (px: number, py: number, out: Vector3): Vector3 =>
    out.set(((px + 0.5) / size.width) * 2 - 1, 1 - ((py + 0.5) / size.height) * 2, 0.5).unproject(camera).normalize()

  const items: CheckItem[] = []
  const facing = RHO * lk * ff(0)

  items.push(compare('cap.facing', `матовая площадка ρ = 0,5 лицом к Земле: ρ·L·sin²α, sin²α = ${fmt(ff(0))}`, facing, await block(matte), 0.005, true))
  items.push(compare('cap.metal', 'белый металл, шероховатость 1, лицом к Земле: L·sin²α', lk * ff(0), await block(roughMetal), 0.005, true))

  cap.setLuminance(luminance / 4, exposure)
  await step()
  items.push(compare('cap.live.dim', 'яркость диска вчетверо меньше, один кадр: значение вчетверо меньше', facing / 4, await block(matte), 0.005, true))
  cap.setLuminance(0, exposure)
  await step()
  items.push(compare('cap.live.night', 'яркость диска 0 (ночь), один кадр: ноль', 0, await block(matte), 1e-6, false))
  cap.setLuminance(luminance, exposure)
  await step()
  items.push(compare('cap.live.day', 'яркость снова L, один кадр: как лицом к Земле', facing, await block(matte), 0.005, true))

  cap.angularRadius = alphaHigh
  await step()
  items.push(
    compare(
      'cap.altitude',
      `только угловой радиус: с высоты 1000 км (α = ${fmt(alphaHigh / DEG, 2)}°) ρ·L·sin²α, sin²α = ${fmt(ff(0, alphaHigh))}`,
      RHO * lk * ff(0, alphaHigh),
      await block(matte),
      0.005,
      true,
    ),
  )
  cap.angularRadius = alpha

  for (const [name, beta] of TILTS) {
    aim(beta)
    await step()
    const expected = RHO * lk * ff(beta)
    const measured = await block(matte)
    if (expected === 0) {
      const about = beta < 180 ? `площадка под β = ${fmt(beta, 1)}°: диск за горизонтом с 90° + α = ${fmt(90 + alphaDeg, 2)}°` : 'площадка спиной к Земле (β = 180°)'
      items.push(compare(name, about, 0, measured, 1e-6, false))
    } else {
      const share = beta === 90 ? `, ${fmt(ff(90) / ff(0), 3)} от «лицом»` : ''
      const tolerance = beta >= 150 ? 0.01 : 0.005
      items.push(compare(name, `площадка под β = ${beta}°: ρ·L·FF, FF = ${fmt(ff(beta))}${share}`, expected, measured, tolerance, true))
    }
    if (beta === 90) {
      items.push(compare('cap.metal.side', 'белый металл, шероховатость 1, β = 90°: L·FF(90°)', lk * ff(90), await block(roughMetal), 0.005, true))
    }
  }

  // Зеркальный шар: d = −Y, край диска в отражении проходит ниже середины шара.
  const down = new Vector3(0, -1, 0)
  cap.direction.copy(down)
  await step()
  const centre = new Vector3().setFromMatrixPosition(mirror.matrixWorld)
  const [cx, cy] = toPixel(centre)
  const top = toPixel(centre.clone().add(new Vector3(0, MIRROR_RADIUS, 0)))
  const span = Math.ceil(Math.abs(cy - top[1]) * 1.1)
  const x0 = Math.max(0, cx - span)
  const y0 = Math.max(0, cy - span)
  const w = Math.min(size.width, cx + span) - x0
  const h = Math.min(size.height, cy + span) - y0
  const data = await engine.readSceneLinear(x0, y0, w, h)
  const binCount = Math.round((2 * EDGE_BAND) / EDGE_BIN)
  const binSum = new Float64Array(binCount)
  const binHits = new Float64Array(binCount)
  let inSum = 0
  let inCount = 0
  let outSum = 0
  let outCount = 0
  const ray = new Vector3()
  const oc = new Vector3().copy(centre).negate()
  const normal = new Vector3()
  const reflected = new Vector3()
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      rayAt(x0 + col, y0 + row, ray)
      // Пересечение луча из начала координат с шаром: |t·ray − c|² = r².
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
        const bin = Math.min(binCount - 1, Math.floor((beta - (alphaDeg - EDGE_BAND)) / EDGE_BIN))
        binSum[bin] = (binSum[bin] ?? 0) + v
        binHits[bin] = (binHits[bin] ?? 0) + 1
      }
    }
  }
  const mirrorBins: { beta: number; v: number }[] = []
  for (let i = 0; i < binCount; i++) {
    const hits = binHits[i] ?? 0
    if (hits >= 4) mirrorBins.push({ beta: alphaDeg - EDGE_BAND + (i + 0.5) * EDGE_BIN, v: (binSum[i] ?? 0) / hits })
  }
  items.push(compare('cap.mirror.in', `зеркальный шар, отражение внутри диска (${inCount} пикс.): L, в долях L`, 1, inSum / inCount, 0.01, true))
  items.push(compare('cap.mirror.out', `зеркальный шар, отражение вне диска (${outCount} пикс.): ноль, в долях L`, 0, outSum / outCount, 0.01, false))
  items.push(compare('cap.mirror.edge', 'угол края диска в зеркальном шаре по половинному уровню, градусы (α)', alphaDeg, halfLevel(mirrorBins), 0.25, false))

  // Фон без предметов: средний столбец кадра, край диска на 5° ниже середины.
  const toEarth = new Vector3(0, -Math.sin(VIEW_TO_EARTH * DEG), -Math.cos(VIEW_TO_EARTH * DEG))
  cap.direction.copy(toEarth)
  stand.visible = false
  await step()
  const column = Math.floor(size.width / 2)
  const sky = await engine.readSceneLinear(column, 0, 1, size.height)
  const skyBins: { beta: number; v: number }[] = []
  let earthSum = 0
  let earthCount = 0
  let spaceMax = 0
  let spaceCount = 0
  let profileError = 0
  for (let row = 0; row < size.height; row++) {
    const cosBeta = rayAt(column, row, ray).dot(toEarth)
    const beta = Math.acos(Math.min(1, Math.max(-1, cosBeta))) / DEG
    const v = luma(sky, row * 4)
    // Фон — материал без шероховатости: расчёт узла при r = 0 (край размыт на ±0,23°).
    profileError = Math.max(profileError, Math.abs(v / lk - capEnvironmentFactor(cosBeta, alpha, 0)))
    if (beta < alphaDeg - SKY_MARGIN) {
      earthSum += v
      earthCount++
    } else if (beta > alphaDeg + SKY_MARGIN) {
      spaceMax = Math.max(spaceMax, Math.abs(v))
      spaceCount++
    }
    skyBins.push({ beta, v: v / lk })
  }
  // Строки сверху вниз идут к Земле, то есть с убыванием угла: для поиска спада нужен обратный порядок.
  skyBins.reverse()
  items.push(compare('cap.sky.earth', `фон ниже края (${earthCount} пикс.): L`, lk, earthSum / earthCount, 0.005, true))
  items.push(compare('cap.sky.space', `фон выше края (${spaceCount} пикс.): ноль, а не диск во всё небо`, 0, spaceMax, 1e-6, false))
  items.push(
    compare(
      'cap.sky.limb',
      `угол края фона от направления на Землю по половинному уровню, градусы (α); наибольшее отличие столбца от расчёта ${fmt(profileError * 100, 3)} % L`,
      alphaDeg,
      halfLevel(skyBins),
      0.1,
      false,
    ),
  )

  // Кадр для глаза: тот же фон, предметы на месте.
  stand.visible = true
  await step()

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
