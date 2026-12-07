export type ResampleFilter = 'lanczos3' | 'box' | 'catmull' | 'triangle'
export interface AxisPlan {
  offsets: Int32Array
  idx: Int32Array
  w: Float32Array
}
export function axisPlan(srcSize: number, dstSize: number, filter: ResampleFilter, wrap: boolean): AxisPlan
export interface ResamplerOptions {
  srcW: number
  srcH: number
  dstW: number
  dstH: number
  channels?: number
  filter?: ResampleFilter
  filterY?: ResampleFilter
  wrapX?: boolean
  wrapY?: boolean
  lut?: Float32Array | null
  onRow: (row: number, data: Float32Array) => void
}
export class Resampler {
  constructor(options: ResamplerOptions)
  push(row: number, data: ArrayLike<number>): void
}
export function resampleImage(
  src: ArrayLike<number>,
  srcW: number,
  srcH: number,
  channels: number,
  dstW: number,
  dstH: number,
  opts?: { filter?: ResampleFilter; filterY?: ResampleFilter; wrapX?: boolean; wrapY?: boolean; lut?: Float32Array | null },
): Float32Array
