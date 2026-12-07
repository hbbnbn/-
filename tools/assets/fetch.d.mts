export const ROOT: string
export const MANIFEST_PATH: string
export const CACHE_DIR: string
export interface ManifestSource {
  key: string
  id: string
  status: string
  title: string
  url: string
  file?: string
  bytes: number
  sha256: string
  credit: string
  licence: string
  kind?: 'tiles' | 'npm'
  package?: string
  files?: { path: string; bytes: number; sha256: string }[]
  grid?: { level: number; rows: number; cols: number; tile: number; degreesPerTile: number }
  tiles?: [number, number, number, string][]
  [key: string]: unknown
}
export interface Manifest {
  format: string
  version: number
  about: string
  deferred?: { id: string; title: string; reason: string }[]
  sources: ManifestSource[]
}
export function loadManifest(): Manifest
export function prettyJson(value: unknown, indent?: string): string
export function sha256Buffer(buffer: Uint8Array): string
export function sha256File(file: string): Promise<string>
export function tileSetHash(tiles: [number, number, number, string][]): string
export function sourcePath(src: ManifestSource, a?: string | number, b?: string | number): string
export function selectSources(manifest: Manifest, options?: { only?: string[] | null; includePending?: boolean }): ManifestSource[]
export function ensureSources(options?: { only?: string[] | null; includePending?: boolean; seeds?: string[]; refresh?: boolean; record?: boolean; useNode?: boolean; offline?: boolean; quiet?: boolean }): Promise<Manifest>
