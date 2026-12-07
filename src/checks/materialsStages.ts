/**
 * Стенд материалов, числовые пункты: образцы для измерений, кадры при каждом свете, чтение буфера.
 *
 * Все образцы лежат в одной плоскости лицом к +Z и снимаются одним кадром на свет. Камера стоит
 * не на нормали, а под 50° к ней: Солнце светит вдоль нормали (нормальное падение, E·cos = E), а
 * зеркальный блик Френеля у шероховатого диэлектрика при взгляде вдоль нормали был бы в разы сильнее
 * рассеянной части. Четыре кадра: темнота; Солнце (альбедо); Земля (металлы, цвет света); салон
 * (лампа); отдельный кадр издали (8 м) для батарей. Серая карточка в каждом кадре проверяет сам стенд.
 */

import { BufferGeometry, Color, Group, type Material, Mesh, MeshPhysicalNodeMaterial, type PerspectiveCamera, Vector3 } from 'three/webgpu'
import { DEG } from '../core/constants'
import { type MaterialId, materialSpec } from '../materials/ids'
import { getMaterial } from '../materials/library'
import { EARTHSHINE_RGB } from '../render/earthCap'
import type { Engine } from '../render/engine'
import { SUN_ILLUMINANCE, exposureFromEv100 } from '../render/exposure'
import { type CheckItem, atLeast, compare } from './index'
import type { LightRig } from './materialsLight'
import {
  ALBEDO_TOLERANCE,
  BASELINE_TOLERANCE,
  BENCH_EV,
  INTERIOR_LUX,
  INTERIOR_RGB,
  LAMP_HEIGHT,
  NUMERIC_CAMERA_DEG,
  NUMERIC_EARTH_DEG,
  type Vec3,
  albedoExpectation,
  cardLumaEarth,
  cardLumaLamp,
  cardLumaSun,
  EARTH_METAL_FRACTION,
  earthMetalMinimum,
  earthRadiance,
  emissiveLuma,
  hexLinear,
  isMetallic,
  lampIntensity,
  luma709,
  oklab,
  solarFarField,
  specularF0Luma,
} from './materialsPhotometry'
import { PLATE_THICKNESS } from './materialsSamples'

/** Альбедо серой карточки стенда. */
export const CARD_RHO = 0.18
/** Шаг образцов в числовой плоскости, м; измеряется середина образца, половина стороны по 0,075 м. */
const PITCH = 0.38
const HALF_REGION = 0.075
/** Расстояние до батарей в кадре «издали», м. */
const FAR_DIST = 8
/** Угол Солнца к нормали в кадре «издали»: подальше от зеркального блика стекла при взгляде вдоль нормали. */
const FAR_SUN_DEG = 45

function fmt(x: number, digits = 3): string {
  return x.toFixed(digits).replace('.', ',')
}

/** Серая карточка: чистый Ламберт в любом свете (шероховатость 1, зеркальной части нет), как в проверке света от Земли. */
export function cardMaterial(): MeshPhysicalNodeMaterial {
  const material = new MeshPhysicalNodeMaterial({ color: new Color(CARD_RHO, CARD_RHO, CARD_RHO), roughness: 1, metalness: 0 })
  material.specularIntensity = 0
  return material
}

/** Простой материал по числам паспорта, без рецепта: что даёт сама лампа с этой шероховатостью. */
function baselineMaterial(id: MaterialId): MeshPhysicalNodeMaterial {
  const spec = materialSpec(id)
  return new MeshPhysicalNodeMaterial({ color: spec.color, roughness: spec.roughness, metalness: spec.metalness })
}

export interface NumericSet {
  group: Group
  /** Образцы по ключам: `ref.card`, `sw.<id>` (материал библиотеки), `bl.<id>` (простой материал). */
  entries: Map<string, Mesh>
  /** Углы описывающего параллелепипеда для подбора расстояния. */
  corners: Vector3[]
}

/** Ключи, которые надо измерять поближе к центру плоскости (к лампе салона и к оси камеры издали). */
const CENTRAL = ['ref.card', 'sw.solar.cells', 'sw.solar.cells.gaas', 'sw.paint.white']

/**
 * Образцы для измерений: серая карточка, материал библиотеки каждого `ids` и простой материал для тех,
 * у кого альбедо сверяется с формулой. Раскладка — сетка, подогнанная под форму кадра (с учётом сжатия
 * сбоку), важные образцы в середине.
 */
