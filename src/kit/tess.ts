/**
 * Правила разбиения кривых на отрезки.
 *
 * Число сегментов выводится из допустимой стрелки прогиба (расстояния от хорды до дуги),
 * а не задаётся вручную: так болт диаметром 8 мм и обечайка диаметром 4 м получают
 * одинаково гладкий силуэт на своём уровне детализации.
 */

/** Уровень детализации: 0 — крупный план, 3 — дальний. */
export type Lod = 0 | 1 | 2 | 3

/** Допустимая стрелка прогиба по уровням детализации, м. */
export const CHORD_TOLERANCE: readonly [number, number, number, number] = [0.0002, 0.001, 0.005, 0.02]

/** Допустимая стрелка прогиба для уровня lod, м. */
export function chordTolerance(lod: Lod): number {
  return CHORD_TOLERANCE[lod]
}

/** Число отрезков для дуги радиуса radius и углового размера angle (рад). */
export function arcSegments(radius: number, angle: number, lod: Lod, min = 1, max = 512): number {
  const tolerance = CHORD_TOLERANCE[lod]
  const r = Math.abs(radius)
  const a = Math.abs(angle)
  if (a === 0 || r <= tolerance) return min
  const step = 2 * Math.acos(1 - tolerance / r)
  return Math.max(min, Math.min(max, Math.ceil(a / step)))
}

/** Число отрезков для полной окружности. Свыше восьми округляется до кратного четырём, чтобы точки лежали на осях. */
export function circleSegments(radius: number, lod: Lod, min = 6, max = 512): number {
  const n = arcSegments(radius, Math.PI * 2, lod, min, max)
  if (n <= 8) return n
  return Math.min(max, Math.ceil(n / 4) * 4)
}
