/**
 * Чистая геометрия теней от Солнца: ширина полутени от солнечного диска, пределы ядра фильтра,
 * охват и вес каскадов, ширина измеренного профиля края. Без three.js, чтобы считаться в тестах
 * (tests/shadow.test.ts); шейдер и расстановка карт в src/render/sunShadow.ts повторяют эти
 * формулы, проверка src/checks/shadows.ts меряет ими же.
 */

import type { SunShadowPreset } from './quality'

/** Средний угловой радиус солнечного диска, рад (0,2666°). */
export const SUN_ANGULAR_RADIUS = ((0.5332 / 2) * Math.PI) / 180

/** Ядро фильтра не уже одного текселя: уже края карта не различает. */
export const MIN_KERNEL_TEXELS = 1

/** Наибольшее среднее расстояние между выборками ядра, текселей. */
export const SAMPLE_SPACING_TEXELS = 5

/** Доля каскада у его дальней границы, в которой вес плавно переходит к следующему уровню. */
export const CASCADE_BLEND = 0.1

/**
 * Доля предела ядра каскада, с которой каскад начинает отдавать фрагмент карте комплекса
 * (sunShadow.ts, п. 3), если её тексель мельче этой доли: от неё до самого предела вес переходит
 * плавно.
 */
export const HANDOFF_START = 0.8

/**
 * Каскад рисуется, только если его тексель не крупнее этой доли текселя карты комплекса: проход
 * ради выигрыша в несколько процентов разрешения не окупается (sunShadow.ts, начало файла).
 */
export const CASCADE_GAIN = 0.8

/** Доля площади единичного круга по одну сторону от прямой x = u (u — в радиусах круга). */
export function diskFraction(u: number): number {
  const c = Math.max(-1, Math.min(1, u))
  return 0.5 + (c * Math.sqrt(1 - c * c) + Math.asin(c)) / Math.PI
}

