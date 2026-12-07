export const CLOUD_WHITE: number
export const ICE_RELIABLE_BELOW: number
export const ICE_UNRELIABLE_ABOVE: number
export function cloudAlphaRaw(args: { viirs: Uint8Array; baseY: Float32Array; width: number; height: number; white?: number }): { alpha: Float32Array; nodata: Uint8Array }
export function applyIceReliability(alpha: Float32Array, baseY: Float32Array): void
export interface GlintEstimate {
  glint: Float32Array
  rows: number
  cols: number
  floor: Float32Array
}
export function estimateGlint(args: {
  alpha: Float32Array
  baseY: Float32Array
  water: Uint8Array
  nodata: Uint8Array
  width: number
  height: number
  rows?: number
  cols?: number
}): GlintEstimate
export function applyGlint(alpha: Float32Array, glint: { glint: Float32Array; rows: number; cols: number }, water: Uint8Array, width: number, height: number): number
