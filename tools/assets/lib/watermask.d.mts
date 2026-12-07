export const TILE: number
export const TILE_ROWS: number
export const TILE_COLS: number
export const MOSAIC_W: number
export const MOSAIC_H: number
export function mosaicWater(readTile: (row: number, col: number) => Uint8Array): Uint8Array
export function patchAntarctica(mask: Uint8Array, width: number, height: number, lum: Float32Array, options?: { latLimit?: number; threshold?: number }): number