export function buildNumericSet(ids: readonly MaterialId[], swatch: BufferGeometry, aspect: number): NumericSet {
  const list: { key: string; material: Material }[] = [{ key: 'ref.card', material: cardMaterial() }]
  for (const id of ids) {
    list.push({ key: `sw.${id}`, material: getMaterial(id) })
    if (albedoExpectation(materialSpec(id)).mode === 'exact') list.push({ key: `bl.${id}`, material: baselineMaterial(id) })
  }
  const rows = Math.max(1, Math.round(Math.sqrt((list.length * Math.cos(NUMERIC_CAMERA_DEG * DEG)) / aspect)))
  const cols = Math.ceil(list.length / rows)
  const slots: { c: number; r: number; d: number }[] = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) slots.push({ c, r, d: Math.hypot(c - (cols - 1) / 2, r - (rows - 1) / 2) })
  const central = [...slots].sort((a, b) => a.d - b.d)
  const priority = list.filter((e) => CENTRAL.includes(e.key))
  const taken = new Set<(typeof slots)[number]>()
  const place = new Map<string, (typeof slots)[number]>()
  for (const e of priority) {
    const slot = central.find((s) => !taken.has(s))!
    taken.add(slot)
    place.set(e.key, slot)
  }
  const free = slots.filter((s) => !taken.has(s))
  for (const e of list) if (!place.has(e.key)) place.set(e.key, free.shift()!)

  const group = new Group()
  const entries = new Map<string, Mesh>()
  for (const { key, material } of list) {
    const slot = place.get(key)!
    const mesh = new Mesh(swatch, material)
    mesh.name = key
    mesh.castShadow = false
    mesh.receiveShadow = false
    mesh.position.set((slot.c - (cols - 1) / 2) * PITCH, ((rows - 1) / 2 - slot.r) * PITCH, 0)
    group.add(mesh)
    entries.set(key, mesh)
  }
  group.updateMatrixWorld(true)
  const w = (cols * PITCH) / 2
  const h = (rows * PITCH) / 2
  const corners = [-w, w].flatMap((x) => [-h, h].map((y) => new Vector3(x, y, 0)))
  return { group, entries, corners }
}

// --- Камера и кадры ---------------------------------------------------------------------------

/** Камера на расстоянии `dist` от центра плоскости, повёрнута вокруг вертикали на `azimuthDeg` от нормали. */
export function aimCamera(camera: PerspectiveCamera, azimuthDeg: number, dist: number): void {
  const a = azimuthDeg * DEG
  camera.position.set(dist * Math.sin(a), 0, dist * Math.cos(a))
  camera.up.set(0, 1, 0)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld(true)
}

/** Расстояние, на котором описывающий параллелепипед занимает ≈ 90 % кадра при повороте камеры `azimuthDeg`. */
export function fitDistance(camera: PerspectiveCamera, azimuthDeg: number, corners: readonly Vector3[]): number {
  let dist = 4
  for (let i = 0; i < 24; i++) {
    aimCamera(camera, azimuthDeg, dist)
    let m = 0
    for (const corner of corners) {
      const p = corner.clone().project(camera)
      m = Math.max(m, Math.abs(p.x), Math.abs(p.y))
    }
    if (Math.abs(m - 0.9) < 0.003) break
    dist *= Math.max(0.3, m) / 0.9
  }
  return dist
}

/** Кадр анимации, отрисовка и ожидание видеокарты: один проход сцены за кадр анимации. */
export async function step(engine: Engine): Promise<void> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  engine.render()
  await engine.finish()
}

export interface Shot {
  frame: Float32Array
  width: number
  height: number
}

/** Два кадра и чтение всего буфера сцены (линейные значения до ореола и тональной кривой). */
export async function capture(engine: Engine): Promise<Shot> {
  await step(engine)
  await step(engine)
  const { width, height } = engine.sceneBufferSize
  return { frame: await engine.readSceneLinear(0, 0, width, height), width, height }
}

function nonFinite(shot: Shot): number {
  let n = 0
  for (const v of shot.frame) if (!Number.isFinite(v)) n++
  return n
}

interface Rgb {
  r: number
  g: number
  b: number
  luma: number
}