/** Корень возрастающей функции f на [lo; hi] делением пополам. */
function bisect(f: (x: number) => number, target: number, lo: number, hi: number): number {
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (f(mid) < target) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/**
 * Ширина полутени по уровням 10–90 % у прямого края, освещённого диском углового радиуса α,
 * при заслонке на высоте d над приёмником (лучи перпендикулярны приёмнику), м.
 * Доля открытого диска поперёк края — `diskFraction`, ширина — 2·u₉₀·d·tg α, u₉₀ ≈ 0,687.
 */
export function penumbraWidth1090(distance: number, angularRadius = SUN_ANGULAR_RADIUS): number {
  return 2 * bisect(diskFraction, 0.9, 0, 1) * distance * Math.tan(angularRadius)
}

/**
 * Ширина 10–90 % профиля прямого края, который даёт диск Фогеля из n выборок единичного радиуса
 * при случайном повороте (как в шейдере), в радиусах ядра. У сплошного диска — 1,374.
 */
export function vogelEdgeWidth1090(samples: number): number {
  // Выборка i лежит на окружности радиуса √((i + 0,5)/n); при случайном повороте она левее
  // прямой x = u с вероятностью 1 − arccos(u/r)/π.
  const fraction = (u: number): number => {
    let sum = 0
    for (let i = 0; i < samples; i++) {
      const r = Math.sqrt((i + 0.5) / samples)
      sum += u >= r ? 1 : u <= -r ? 0 : 1 - Math.acos(u / r) / Math.PI
    }
    return sum / samples
  }
  return bisect(fraction, 0.9, -1, 1) - bisect(fraction, 0.1, -1, 1)
}

/**
 * Ширина перехода профиля края от 10 до 90 %: `xs` по возрастанию (от тени к свету), `fs` — доля
 * света. Уровень 10 % — первое пересечение со стороны тени, 90 % — первое со стороны света: если
 * шум внутри полутени пересекает уровень несколько раз, берётся самая широкая оценка, а не
 * случайная из них. NaN, если профиль не доходит до одного из уровней.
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

/**
 * Середина края по профилю (как `edgeWidth1090`): положение уровня 50 % — среднее первого
 * пересечения со стороны тени и первого со стороны света. NaN, если профиль не пересекает 50 %.
 */
export function edgeMiddle(xs: readonly number[], fs: readonly number[]): number {
  const n = Math.min(xs.length, fs.length)
  const at = (i: number): number => {
    const a = fs[i - 1]!
    const b = fs[i]!
    return xs[i - 1]! + ((0.5 - a) / Math.max(1e-12, b - a)) * (xs[i]! - xs[i - 1]!)
  }
  let first = Number.NaN
  for (let i = 1; i < n; i++) {
    if (fs[i - 1]! < 0.5 && fs[i]! >= 0.5) {
      first = at(i)
      break
    }
  }
  let last = Number.NaN
  for (let i = n - 1; i > 0; i--) {
    if (fs[i - 1]! < 0.5 && fs[i]! >= 0.5) {
      last = at(i)
      break
    }
  }
  return (first + last) / 2
}

/** Наибольший радиус ядра, текселей, который выдерживают n выборок (среднее расстояние между ними — SAMPLE_SPACING_TEXELS). */
export function maxKernelTexels(samples: number): number {
  return SAMPLE_SPACING_TEXELS * Math.sqrt(samples / Math.PI)
}

/**
 * Радиус ядра фильтра, м: полутень от заслонки на высоте `blockerDistance` над приёмником,
 * ограниченная снизу текселем, сверху — числом выборок.
 */
export function kernelRadius(blockerDistance: number, texel: number, samples: number, angularRadius = SUN_ANGULAR_RADIUS): number {
  const physical = blockerDistance * Math.tan(angularRadius)
  return Math.min(maxKernelTexels(samples) * texel, Math.max(MIN_KERNEL_TEXELS * texel, physical))
}

/**
 * Доля веса каскада, которую он отдаёт карте комплекса (как фильтр в sunShadow.ts): ядро
 * физического радиуса `physical`, м, в каскаде с текселем `texel` при `samples` выборках фильтра,
 * тексель карты комплекса `complexTexel`, м. Ядро каскада прижато сверху его пределом L, ядро карты
 * комплекса — снизу её текселем C; доля растёт линейно там, где физическое ядро уже выходит за
 * одно и ещё не дошло до другого, так что среднее двух ядер остаётся физическим:
 *   - C не крупнее HANDOFF_START·L: от HANDOFF_START·L до L (оба ядра физические, плавная смена);
 *   - C между ними: от C до L;
 *   - C крупнее L: от L до C, где (1 − доля)·L + доля·C — ровно физический радиус.
 */
export function handoffShare(physical: number, texel: number, samples: number, complexTexel: number): number {
  const limit = maxKernelTexels(samples) * texel
  const start = Math.min(Math.max(HANDOFF_START * limit, complexTexel), limit)
  const end = Math.max(limit, complexTexel)
  return Math.max(0, Math.min(1, (physical - start) / Math.max(end - start, 1e-3 * texel)))
}

/** Каскад с текселем `texel` стоит своего прохода рядом с картой комплекса с текселем `complexTexel` (оба в м). */
export function cascadeUseful(texel: number, complexTexel: number): boolean {
  return texel <= CASCADE_GAIN * complexTexel
}

/**
 * Тангенсы половин углов поля зрения камеры: по горизонтали и по вертикали. Пишет в `out`,
 * если он дан: обновление теней зовёт это каждый кадр и не выделяет память.
 */
export function frustumTangents(fovDeg: number, aspect: number, zoom = 1, out: [number, number] = [0, 0]): [number, number] {
  const ty = Math.tan((fovDeg * Math.PI) / 360) / zoom
  out[0] = ty * aspect
  out[1] = ty
  return out
}

/**
 * Наибольшее расстояние между вершинами среза пирамиды вида между глубинами a и b, м:
 * диагональ дальнего прямоугольника либо диагональ через весь срез. Квадрат с такой стороной
 * накрывает проекцию среза при любом направлении света.
 */
export function sliceDiameter(a: number, b: number, tanX: number, tanY: number): number {
  const far = 2 * b * Math.hypot(tanX, tanY)
  const through = Math.hypot((a + b) * tanX, (a + b) * tanY, b - a)
  return Math.max(far, through)
}

/** Поле вокруг накрываемой области, текселей: ядро фильтра у края области не должно выходить за карту. */
export function marginTexels(filterSamples: number): number {
  return Math.ceil(maxKernelTexels(filterSamples)) + 1
}

/** Сторона карты, м, накрывающей область шириной `span` с полем в `margin` текселей с каждой стороны. */
export function mapWidth(span: number, mapSize: number, margin: number): number {
  return (span * mapSize) / (mapSize - 2 * margin)
}

/**
 * Пределы каскадов по глубине вида с учётом полос перехода: каскад k нужен от начала полосы
 * перехода в него (последние CASCADE_BLEND предыдущего каскада) до своей дальней границы.
 */
export function cascadeRanges(splits: readonly number[], near: number): [number, number][] {
  return splits.map((far, k) => [k === 0 ? near : splits[k - 1]! * (1 - CASCADE_BLEND), far])
}

/**
 * Вес уровня k на глубине вида z: уровни 0…K−1 — каскады, уровень K — карта комплекса.
 * На последней доле CASCADE_BLEND каскада вес линейно переходит к следующему уровню; сумма весов — 1.
 */
export function levelWeight(z: number, k: number, splits: readonly number[]): number {
  const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
  const before = k > 0 ? splits[k - 1]! : 0
  const end = k < splits.length ? splits[k]! : Infinity
  const up = k > 0 ? clamp01((z - before * (1 - CASCADE_BLEND)) / (before * CASCADE_BLEND)) : 1
  const down = Number.isFinite(end) ? clamp01((end - z) / (end * CASCADE_BLEND)) : 1
  return up * down
}

/** Уровень с наибольшим весом на глубине вида z. */
export function levelAt(z: number, splits: readonly number[]): number {
  let best = 0
  for (let k = 1; k <= splits.length; k++) if (levelWeight(z, k, splits) > levelWeight(z, best, splits)) best = k
  return best
}

/** Ближайшее к `value` кратное `step`. */
export function snap(value: number, step: number): number {
  return Math.round(value / step) * step
}

/** Тексель каскада k, м, при камере с полем зрения `fovDeg` (по вертикали) и пропорциями `aspect` — как в `SunShadowNode`. */
export function cascadeTexel(preset: SunShadowPreset, k: number, fovDeg: number, aspect: number, near: number): number {
  const [tanX, tanY] = frustumTangents(fovDeg, aspect)
  const [from, to] = cascadeRanges(preset.splits, near)[k]!
  const span = sliceDiameter(Math.max(near, from), to, tanX, tanY)
  return mapWidth(span, preset.cascadeSize, marginTexels(preset.filterSamples)) / preset.cascadeSize
}

/** Тексель карты всего комплекса радиуса `radius`, м. */
export function stationTexel(preset: SunShadowPreset, radius: number): number {
  return mapWidth(2 * radius, preset.stationSize, marginTexels(preset.filterSamples)) / preset.stationSize
}
