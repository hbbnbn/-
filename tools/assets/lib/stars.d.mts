export const STAR_RECORD_BYTES: number
export const MAG_MIN: number
export const MAG_MAX: number
export const DEFAULT_BV: number
export interface StarRow {
  hr: number
  name: string
  ra: number
  dec: number
  vmag: number
  bv: number
  spect: string
}
export function parseTdat(text: string): StarRow[]
export function bvToTeff(bv: number): number
export function cie1931(lambdaNm: number): [number, number, number]
export function blackbodyLinearRgb(temperatureK: number): [number, number, number]
export function bvToLinearRgb(bv: number): [number, number, number]
export function encodeMagnitude(v: number): number
export function decodeMagnitude(b: number): number
export function directionJ2000(raDeg: number, decDeg: number): [number, number, number]
export function selectStars(rows: StarRow[]): StarRow[]
export function packStars(stars: StarRow[]): Uint8Array
export interface UnpackedStars {
  count: number
  direction: Float32Array
  magnitude: Float32Array
  rgb: Float32Array
}
export function unpackStars(bytes: Uint8Array): UnpackedStars