/** Средний цвет середины образца (половина стороны 0,15 м вокруг центра) по пикселям, которые она занимает в кадре. */
function regionMean(shot: Shot, camera: PerspectiveCamera, mesh: Mesh): Rgb {
  const xs: number[] = []
  const ys: number[] = []
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    const p = mesh.localToWorld(new Vector3(sx * HALF_REGION, sy * HALF_REGION, PLATE_THICKNESS)).project(camera)
    xs.push(((p.x + 1) / 2) * shot.width)
    ys.push(((1 - p.y) / 2) * shot.height)
  }
  const x0 = Math.max(0, Math.floor(Math.min(...xs)))
  const x1 = Math.min(shot.width, Math.ceil(Math.max(...xs)))
  const y0 = Math.max(0, Math.floor(Math.min(...ys)))
  const y1 = Math.min(shot.height, Math.ceil(Math.max(...ys)))
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * shot.width + x) * 4
      r += shot.frame[i] ?? Number.NaN
      g += shot.frame[i + 1] ?? Number.NaN
      b += shot.frame[i + 2] ?? Number.NaN
      n++
    }
  }
  if (n === 0) return { r: Number.NaN, g: Number.NaN, b: Number.NaN, luma: Number.NaN }
  return { r: r / n, g: g / n, b: b / n, luma: luma709(r / n, g / n, b / n) }
}

// --- Пункты -----------------------------------------------------------------------------------

interface Context {
  engine: Engine
  rig: LightRig
  set: NumericSet
  ids: readonly MaterialId[]
  items: CheckItem[]
  /** Расстояние камеры в числовых кадрах, м. */
  distance: number
  /** Среднее по образцу ключа в кадре. */
  mean: (shot: Shot, key: string) => Rgb
}

const Z: Vec3 = [0, 0, 1]
const LAMP: Vec3 = [0, 0, LAMP_HEIGHT]

function finiteItem(ctx: Context, stage: string, shot: Shot): void {
  ctx.items.push(compare(`finite.${stage}`, `кадр «${stage}»: нет NaN и бесконечностей (штук)`, 0, nonFinite(shot), 0, false))
}

/** Без света: все материалы чёрные, светящиеся дают паспортную яркость. */
async function darkStage(ctx: Context): Promise<void> {
  const k = exposureFromEv100(BENCH_EV.sun)
  ctx.rig.dark(k)
  aimCamera(ctx.engine.camera, NUMERIC_CAMERA_DEG, ctx.distance)
  const shot = await capture(ctx.engine)
  finiteItem(ctx, 'dark', shot)
  let worst = 0
  for (const id of ctx.ids) {
    const spec = materialSpec(id)
    const m = ctx.mean(shot, `sw.${id}`)
    if (spec.kind === 'light') {
      ctx.items.push(compare(`light.${id}`, `светящийся материал без света: цвет × ${spec.luminance} кд/м² × k`, emissiveLuma(spec, k), m.luma, 0.03, true))
    } else worst = Math.max(worst, Math.abs(m.luma))
  }
  ctx.items.push(compare('dark.all', 'без света все несветящиеся образцы чёрные (наибольшая яркость)', 0, worst, 1e-4, false))
}

