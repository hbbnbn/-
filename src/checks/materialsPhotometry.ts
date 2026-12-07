/**
 * Стенд материалов, расчёт ожидаемых значений: свет, экспозиция, цвет, допуски по паспорту материала.
 *
 * Чистые функции без рендерера (проверяются tests/bench-photometry.test.ts). Все яркости — в единицах
 * буфера сцены, то есть кд/м² × k, где k — множитель экспозиции (`exposureFromEv100`).
 */

import { R_EARTH_MEAN } from '../core/constants'
import type { MaterialSpec } from '../materials/ids'
import { capFormFactor, earthAngularRadius } from '../render/earthCap'
import { SUN_ILLUMINANCE } from '../render/exposure'
import type { BenchLight } from './materialsLayout'

export type Vec3 = readonly [number, number, number]

// --- Свет стенда ---------------------------------------------------------------------------

/**
 * Экспозиция EV100 по умолчанию для каждого света: так белый образец читается около 0,6–0,8 в буфере.
 * Солнце — как в проверке фотометрии; Земля слабее (E ≈ 34 клк), салон слабее ещё на три ступени (200 лк).
 */
export const BENCH_EV: Record<BenchLight, number> = { sun: 15, earth: 13, interior: 6 }

/** Высота орбиты стенда, м (досье 05: 340 км). */
export const EARTH_ALTITUDE = 340e3
/** Среднее альбедо Земли под станцией (досье 05, раздел 6.4). */
export const EARTH_ALBEDO = 0.3
/** g(0) таблицы досье 05, раздел 6.4: нормированная освещённость площадки лицом к Земле при Солнце в зените, 340 км. */
export const EARTH_G0 = 0.8984

/** Угловой радиус диска Земли с высоты стенда, рад. */
export function earthAlpha(): number {
  return earthAngularRadius(R_EARTH_MEAN + EARTH_ALTITUDE)
}

/**
 * Яркость диска Земли, кд/м²: L = ρ·E_sun·(g/F)/π, F = (R/(R+h))² = sin²α (досье 05, раздел 6.4).
 * Площадка лицом к Земле получает E = π·L·F·(g/F)… то есть ρ·E_sun·g — то, что даёт полная модель.
 */
export function earthRadiance(): number {
  const f = Math.sin(earthAlpha()) ** 2
  return (EARTH_ALBEDO * SUN_ILLUMINANCE * (EARTH_G0 / f)) / Math.PI
}

/** Освещённость салона на панелях, лк (досье 04: 200 лк у пультов). */
export const INTERIOR_LUX = 200
/** Высота лампы над образцами, м. */
export const LAMP_HEIGHT = 1
/** Точка белого дневных люминесцентных ламп: D50, около 5000 К (досье 04). */
const INTERIOR_XY: readonly [number, number] = [0.3457, 0.3585]

/** Линейные RGB (sRGB) цвета с координатами x, y и единичной яркостью по Rec. 709. */
export function xyToLinearRgb(x: number, y: number): [number, number, number] {
  const X = x / y
  const Z = (1 - x - y) / y
  return [3.2406 * X - 1.5372 - 0.4986 * Z, -0.9689 * X + 1.8758 + 0.0415 * Z, 0.0557 * X - 0.204 + 1.057 * Z]
}

/** Цвет света салона: линейные RGB единичной яркости. */
export const INTERIOR_RGB: Vec3 = xyToLinearRgb(...INTERIOR_XY)

/** Сила света лампы, кд, дающая `lux` лк под ней на расстоянии `height`. */
export function lampIntensity(lux: number, height: number): number {
  return lux * height * height
}

/** Освещённость от лампы силой `intensity` кд в точке `p` на площадке с нормалью `n`: I·cosθ/d². */
export function lampIlluminance(lamp: Vec3, intensity: number, p: Vec3, n: Vec3): number {
  const dx = lamp[0] - p[0]
  const dy = lamp[1] - p[1]
  const dz = lamp[2] - p[2]
  const d2 = dx * dx + dy * dy + dz * dz
  if (!(d2 > 0)) return 0
  const cos = (dx * n[0] + dy * n[1] + dz * n[2]) / Math.sqrt(d2)
  return cos > 0 ? (intensity * cos) / d2 : 0
}

