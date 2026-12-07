/**
 * Объявления типов для вендоренной сборки @takram/three-geospatial 0.9.1 (основной вход).
 * Только то, на что ссылаются объявления three-atmosphere; написаны вручную по исходникам пакета.
 */

import type { Vector3 } from 'three'

export declare class Ellipsoid {
  static readonly WGS84: Ellipsoid
  readonly radii: Vector3
  constructor(x: number, y: number, z: number)
  get minimumRadius(): number
  get maximumRadius(): number
}
