/**
 * Размещение деталей на аппарате.
 *
 * Связанная система (SF): X вдоль продольной оси от плоскости стыковочного узла, азимут отсчитывается
 * от +Y к +Z; точка на азимуте φ и радиусе r — (x, r·cos φ, r·sin φ).
 *
 * Местная система детали на поверхности корпуса:
 *   +Y — наружу по радиусу («вверх» от обшивки),
 *   +X — вдоль продольной оси аппарата (в сторону роста X),
 *   +Z — по касательной в сторону роста азимута.
 * Деталь моделируется «стоящей на столе» в плоскости XZ, затем ставится на корпус одной матрицей.
 */

import { Matrix4, Vector3 } from 'three'
import { DEG } from '../core/constants'

const _x = new Vector3()
const _y = new Vector3()
const _z = new Vector3()

/** Точка в связанной системе по продольной координате, азимуту (градусы) и радиусу. */
export function polar(x: number, azimuthDeg: number, radius: number, out = new Vector3()): Vector3 {
  const a = azimuthDeg * DEG
  return out.set(x, radius * Math.cos(a), radius * Math.sin(a))
}

export interface SurfaceFrameOptions {
  /** Поворот детали вокруг местной оси Y (нормали к обшивке), градусы: положительный — от +Z к +X. */
  spinDeg?: number
  /**
   * Наклон образующей корпуса к оси, градусы (положительный — радиус растёт с ростом X, как на
   * расширяющемся конусе). Местная ось Y при этом перпендикулярна поверхности конуса.
   */
  coneDeg?: number
}

/**
 * Матрица, которая ставит деталь на поверхность корпуса: начало в точке (x, азимут, радиус),
 * ось Y наружу по нормали к поверхности.
 */
export function surfaceFrame(x: number, azimuthDeg: number, radius: number, options: SurfaceFrameOptions = {}): Matrix4 {
  const a = azimuthDeg * DEG
  const cone = (options.coneDeg ?? 0) * DEG
  const cr = Math.cos(a)
  const sr = Math.sin(a)
  // Радиальный орт и нормаль к поверхности конуса: нормаль отклонена от радиуса к −X на угол конуса.
  _y.set(-Math.sin(cone), cr * Math.cos(cone), sr * Math.cos(cone))
  // Ось вдоль образующей.
  _x.set(Math.cos(cone), cr * Math.sin(cone), sr * Math.sin(cone))
  _z.crossVectors(_x, _y)
  const m = new Matrix4().makeBasis(_x, _y, _z)
  m.setPosition(x, radius * cr, radius * sr)
  const spin = options.spinDeg ?? 0
  if (spin !== 0) m.multiply(new Matrix4().makeRotationY(spin * DEG))
  return m
}

/** Поворот вокруг продольной оси на азимут (градусы): переводит направление +Y в направление азимута. */
export function azimuthRotation(azimuthDeg: number): Matrix4 {
  return new Matrix4().makeRotationX(azimuthDeg * DEG)
}

/** Перенос. */
export function translation(x: number, y: number, z: number): Matrix4 {
  return new Matrix4().makeTranslation(x, y, z)
}

/** Произведение матриц слева направо: compose(a, b, c) = a · b · c. */
export function compose(...matrices: Matrix4[]): Matrix4 {
  const m = new Matrix4()
  for (const next of matrices) m.multiply(next)
  return m
}