/** Солнце вдоль нормали: серая карточка и альбедо материалов. */
async function sunStage(ctx: Context): Promise<void> {
  const k = exposureFromEv100(BENCH_EV.sun)
  ctx.rig.light('sun', k, { sun: Z, earth: Z, lamp: LAMP })
  aimCamera(ctx.engine.camera, NUMERIC_CAMERA_DEG, ctx.distance)
  const shot = await capture(ctx.engine)
  finiteItem(ctx, 'sun', shot)
  const card = ctx.mean(shot, 'ref.card')
  ctx.items.push(compare('rig.sun', `серая карточка ${CARD_RHO} при нормальном падении: ρ·E/π·k, E = ${SUN_ILLUMINANCE} лк`, cardLumaSun(CARD_RHO, k), card.luma, 0.03, true))
  const c = (SUN_ILLUMINANCE * k) / Math.PI
  for (const id of ctx.ids) {
    const spec = materialSpec(id)
    const expectation = albedoExpectation(spec)
    if (expectation.mode === 'none') continue
    const m = ctx.mean(shot, `sw.${id}`)
    const { lo, hi } = expectation.albedo
    if (expectation.mode === 'range') {
      const mid = ((lo + hi) / 2) * c
      const half = ((hi - lo) / 2 + ALBEDO_TOLERANCE * hi) * c
      ctx.items.push(compare(`albedo.${id}`, `яркость отражения в пределах паспорта ${fmt(lo)}…${fmt(hi)} (пятна, разнотон), ±5 %: ρ·E/π·k`, mid, m.luma, half, false))
      continue
    }
    const formula = lo * c
    const base = ctx.mean(shot, `bl.${id}`)
    const specular = Math.abs(base.luma / formula - 1)
    if (specular <= BASELINE_TOLERANCE) {
      const channels = hexLinear(spec.color).map((rho, i) => Math.abs([m.r, m.g, m.b][i]! / (rho * c) - 1))
      ctx.items.push(compare(`albedo.${id}`, `альбедо ${fmt(lo, 4)} (паспорт ${spec.color.toString(16)}): ρ·E/π·k; по каналам до ${fmt(Math.max(...channels) * 100, 1)} %`, formula, m.luma, ALBEDO_TOLERANCE, true))
    } else {
      // Простой материал с теми же числами отличается от формулы больше допуска: зеркальная часть при шероховатости
      // 0,35–0,6 даёт добавку, сравнивать с формулой нечестно; рецепт сверяется с простым материалом.
      ctx.items.push(
        compare(`albedo.${id}`, `альбедо ${fmt(lo, 4)}: простой материал по паспорту сам на ${fmt(specular * 100, 1)} % от формулы (блик), сверка с ним`, base.luma, m.luma, ALBEDO_TOLERANCE, true),
      )
    }
  }
}

/** Диск Земли: серая карточка, цвет света, металлы не чёрные. */
async function earthStage(ctx: Context): Promise<void> {
  const k = exposureFromEv100(BENCH_EV.earth)
  const beta = NUMERIC_EARTH_DEG * DEG
  ctx.rig.light('earth', k, { sun: Z, earth: [-Math.sin(beta), 0, Math.cos(beta)], lamp: LAMP })
  aimCamera(ctx.engine.camera, NUMERIC_CAMERA_DEG, ctx.distance)
  const shot = await capture(ctx.engine)
  finiteItem(ctx, 'earth', shot)
  const card = ctx.mean(shot, 'ref.card')
  ctx.items.push(compare('rig.earth', `серая карточка под диском Земли, β = ${NUMERIC_EARTH_DEG}°: ρ·L·FF(β)·k`, cardLumaEarth(CARD_RHO, k, beta), card.luma, 0.02, true))
  ctx.items.push(compare('rig.earth.tint', 'цвет света от Земли: синий/красный у карточки (EARTHSHINE_RGB)', EARTHSHINE_RGB[2] / EARTHSHINE_RGB[0], card.b / card.r, 0.03, true))
  const lk = earthRadiance() * k
  for (const id of ctx.ids) {
    const spec = materialSpec(id)
    if (!isMetallic(spec)) continue
    const m = ctx.mean(shot, `sw.${id}`)
    ctx.items.push(
      atLeast(`earth.metal.${id}`, `металл под одним диском Земли не чёрный: не меньше ${fmt(EARTH_METAL_FRACTION, 1)} · F0 (${fmt(specularF0Luma(spec), 3)}) · L·k (${fmt(lk, 3)})`, specularF0Luma(spec) * lk, m.luma, earthMetalMinimum(spec, lk)),
    )
  }
}

