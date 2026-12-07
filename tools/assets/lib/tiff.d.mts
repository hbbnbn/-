export function lzwDecode(input: Uint8Array, expectedLength: number): Uint8Array
export interface Tiff {
  width: number
  height: number
  samples: number
  bits: number
  floatData: boolean
  data: Uint8Array | Float32Array
  tags: Record<number, number[]>
}
export function readTiff(input: Uint8Array | ArrayBuffer): Tiff
