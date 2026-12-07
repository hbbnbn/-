/**
 * Цвет: перевод между sRGB (8 бит) и линейным светом.
 *
 * Усреднять цвет при уменьшении картинки нужно в линейном свете, а хранить в 8 битах — в sRGB:
 * иначе тёмные детали рядом со светлыми темнеют. Здесь таблицы для обоих направлений. Кодирование
 * в sRGB идёт по таблице порогов (255 значений) с двоичным поиском: ответ точный и не зависит от
 * точности pow() на разных машинах.
 */

/** Линейное значение для кода sRGB 0…255. */
export const SRGB_TO_LINEAR = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const x = i / 255
  SRGB_TO_LINEAR[i] = x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
}

/** Линейный свет → код sRGB (не округлённый), 0…1 → 0…1. */
export function linearToSrgbUnit(x) {
  if (x <= 0) return 0
  if (x >= 1) return 1
  return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
}

/** sRGB (0…1) → линейный (0…1). */
export function srgbUnitToLinear(x) {
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
}

// THRESHOLDS[k] — линейное значение посередине между кодами k и k+1: выше него код не меньше k+1.
const THRESHOLDS = new Float64Array(255)
for (let k = 0; k < 255; k++) {
  const mid = (k + 0.5) / 255
  THRESHOLDS[k] = mid <= 0.04045 ? mid / 12.92 : ((mid + 0.055) / 1.055) ** 2.4
}

/** Линейный свет (0…1, вне диапазона обрезается) → целый код sRGB 0…255 с округлением к ближайшему. */
export function linearToSrgb8(x) {
  if (!(x >= THRESHOLDS[0])) return 0 // в том числе NaN
  if (x >= THRESHOLDS[254]) return 255
  let lo = 0
  let hi = 254
  // Наименьшее k, для которого x < THRESHOLDS[k]; код равен k.
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (x < THRESHOLDS[mid]) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** Линейный свет (0…1) → код 0…255 без передаточной функции (для данных: маска, облака, нормали). */
export function unitToByte(x) {
  if (!(x > 0)) return 0
  if (x >= 1) return 255
  return Math.round(x * 255)
}

/** Яркость по основным цветам sRGB (Rec. 709) из линейных компонентов. */
export function luminance709(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
