export interface EncodeKtx2Options {
  width: number
  height: number
  rgba: Uint8Array
  mode?: 'etc1s' | 'uastc'
  srgb?: boolean
  quality?: number
  effort?: number
  uastcLevel?: number
  rdo?: boolean
  rdoQuality?: number
  zstd?: boolean
  normalMap?: boolean
  mips?: boolean
  wrapMips?: boolean
}
export function encodeKtx2(options: EncodeKtx2Options): Promise<Uint8Array>
export interface Ktx2Info {
  vkFormat: number
  width: number
  height: number
  layerCount: number
  faceCount: number
  levelCount: number
  supercompression: number
  colorModel: number
  transfer: number
  srgb: boolean
  etc1s: boolean
  uastc: boolean
  levels: { offset: number; bytes: number; uncompressedBytes: number }[]
}
export function readKtx2Info(bytes: Uint8Array): Ktx2Info
export function decodeKtx2Level(bytes: Uint8Array, level?: number): Promise<{ width: number; height: number; rgba: Uint8Array; uastc: boolean; levels: number }>
export function psnrRgb(a: Uint8Array, b: Uint8Array, width: number, height: number): number
export function createTranscoder(): Promise<unknown>