/** Лампа салона над серединой плоскости: карточка по закону обратных квадратов и цвет. */
async function interiorStage(ctx: Context): Promise<void> {
  const k = exposureFromEv100(BENCH_EV.interior)
  ctx.rig.light('interior', k, { sun: Z, earth: Z, lamp: LAMP })
  aimCamera(ctx.engine.camera, NUMERIC_CAMERA_DEG, ctx.distance)
  const shot = await capture(ctx.engine)
  finiteItem(ctx, 'interior', shot)
  const intensity = lampIntensity(INTERIOR_LUX, LAMP_HEIGHT)
  const at = (key: string): Vec3 => {
    const p = ctx.set.entries.get(key)!.position
    return [p.x, p.y, PLATE_THICKNESS]
  }
  const card = ctx.mean(shot, 'ref.card')
  ctx.items.push(compare('rig.interior', `серая карточка под лампой ${INTERIOR_LUX} лк на высоте ${LAMP_HEIGHT} м: ρ·I·cosθ/d²/π·k`, cardLumaLamp(CARD_RHO, k, LAMP, intensity, at('ref.card'), Z), card.luma, 0.03, true))
  ctx.items.push(compare('rig.interior.tint', 'цвет света салона (D50): красный/синий у карточки', INTERIOR_RGB[0] / INTERIOR_RGB[2], card.r / card.b, 0.03, true))
  if (ctx.set.entries.has('sw.paint.white')) {
    const spec = materialSpec('paint.white')
    const m = ctx.mean(shot, 'sw.paint.white')
    const rho = albedoExpectation(spec).albedo.hi
    const expected = cardLumaLamp(rho, k, LAMP, intensity, at('sw.paint.white'), Z)
    const item = compare('interior.white', 'белая эмаль под лампой салона: ρ·E/π·k (с пятнами старения — не больше), справочно', expected, m.luma, 0.12, true)
    ctx.items.push({ ...item, informational: true })
  }
}

/** Батареи издали (8 м) при Солнце под 45° к нормали: средний цвет — тёмно-синий, а не серо-лавандовый. */
async function solarStage(ctx: Context): Promise<void> {
  const solar = ctx.ids.filter((id) => materialSpec(id).kind === 'solar')
  if (solar.length === 0) return
  const k = exposureFromEv100(BENCH_EV.sun)
  const a = FAR_SUN_DEG * DEG
  ctx.rig.light('sun', k, { sun: [Math.sin(a), 0, Math.cos(a)], earth: Z, lamp: LAMP })
  aimCamera(ctx.engine.camera, 0, FAR_DIST)
  const shot = await capture(ctx.engine)
  finiteItem(ctx, 'far', shot)
  const card = ctx.mean(shot, 'ref.card')
  for (const id of solar) {
    const spec = materialSpec(id)
    const m = ctx.mean(shot, `sw.${id}`)
    // Отражательная способность: цвет образца, поделённый на то, что даёт освещённость на карточке с известным альбедо.
    const rho: [number, number, number] = [(m.r / card.r) * CARD_RHO, (m.g / card.g) * CARD_RHO, (m.b / card.b) * CARD_RHO]
    const color = oklab(...rho)
    const range = solarFarField(spec)
    const mid = (r: { lo: number; hi: number }): [number, number] => [(r.lo + r.hi) / 2, (r.hi - r.lo) / 2]
    const [lm, lh] = mid(range.luma)
    ctx.items.push(compare(`solar.far.${id}.luma`, `издали ${FAR_DIST} м: яркость отражения ${fmt(luma709(...rho), 4)} в пределах ${fmt(range.luma.lo, 4)}…${fmt(range.luma.hi, 4)} (паспорт)`, lm, luma709(...rho), lh, false))
    if (range.hue && range.chroma) {
      const [hm, hh] = mid(range.hue)
      const [cm, ch] = mid(range.chroma)
      ctx.items.push(compare(`solar.far.${id}.hue`, `издали: тон Oklab ${fmt(color.h, 1)}° в пределах ${fmt(range.hue.lo, 1)}…${fmt(range.hue.hi, 1)}° (синий, не лавандовый)`, hm, color.h, hh, false))
      ctx.items.push(compare(`solar.far.${id}.chroma`, `издали: цветность Oklab ${fmt(color.C, 4)} в пределах ${fmt(range.chroma.lo, 4)}…${fmt(range.chroma.hi, 4)} (не серый)`, cm, color.C, ch, false))
    }
  }
}

/** Все числовые кадры: темнота, Солнце, Земля, салон, батареи издали. */
export async function runNumeric(engine: Engine, rig: LightRig, set: NumericSet, ids: readonly MaterialId[]): Promise<CheckItem[]> {
  const distance = fitDistance(engine.camera, NUMERIC_CAMERA_DEG, set.corners)
  const ctx = {
    engine,
    rig,
    set,
    ids,
    items: [] as CheckItem[],
    distance,
    mean: (shot: Shot, key: string): Rgb => regionMean(shot, engine.camera, set.entries.get(key)!),
  }
  for (const stage of [darkStage, sunStage, earthStage, interiorStage, solarStage]) await stage(ctx)
  return ctx.items
}
