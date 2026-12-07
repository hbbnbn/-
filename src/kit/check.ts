/**
 * Проверки входа, общие для модулей набора (внутренний модуль: в index.ts не входит).
 * Сообщения — по-русски, с названием величины и полученным значением.
 */

/** Положительное конечное число. */
export function positive(value: number, what: string): void {
  if (!(value > 0) || !Number.isFinite(value)) throw new Error(`${what}: нужно положительное число, получено ${value}`)
}

/** Неотрицательное конечное число. */
export function nonNegative(value: number, what: string): void {
  if (!(value >= 0) || !Number.isFinite(value)) throw new Error(`${what}: нужно неотрицательное число, получено ${value}`)
}

/** Строго меньше предела (длины, м). */
export function lessThan(value: number, limit: number, what: string): void {
  if (!(value < limit)) throw new Error(`${what}: ${value} м — должно быть меньше ${limit} м`)
}
