/**
 * Идентификаторы материалов.
 *
 * Деталь ссылается на материал только по идентификатору; сам материал (цвет, шероховатость,
 * процедурные карты) описан в библиотеке `src/materials/library.ts`. Так генераторы геометрии
 * остаются чистыми функциями без зависимости от рендерера и работают в Node и в фоновых потоках.
 *
 * Новый материал — это строка здесь и запись в библиотеке. Полный список по каталогу досье 08
 * появляется на этапе M1; пока здесь только то, что нужно каркасу.
 */

export const MATERIAL_IDS = [
  /** Временные материалы габаритных макетов. */
  'mock.hull',
  'mock.solar',
  'mock.metal',
  'mock.dark',
] as const

export type MaterialId = (typeof MATERIAL_IDS)[number]

export function isMaterialId(value: string): value is MaterialId {
  return (MATERIAL_IDS as readonly string[]).includes(value)
}