/** Высота лампы над кадром шириной `width` м: не ниже метра и не больше 0,4 ширины, иначе края чернеют. */
export function lampHeightFor(width: number): number {
  return Math.max(LAMP_HEIGHT, 0.4 * width)
}

// --- Ожидаемая яркость серой карточки (ламбертовской, альбедо rho) ------------------------------

/** Под Солнцем, косинус угла падения `cos`. */
export function cardLumaSun(rho: number, k: number, cos = 1): number {
  return (rho * SUN_ILLUMINANCE * cos * k) / Math.PI
}

/** Под диском Земли, угол между нормалью и направлением на центр Земли `beta`, рад. */
export function cardLumaEarth(rho: number, k: number, beta: number): number {
  return rho * earthRadiance() * k * capFormFactor(Math.cos(beta), earthAlpha())
}

/** Под лампой салона. */
export function cardLumaLamp(rho: number, k: number, lamp: Vec3, intensity: number, p: Vec3, n: Vec3): number {
  return (rho * lampIlluminance(lamp, intensity, p, n) * k) / Math.PI
}

// --- Цвет ----------------------------------------------------------------------------------

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** Цвет `0xRRGGBB` (sRGB) → линейные RGB. */
export function hexLinear(hex: number): [number, number, number] {
  return [srgbToLinear(((hex >> 16) & 255) / 255), srgbToLinear(((hex >> 8) & 255) / 255), srgbToLinear((hex & 255) / 255)]
}

