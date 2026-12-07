export const INDEX_FORMAT: string
export const INDEX_VERSION: number
export const TIER_ORDER: string[]
export const LAYOUT_NOTES: Record<string, string>
export interface IndexFile {
  path: string
  bytes: number
  sha256: string
  tier?: string
  [key: string]: unknown
}
export interface IndexEntry extends IndexFile {
  id: string
}
export interface EnvIndex {
  format: string
  version: number
  tiers: string[]
  layout: Record<string, string>
  basis: { dir: string; files: IndexFile[] }
  earth: {
    months: number
    tiers: Record<string, { width: number; height: number; colour: IndexFile[]; night: IndexFile; clouds: IndexFile; water: IndexFile }>
    earthshine: IndexFile
  }
  stars: IndexFile
  moon: { colour: IndexFile; normal: IndexFile }
  sources: { key: string; sha256: string; bytes: number }[]
  bytes: Record<string, number>
}
export function assembleIndex(entries: IndexEntry[], options: { tiers: string[]; sources: { key: string; sha256: string; bytes: number }[] }): EnvIndex
export function collectFiles(index: unknown): IndexFile[]
export function sumBytes(index: unknown, tier: string): number
export function sha256File(file: string): string
export function verifyFiles(index: unknown, rootDir: string): string[]
