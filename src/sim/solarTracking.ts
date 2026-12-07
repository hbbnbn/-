/**
 * Слежение солнечной батареи за Солнцем при одной оси поворота.
 *
 * Панель вращается вокруг оси `axis`; при нулевом угле её рабочая сторона смотрит по `normal0`.
 * Лучший угол — тот, при котором проекция направления на Солнце на плоскость, перпендикулярную оси,
 * совпадает с нормалью. Все векторы — в системе, где ось неподвижна (связанная система аппарата).
 */

import { Vector3 } from 'three'

const _s = new Vector3()
const _c = new Vector3()

/**
 * Угол поворота панели, рад, в диапазоне (−π, π]. Если Солнце стоит точно вдоль оси, слежение
 * не определено — возвращается `fallback`.
 */
export function trackingAngle(axis: Vector3, normal0: Vector3, sunDirection: Vector3, fallback = 0): number {
  _s.copy(sunDirection).addScaledVector(axis, -sunDirection.dot(axis))
  if (_s.lengthSq() < 1e-12) return fallback
  _c.crossVectors(normal0, _s)
  return Math.atan2(_c.dot(axis), normal0.dot(_s))
}

/** Косинус угла падения света на панель после поворота на угол слежения: 1 — свет по нормали. */
export function trackedIncidence(axis: Vector3, sunDirection: Vector3): number {
  const along = sunDirection.dot(axis)
  return Math.sqrt(Math.max(0, 1 - along * along))
}