/** Яркость по Rec. 709 из линейных RGB. */
export function luma709(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Цвет в Oklab: светлота L, цветность C и тон h (градусы, 0–360). */
export function oklab(r: number, g: number, b: number): { L: number; C: number; h: number } {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const h = (Math.atan2(bb, a) * 180) / Math.PI
  return { L, C: Math.hypot(a, bb), h: h < 0 ? h + 360 : h }
}

// --- Что ждать от материала по паспорту ------------------------------------------------------

/** Диапазон ожидаемых значений. */
export interface Range {
  lo: number
  hi: number
}

/**
 * Ожидаемый коэффициент отражения материала, который рецепт обязан сохранить (лента времени, пятна и
 * разнотон допускают диапазон). `none` — для материала проверка по альбедо не имеет смысла: металл, стекло,
 * элементы батарей, светящиеся и налёт.
 */
export interface AlbedoExpectation {
  mode: 'exact' | 'range' | 'none'
  /** Яркость отражения (линейная, по Rec. 709), диапазон. */
  albedo: Range
}

const NO_ALBEDO: AlbedoExpectation = { mode: 'none', albedo: { lo: 0, hi: 0 } }

export function albedoExpectation(spec: MaterialSpec): AlbedoExpectation {
  if (spec.kind === 'light' || spec.kind === 'decal' || spec.kind === 'glass' || spec.kind === 'solar') return NO_ALBEDO
  if (spec.metalness > 0.05) return NO_ALBEDO
  const [r, g, b] = hexLinear(spec.color)
  const base = luma709(r, g, b)
  const ends: number[] = []
  if (spec.tint) ends.push(...spec.tint.map((c) => luma709(...hexLinear(c))))
  if (spec.color2 !== undefined) ends.push(base, luma709(...hexLinear(spec.color2)))
  if (ends.length > 0) return { mode: 'range', albedo: { lo: Math.min(...ends), hi: Math.max(...ends) } }
  // Пятна старения: в пятне остаётся доля tone чистого тона, всё полотно — между пятном и чистым.
  if (spec.stain) return { mode: 'range', albedo: { lo: base * Math.min(...spec.stain.tone), hi: base } }
  return { mode: 'exact', albedo: { lo: base, hi: base } }
}

/** Допуск проверки альбедо: доля ожидаемого. */
export const ALBEDO_TOLERANCE = 0.05
/** Если у простого материала с теми же числами паспорта яркость расходится с формулой больше этого, блик не даёт сравнивать с формулой. */
export const BASELINE_TOLERANCE = 0.04

/** Металл и металлизированная плёнка: отражают окружение, а не рассеивают. */
export function isMetallic(spec: MaterialSpec): boolean {
  return spec.metalness >= 0.4 && spec.kind !== 'light' && spec.kind !== 'decal'
}

/** Яркость цвета зеркального отражения при нормальном падении (F0): смесь 4 % диэлектрика и цвета металла. */
export function specularF0Luma(spec: MaterialSpec): number {
  const [r, g, b] = hexLinear(spec.color)
  return (1 - spec.metalness) * 0.04 + spec.metalness * luma709(r, g, b)
}

/**
 * Доля яркости диска Земли, которую металл обязан вернуть в камеру: стенд ставит диск так, что отражённый
 * луч идёт в 25° от его центра (радиус 71°), и размытие даже шероховатого металла остаётся внутри диска.
 * Чёрный металл — это, как у фольги без окружения Земли, сломанный рецепт; половина — запас на Френеля и складки.
 */
export const EARTH_METAL_FRACTION = 0.5

/** Нижняя граница яркости металла под Землёй: доля × F0 × L·k (`lk` — яркость диска в единицах буфера). */
export function earthMetalMinimum(spec: MaterialSpec, lk: number): number {
  return EARTH_METAL_FRACTION * specularF0Luma(spec) * lk
}

/** Ожидаемый облик батареи издали, на отражательной способности (отношение к освещённой серой карточке). */
export interface SolarFarField {
  luma: Range
  /** Тон Oklab, градусы; null — паспортный цвет почти серый, тон ничего не говорит. */
  hue: Range | null
  /** Цветность Oklab. */
  chroma: Range | null
}

/** Пределы, в которых от паспорта батареи издали может отличаться усреднённый цвет: «тёмно-синий», а не серо-лавандовый. */
export function solarFarField(spec: MaterialSpec): SolarFarField {
  const colors = [spec.color, ...(spec.tint ?? [])].map((c) => hexLinear(c))
  const lumas = colors.map((c) => luma709(...c))
  const ok = colors.map((c) => oklab(...c))
  const lo = Math.min(...lumas)
  const hi = Math.max(...lumas)
  const chromaLo = Math.min(...ok.map((c) => c.C))
  const chromaHi = Math.max(...ok.map((c) => c.C))
  const colored = chromaLo >= 0.03
  const hues = ok.map((c) => c.h)
  return {
    luma: { lo: 0.35 * lo, hi: 2.5 * hi },
    hue: colored ? { lo: Math.min(...hues) - 15, hi: Math.max(...hues) + 15 } : null,
    chroma: colored ? { lo: 0.5 * chromaLo, hi: 2 * chromaHi } : null,
  }
}

/** Яркость светящегося материала в единицах буфера: цвет (линейный) × кд/м² из паспорта × k. */
export function emissiveLuma(spec: MaterialSpec, k: number): number {
  return luma709(...hexLinear(spec.color)) * (spec.luminance ?? 0) * k
}

// --- Направления света на странице стенда --------------------------------------------------------

function unit(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z)
  return [x / l, y / l, z / l]
}

/** Солнце и Земля в кадре «для глаза»: сбоку и сверху, чтобы были видны тени шара, складки и блики. */
export const SHEET_SUN: Vec3 = unit(0.5, 0.55, 0.67)
export const SHEET_EARTH: Vec3 = unit(-0.45, 0.35, 0.82)

/** Угол камеры от нормали образцов в числовых кадрах, градусы: подальше от зеркального блика Солнца вдоль нормали. */
export const NUMERIC_CAMERA_DEG = 50
/** Угол от нормали образцов до направления на Землю в числовом кадре, градусы (отражение камеры идёт в 25° от центра диска). */
export const NUMERIC_EARTH_DEG = 25
