/// <reference types="vite/client" />
/**
 * Лаборатория текстур окружения (lab/textures.html, только для разработки, в сборку сайта не входит).
 *
 * Проверяет в браузере всё, что tools/assets/build.mjs положил в public/assets/env/. Каждый файл KTX2
 * проходит тот же путь, что и в приложении: KTX2Loader из three, транскодер из assets/env/basis/,
 * WebGPURenderer на выбранном бэкенде. Потом результат на видеокарте сверяется с независимой
 * распаковкой того же файла на процессоре (тем же транскодером Basis, но в RGBA8, без видеокарты).
 *
 * Что проверяется для каждого файла:
 *  - SHA-256 отданных байтов совпадает с index.json;
 *  - сэмплирование уровня мипа L на видеокарте (в центрах текселей) совпадает с процессорной
 *    распаковкой: средняя ошибка в 8-битных кодах ниже допуска (для RGBA8 — почти ноль, для
 *    блочных форматов — ошибка перекодирования ETC1S/UASTC в формат видеокарты);
 *  - ориентация: ошибка относительно зеркала по вертикали и по горизонтали (при тех же точках)
 *    заметно больше. Точки берутся там, где зеркало сильнее всего меняет цвет. Это доказывает, что
 *    KTX2 не переворачивается: строка 0 файла (север) лежит в v = 0 на обоих бэкендах, flipY = false.
 *
 * Показ (параметр view): сетка плиток; карты рисуются в «картинной» ориентации (v → 1 − v), одна
 * плитка — с сырым uv, чтобы видеть перевёрнутый север.
 *
 * Параметры адреса:
 *   view=overview|months  обзор (по умолчанию) или 12 месячных карт цвета;
 *   backend=webgpu|webgl2 бэкенд WebGPURenderer (по умолчанию webgpu с запасным webgl2);
 *   tier=base|high        уровень качества из index.json (по умолчанию base);
 *   months=1,7            месяцы в обзоре (вторая карта — месяц для света от Земли);
 *   target=auto|rgba|bc7|etc2|astc|dxt
 *                         цель транскодера: auto — как в приложении (по возможностям видеокарты);
 *                         остальные — принудительно одна семья форматов (rgba — несжатый RGBA8);
 *                         видеокарта должна эту семью уметь, иначе загрузка текстуры не удастся;
 *   verify=all|shown      сверять все файлы уровня (по умолчанию) или только показанные;
 *   level=2               уровень мипа для сверки;
 *   probes=64             число точек сверки на файл;
 *   w, h                  размер кадра в пикселях (иначе окно); shot=1, ui=0 — для съёмки.
 *
 * Сообщает о готовности, как src/main.ts: window.__done, window.__result (check: 'textures',
 * items — как у проверок src/checks), window.__error. Без побочных эффектов при импорте: модуль
 * подхватывается обзором src/space/**, поэтому всё запускается только из runTexturesLab().
 */

import {
  CanvasTexture,
  DataTexture,
  FloatType,
  LinearFilter,
  Mesh,
  MeshBasicNodeMaterial,
  NodeMaterial,
  OrthographicCamera,
  PlaneGeometry,
  QuadMesh,
  RGBAFormat,
  RGBA_ASTC_4x4_Format,
  RGBA_BPTC_Format,
  RGBA_ETC2_EAC_Format,
  RGBA_PVRTC_4BPPV1_Format,
  RGBA_S3TC_DXT1_Format,
  RGBA_S3TC_DXT5_Format,
  RGB_ETC1_Format,
  RGB_ETC2_Format,
  RGB_PVRTC_4BPPV1_Format,
  RenderTarget,
  Scene,
  SRGBColorSpace,
  UnsignedByteType,
  Vector4,
  WebGPURenderer,
} from 'three/webgpu'
import type { CompressedTexture, Node, Texture } from 'three/webgpu'
import { Fn, clamp, dot, int, normalize, screenCoordinate, sRGBTransferEOTF, texture, uniformArray, uv, vec2, vec3, vec4 } from 'three/tsl'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import type { KTX2LoaderWorkerConfig } from 'three/addons/loaders/KTX2Loader.js'
import { SRGB_TO_LINEAR, linearToSrgb8, luminance709 } from '../../tools/assets/lib/color.mjs'
import { unpackStars } from '../../tools/assets/lib/stars.mjs'
import type { EnvIndex, IndexFile } from '../../tools/assets/lib/index.mjs'

export type { EnvIndex, IndexFile }

/** Каталог файлов окружения на сайте (с учётом base сборки). */
export const ENV_URL = `${import.meta.env.BASE_URL}assets/env/`

/** Читает index.json окружения. */
export async function loadEnvIndex(): Promise<EnvIndex> {
  const response = await fetch(`${ENV_URL}index.json`)
  if (!response.ok) throw new Error(`index.json: HTTP ${response.status}`)
  return (await response.json()) as EnvIndex
}

/**
 * Загрузчик KTX2 с транскодером из assets/env/basis/ (тот же, что в приложении). Одного загрузчика
 * на страницу достаточно: у каждого свои рабочие потоки и своя копия транскодера.
 */
export function createKtx2Loader(renderer: WebGPURenderer, index: EnvIndex, workers = 2): KTX2Loader {
  const loader = new KTX2Loader()
  loader.setTranscoderPath(`${ENV_URL}${index.basis.dir}/`)
  loader.setWorkerLimit(workers)
  loader.detectSupport(renderer)
  return loader
}

// ---------------------------------------------------------------------------------------------
// Параметры

type View = 'overview' | 'months'
type Target = 'auto' | 'rgba' | 'bc7' | 'etc2' | 'astc' | 'dxt'
const TARGETS: readonly Target[] = ['auto', 'rgba', 'bc7', 'etc2', 'astc', 'dxt']

/** Настройки загрузчика, при которых он выбирает одну семью форматов (или несжатый RGBA8). */
function forcedTarget(target: Exclude<Target, 'auto'>): KTX2LoaderWorkerConfig {
  return {
    astcSupported: target === 'astc',
    astcHDRSupported: false,
    etc1Supported: false,
    etc2Supported: target === 'etc2',
    dxtSupported: target === 'dxt',
    bptcSupported: target === 'bc7',
    pvrtcSupported: false,
  }
}

interface Params {
  view: View
  backend: 'auto' | 'webgpu' | 'webgl2'
  tier: string
  months: number[]
  target: Target
  verify: 'all' | 'shown'
  level: number
  probes: number
  w: number | null
  h: number | null
}

function parseParams(search: string): Params {
  const p = new URLSearchParams(search)
  const num = (key: string, fallback: number): number => {
    const value = Number(p.get(key))
    return p.has(key) && Number.isFinite(value) ? value : fallback
  }
  const months = (p.get('months') ?? '1,7')
    .split(',')
    .map(Number)
    .filter((m) => Number.isInteger(m) && m >= 1 && m <= 12)
  while (months.length < 2) months.push(months.length === 0 ? 1 : 7)
  const backend = p.get('backend')
  return {
    view: p.get('view') === 'months' ? 'months' : 'overview',
    backend: backend === 'webgl2' || backend === 'webgpu' ? backend : 'auto',
    tier: p.get('tier') ?? 'base',
    months,
    target: TARGETS.find((t) => t === p.get('target')) ?? 'auto',
    verify: p.get('verify') === 'shown' ? 'shown' : 'all',
    level: Math.max(0, Math.floor(num('level', 2))),
    probes: Math.max(8, Math.floor(num('probes', 64))),
    w: p.has('w') ? num('w', 960) : null,
    h: p.has('h') ? num('h', 540) : null,
  }
}

// ---------------------------------------------------------------------------------------------
// Типы отчёта

type Kind = 'colour' | 'night' | 'clouds' | 'water' | 'moonColour' | 'moonNormal'

interface Ktx2File extends IndexFile {
  width: number
  height: number
  levels: number
  codec: string
  colorSpace: string
}

interface Entry {
  id: string
  kind: Kind
  month: number | null
  file: Ktx2File
}

interface FileReport {
  id: string
  path: string
  bytes: number
  shaOk: boolean | null
  codec: string
  colorSpace: string
  width: number
  height: number
  mipmaps: number
  target: string
  flipY: boolean
  level: number
  points: number
  error: number
  errorMirrorY: number
  errorMirrorX: number
  tolerance: number
  minimum: number
  pass: boolean
  failure: string | null
  ms: number
}

interface Item {
  name: string
  expected: number
  measured: number
  tolerance: number
  minimum?: number
  pass: boolean
  informational?: boolean
  about: string
}

interface LabWindow {
  __done?: boolean
  __result?: unknown
  __error?: string
}

interface BackendLike {
  isWebGPUBackend?: boolean
  device?: { features?: Iterable<string>; queue: { onSubmittedWorkDone(): Promise<void> } }
  gl?: WebGL2RenderingContext
}

// ---------------------------------------------------------------------------------------------
// Распаковка на процессоре (транскодер Basis, как в сборке: tools/assets/lib/ktx2.mjs)

interface BasisFile {
  isValid(): boolean
  getWidth(): number
  getHeight(): number
  getLevels(): number
  isUASTC(): boolean
  isETC1S(): boolean
  startTranscoding(): boolean
  getImageTranscodedSizeInBytes(level: number, layer: number, face: number, format: number): number
  transcodeImage(dst: Uint8Array, level: number, layer: number, face: number, format: number, flags: number, channel0: number, channel1: number): boolean
  close(): void
  delete(): void
}

interface BasisModule {
  initializeBasis(): void
  KTX2File: new (data: Uint8Array) => BasisFile
}

/** Формат RGBA32 транскодера Basis. */
const BASIS_RGBA32 = 13

async function loadCpuTranscoder(index: EnvIndex): Promise<BasisModule> {
  const dir = `${ENV_URL}${index.basis.dir}/`
  const [js, wasm] = await Promise.all([fetch(`${dir}basis_transcoder.js`).then((r) => r.text()), fetch(`${dir}basis_transcoder.wasm`).then((r) => r.arrayBuffer())])
  const holder: { exports: unknown } = { exports: {} }
  new Function('module', 'exports', js)(holder, holder.exports)
  const factory = holder.exports as (options: { wasmBinary: ArrayBuffer }) => Promise<BasisModule>
  const basis = await factory({ wasmBinary: wasm })
  basis.initializeBasis()
  return basis
}

interface CpuLevel {
  width: number
  height: number
  rgba: Uint8Array
}

function decodeCpuLevel(basis: BasisModule, bytes: Uint8Array, level: number): CpuLevel {
  const file = new basis.KTX2File(bytes)
  try {
    if (!file.isValid()) throw new Error('транскодер не принял файл')
    if (level >= file.getLevels()) throw new Error(`нет уровня ${level} из ${file.getLevels()}`)
    if (!file.startTranscoding()) throw new Error('startTranscoding не удалось')
    const dst = new Uint8Array(file.getImageTranscodedSizeInBytes(level, 0, 0, BASIS_RGBA32))
    if (!file.transcodeImage(dst, level, 0, 0, BASIS_RGBA32, 0, -1, -1)) throw new Error('transcodeImage не удалось')
    return { width: Math.max(1, file.getWidth() >> level), height: Math.max(1, file.getHeight() >> level), rgba: dst }
  } finally {
    file.close()
    file.delete()
  }
}

// ---------------------------------------------------------------------------------------------
// Точки сверки и ошибки

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Точки сверки: из 4096 случайных текселей выбираются те, где зеркало по вертикали и по горизонтали
 * сильнее всего меняет цвет (по наименьшему из двух отличий). Генератор с фиксированным зерном:
 * на обоих бэкендах точки одни и те же.
 */
function pickPoints(level: CpuLevel, count: number): [number, number][] {
  const { width: w, height: h, rgba } = level
  const rand = mulberry32(0x5eed ^ (w * 7919) ^ (h * 104729))
  const candidates: { x: number; y: number; score: number }[] = []
  for (let i = 0; i < 4096; i++) {
    const x = Math.floor(rand() * w)
    const y = Math.floor(rand() * h)
    const o = (y * w + x) * 4
    const oy = ((h - 1 - y) * w + x) * 4
    const ox = (y * w + (w - 1 - x)) * 4
    let dy = 0
    let dx = 0
    for (let c = 0; c < 3; c++) {
      const v = rgba[o + c] ?? 0
      dy = Math.max(dy, Math.abs(v - (rgba[oy + c] ?? 0)))
      dx = Math.max(dx, Math.abs(v - (rgba[ox + c] ?? 0)))
    }
    candidates.push({ x, y, score: Math.min(dx, dy) })
  }
  candidates.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x)
  return candidates.slice(0, count).map((c) => [c.x, c.y])
}

/** Читает цели рендера (n × 1) в линейных значениях RGBA. */
async function readRow(renderer: WebGPURenderer, target: RenderTarget, n: number): Promise<Float32Array> {
  const raw = await renderer.readRenderTargetPixelsAsync(target, 0, 0, n, 1)
  return raw instanceof Float32Array ? raw : Float32Array.from(raw as ArrayLike<number>)
}

/**
 * Значения текстуры на видеокарте в центрах текселей уровня `level`: для каждой точки один пиксель
 * цели рендера. Сэмплирование с явным уровнем: производные uv между соседними пикселями не нужны.
 */
async function sampleOnGpu(renderer: WebGPURenderer, tex: Texture, level: number, points: [number, number][], width: number, height: number): Promise<Float32Array> {
  const n = points.length
  const list = uniformArray(
    points.map(([x, y]) => new Vector4((x + 0.5) / width, (y + 0.5) / height, 0, 0)),
    'vec4',
  )
  const material = new NodeMaterial()
  material.fragmentNode = Fn(() => {
    const p = list.element(int(screenCoordinate.x)) as unknown as Node<'vec4'>
    return texture(tex, p.xy, level)
  })()
  const quad = new QuadMesh(material)
  const target = new RenderTarget(n, 1, { type: FloatType, depthBuffer: false })
  const previous = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  quad.render(renderer)
  renderer.setRenderTarget(previous)
  try {
    return await readRow(renderer, target, n)
  } finally {
    target.dispose()
    material.dispose()
  }
}

function meanAbsError(
  gpu: Float32Array,
  cpu: CpuLevel,
  points: [number, number][],
  toCode: (v: number) => number,
  mirror: (x: number, y: number) => [number, number],
): number {
  let sum = 0
  points.forEach(([x, y], i) => {
    const [mx, my] = mirror(x, y)
    const o = (my * cpu.width + mx) * 4
    for (let c = 0; c < 3; c++) sum += Math.abs(toCode(gpu[i * 4 + c] ?? Number.NaN) - (cpu.rgba[o + c] ?? 0))
  })
  return sum / (points.length * 3)
}

// ---------------------------------------------------------------------------------------------
// Имена форматов

const FORMAT_NAMES = new Map<number, string>([
  [RGBAFormat, 'RGBA8 (несжатый)'],
  [RGBA_BPTC_Format, 'BC7'],
  [RGBA_ASTC_4x4_Format, 'ASTC 4x4'],
  [RGBA_ETC2_EAC_Format, 'ETC2 RGBA'],
  [RGB_ETC2_Format, 'ETC2 RGB'],
  [RGB_ETC1_Format, 'ETC1'],
  [RGBA_S3TC_DXT1_Format, 'BC1 (DXT1)'],
  [RGBA_S3TC_DXT5_Format, 'BC3 (DXT5)'],
  [RGB_PVRTC_4BPPV1_Format, 'PVRTC RGB'],
  [RGBA_PVRTC_4BPPV1_Format, 'PVRTC RGBA'],
])

function formatName(format: number): string {
  return FORMAT_NAMES.get(format) ?? `формат ${format}`
}

function compressionSupport(renderer: WebGPURenderer): string[] {
  const backend = renderer.backend as unknown as BackendLike
  if (backend.device?.features) return [...backend.device.features].filter((f) => f.startsWith('texture-compression')).sort()
  const extensions = backend.gl?.getSupportedExtensions() ?? []
  return extensions.filter((e) => /compressed_texture/i.test(e)).sort()
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const round = (v: number, digits = 4): number => (Number.isFinite(v) ? Number(v.toPrecision(digits)) : v)
const pad2 = (n: number): string => String(n).padStart(2, '0')
const kib = (bytes: number): string => `${Math.round(bytes / 1024)} КиБ`

// ---------------------------------------------------------------------------------------------
// Рендерер

async function createRenderer(canvas: HTMLCanvasElement, params: Params): Promise<{ renderer: WebGPURenderer; backend: string }> {
  const renderer = new WebGPURenderer({
    canvas,
    powerPreference: 'high-performance',
    trackTimestamp: false,
    antialias: false,
    forceWebGL: params.backend === 'webgl2',
  })
  await renderer.init()
  renderer.outputColorSpace = SRGBColorSpace
  const isWebGpu = (renderer.backend as unknown as BackendLike).isWebGPUBackend === true
  return { renderer, backend: isWebGpu ? 'webgpu' : 'webgl2' }
}

// ---------------------------------------------------------------------------------------------
// Обработка одного файла KTX2

interface Context {
  renderer: WebGPURenderer
  loader: KTX2Loader
  basis: BasisModule
  params: Params
}

/** Допуск средней ошибки в 8-битных кодах: несжатый RGBA8 точен, блочные форматы — нет. */
function toleranceFor(format: number): number {
  return format === RGBAFormat ? 1.5 : 8
}

async function processEntry(ctx: Context, entry: Entry): Promise<{ report: FileReport; texture: CompressedTexture | null }> {
  const t0 = performance.now()
  const { file } = entry
  const base: FileReport = {
    id: entry.id,
    path: file.path,
    bytes: file.bytes,
    shaOk: null,
    codec: file.codec,
    colorSpace: file.colorSpace,
    width: file.width,
    height: file.height,
    mipmaps: 0,
    target: '',
    flipY: false,
    level: 0,
    points: 0,
    error: Number.NaN,
    errorMirrorY: Number.NaN,
    errorMirrorX: Number.NaN,
    tolerance: 0,
    minimum: 0,
    pass: false,
    failure: null,
    ms: 0,
  }
  let texture: CompressedTexture | null = null
  try {
    const response = await fetch(ENV_URL + file.path)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const buffer = await response.arrayBuffer()
    const sha = await sha256Hex(buffer)
    base.shaOk = sha === null ? null : sha === file.sha256
    const level = Math.min(ctx.params.level, file.levels - 1)
    base.level = level
    // Процессорная распаковка — до передачи буфера загрузчику: тот отдаёт его рабочему потоку.
    const cpu = decodeCpuLevel(ctx.basis, new Uint8Array(buffer.slice(0)), level)
    texture = await new Promise<CompressedTexture>((resolve, reject) => ctx.loader.parse(buffer, resolve, reject))
    base.mipmaps = texture.mipmaps?.length ?? 0
    base.target = formatName(texture.format)
    base.flipY = texture.flipY
    if (base.mipmaps <= level) throw new Error(`на видеокарте нет уровня ${level} (мипов ${base.mipmaps})`)
    const points = pickPoints(cpu, ctx.params.probes)
    base.points = points.length
    const gpu = await sampleOnGpu(ctx.renderer, texture, level, points, cpu.width, cpu.height)
    const srgb = texture.colorSpace === SRGBColorSpace
    const toCode = (v: number): number => (srgb ? linearToSrgb8(v) : Math.round(Math.min(1, Math.max(0, v)) * 255))
    base.error = meanAbsError(gpu, cpu, points, toCode, (x, y) => [x, y])
    base.errorMirrorY = meanAbsError(gpu, cpu, points, toCode, (x, y) => [x, cpu.height - 1 - y])
    base.errorMirrorX = meanAbsError(gpu, cpu, points, toCode, (x, y) => [cpu.width - 1 - x, y])
    base.tolerance = toleranceFor(texture.format)
    // Зеркало должно быть заметно хуже: втрое больше ошибки сверки и не меньше 3 кодов (карта нормалей
    // Луны почти плоская: на лучших точках зеркало меняет коды всего на 8…9).
    base.minimum = Math.max(3, 3 * base.error)
    const orientationOk = Math.min(base.errorMirrorY, base.errorMirrorX) >= base.minimum
    base.pass = base.shaOk !== false && base.error <= base.tolerance && orientationOk && !base.flipY
    if (!base.pass) base.failure = `ошибка ${round(base.error)} (допуск ${base.tolerance}), зеркало ${round(Math.min(base.errorMirrorY, base.errorMirrorX))} (нужно ≥ ${round(base.minimum)}), sha ${String(base.shaOk)}, flipY ${base.flipY}`
  } catch (error) {
    base.failure = error instanceof Error ? error.message : String(error)
  }
  base.ms = Math.round(performance.now() - t0)
  return { report: base, texture }
}

// ---------------------------------------------------------------------------------------------
// Свет от Земли и звёзды: проверка бинарных файлов

interface BinaryChecks {
  items: Item[]
  earthshine: DataTexture | null
  stars: CanvasTexture | null
  starCount: number
}

async function fetchChecked(file: IndexFile): Promise<{ bytes: Uint8Array; shaOk: boolean | null }> {
  const response = await fetch(ENV_URL + file.path)
  if (!response.ok) throw new Error(`${file.path}: HTTP ${response.status}`)
  const buffer = await response.arrayBuffer()
  const sha = await sha256Hex(buffer)
  return { bytes: new Uint8Array(buffer), shaOk: sha === null ? null : sha === file.sha256 }
}

async function checkBinaries(index: EnvIndex, month: number): Promise<BinaryChecks> {
  const items: Item[] = []
  let earthshine: DataTexture | null = null
  let stars: CanvasTexture | null = null
  let starCount = 0

  // Свет от Земли: заголовок ESH1, размер, средняя яркость альбедо (как в сборке).
  try {
    const entry = index.earth.earthshine as IndexFile & { width: number; height: number; months: number; meanLuminance: number }
    const { bytes, shaOk } = await fetchChecked(entry)
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const magic = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0)
    const width = dv.getUint16(4, true)
    const height = dv.getUint16(6, true)
    const months = bytes[8] ?? 0
    const per = width * height * 3
    const headerOk = magic === 'ESH1' && width === entry.width && height === entry.height && months === entry.months && bytes.length === 12 + months * per
    items.push({ name: 'earthshine.bin', expected: 1, measured: headerOk && shaOk !== false ? 1 : 0, tolerance: 0, pass: headerOk && shaOk !== false, about: `заголовок ${magic} ${width}×${height}×${months}, sha ${String(shaOk)}` })
    let weighted = 0
    let weights = 0
    for (let m = 0; m < months; m++) {
      for (let y = 0; y < height; y++) {
        const wy = Math.cos(((90 - ((y + 0.5) * 180) / height) * Math.PI) / 180)
        for (let x = 0; x < width; x++) {
          const o = 12 + m * per + (y * width + x) * 3
          const lin = (c: number): number => SRGB_TO_LINEAR[bytes[o + c] ?? 0] ?? 0
          weighted += wy * luminance709(lin(0), lin(1), lin(2))
          weights += wy
        }
      }
    }
    const mean = weighted / weights
    items.push({ name: 'earthshine: яркость', expected: entry.meanLuminance, measured: round(mean), tolerance: 0.002, pass: Math.abs(mean - entry.meanLuminance) <= 0.002, about: 'средняя яркость альбедо по площади и месяцам, как в index.json' })
    // Карта выбранного месяца для показа: RGB → RGBA.
    const rgba = new Uint8Array(width * height * 4)
    const base = 12 + (month - 1) * per
    for (let i = 0; i < width * height; i++) {
      rgba[i * 4] = bytes[base + i * 3] ?? 0
      rgba[i * 4 + 1] = bytes[base + i * 3 + 1] ?? 0
      rgba[i * 4 + 2] = bytes[base + i * 3 + 2] ?? 0
      rgba[i * 4 + 3] = 255
    }
    earthshine = new DataTexture(rgba, width, height, RGBAFormat, UnsignedByteType)
    earthshine.colorSpace = SRGBColorSpace
    earthshine.magFilter = LinearFilter
    earthshine.minFilter = LinearFilter
    earthshine.needsUpdate = true
  } catch (error) {
    items.push({ name: 'earthshine.bin', expected: 1, measured: 0, tolerance: 0, pass: false, about: error instanceof Error ? error.message : String(error) })
  }

  // Звёзды: Сириус первым, склонение южное (в файле takram знак склонения у южных звёзд был сбит).
  try {
    const entry = index.stars as IndexFile & { count: number }
    const { bytes, shaOk } = await fetchChecked(entry)
    const data = unpackStars(bytes)
    starCount = data.count
    const x = data.direction[0] ?? 0
    const y = data.direction[1] ?? 0
    const z = data.direction[2] ?? 0
    const ra = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
    const dec = (Math.asin(z) * 180) / Math.PI
    // Сириус (HR 2491): прямое восхождение 101,287°, склонение −16,716°.
    const error = Math.hypot((ra - 101.287) * Math.cos((dec * Math.PI) / 180), dec + 16.716)
    items.push({ name: 'stars.bin: Сириус', expected: 0, measured: round(error), tolerance: 0.05, pass: error <= 0.05 && starCount === entry.count && shaOk !== false, about: `${starCount} звёзд, первая V = ${round(data.magnitude[0] ?? Number.NaN, 3)}, α ${round(ra)}°, δ ${round(dec)}°, sha ${String(shaOk)}` })
    stars = drawStars(data)
  } catch (error) {
    items.push({ name: 'stars.bin: Сириус', expected: 0, measured: Number.NaN, tolerance: 0.05, pass: false, about: error instanceof Error ? error.message : String(error) })
  }
  return { items, earthshine, stars, starCount }
}

/** Карта звёзд в прямоугольной проекции: x — прямое восхождение 0…360°, вверху склонение +90°. */
function drawStars(data: ReturnType<typeof unpackStars>): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 720
  canvas.height = 360
  const g = canvas.getContext('2d')
  if (!g) throw new Error('нет 2d-контекста для карты звёзд')
  g.fillStyle = '#000'
  g.fillRect(0, 0, canvas.width, canvas.height)
  // Слабые звёзды первыми: яркие рисуются сверху.
  for (let i = data.count - 1; i >= 0; i--) {
    const x = data.direction[i * 3] ?? 0
    const y = data.direction[i * 3 + 1] ?? 0
    const z = data.direction[i * 3 + 2] ?? 0
    const ra = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
    const dec = (Math.asin(z) * 180) / Math.PI
    const mag = data.magnitude[i] ?? 8
    const radius = Math.min(3.2, Math.max(0.5, 0.55 + (6.5 - mag) * 0.34))
    const gain = Math.min(1, Math.max(0.35, 1.1 - mag * 0.11))
    const r = Math.round(255 * (data.rgb[i * 3] ?? 1) * gain)
    const gr = Math.round(255 * (data.rgb[i * 3 + 1] ?? 1) * gain)
    const b = Math.round(255 * (data.rgb[i * 3 + 2] ?? 1) * gain)
    g.fillStyle = `rgb(${r},${gr},${b})`
    g.beginPath()
    g.arc((ra / 360) * canvas.width, ((90 - dec) / 180) * canvas.height, radius, 0, Math.PI * 2)
    g.fill()
  }
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  return tex
}

// ---------------------------------------------------------------------------------------------
// Плитки

type Shading = 'colour' | 'data' | 'normal-shaded' | 'normal-raw'

interface Tile {
  texture: Texture
  shading: Shading
  /** Карта КТХ2 лежит строкой 0 в v = 0: для показа «севером вверх» v → 1 − v; сырой показ — без. */
  flipV: boolean
  head: string
  lines: string[]
  bad: boolean
}

/** Освещение для показа нормалей Луны (в системе восток, север, вверх): низкое Солнце, чтобы рельеф был виден. */
const SHADE_LIGHT = [0.8, 0.3, 0.52] as const
/** Во сколько раз для показа усилены наклоны нормалей Луны. */
const SHADE_SLOPE_GAIN = 4

/** Снимает кодирование sRGB (узел three.js без типа результата). */
const decodeSrgb = (color: Node<'vec3'>): Node<'vec3'> => sRGBTransferEOTF(color) as unknown as Node<'vec3'>

function tileMaterial(tile: Tile): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial()
  const coord = tile.flipV ? vec2(uv().x, uv().y.oneMinus()) : uv()
  const sample = texture(tile.texture, coord)
  switch (tile.shading) {
    case 'colour':
      // Цвет sRGB: узел отдаёт линейное значение, выход рендерера снова кодирует в sRGB.
      material.colorNode = vec4(sample.rgb, 1)
      break
    case 'data':
      // Данные записаны как есть: чтобы на экране были те же коды, снимаем кодирование выхода.
      material.colorNode = vec4(decodeSrgb(sample.rgb), 1)
      break
    case 'normal-shaded': {
      const raw = sample.rgb.mul(2).sub(1)
      const n = vec3(raw.x.mul(SHADE_SLOPE_GAIN), raw.y.mul(SHADE_SLOPE_GAIN), raw.z)
      const light = normalize(vec3(SHADE_LIGHT[0], SHADE_LIGHT[1], SHADE_LIGHT[2]))
      material.colorNode = vec4(vec3(clamp(dot(normalize(n), light), 0, 1)).mul(0.9), 1)
      break
    }
    case 'normal-raw':
      material.colorNode = vec4(decodeSrgb(sample.rgb), 1)
      break
  }
  return material
}

function kindTitle(entry: Entry): string {
  switch (entry.kind) {
    case 'colour':
      return `colour_${pad2(entry.month ?? 0)}`
    case 'night':
      return 'night'
    case 'clouds':
      return 'clouds'
    case 'water':
      return 'water'
    case 'moonColour':
      return 'moon/colour'
    case 'moonNormal':
      return 'moon/normal'
  }
}

const MONTH_NAMES = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']

function reportLines(entry: Entry, r: FileReport): string[] {
  const space = r.colorSpace === 'srgb' ? 'sRGB' : 'линейная'
  const month = entry.month ? ` · ${MONTH_NAMES[entry.month - 1] ?? ''}` : ''
  if (r.failure && Number.isNaN(r.error)) return [`${kindTitle(entry)}${month}`, `ОШИБКА: ${r.failure}`.slice(0, 44)]
  return [
    `${kindTitle(entry)}${month} · ${r.width}×${r.height}`,
    `${r.codec.toUpperCase()} ${space} → ${r.target}`,
    `${kib(r.bytes)} · ${r.mipmaps} мип · flipY ${r.flipY ? 'да' : 'нет'}`,
    `ошибка ${round(r.error, 3)} · зеркало ${round(Math.min(r.errorMirrorY, r.errorMirrorX), 3)}${r.pass ? '  ✓' : '  ✗'}`,
  ]
}

// ---------------------------------------------------------------------------------------------
// Основной ход

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))

function setStatus(text: string, shot: boolean): void {
  const el = document.getElementById('status')
  if (!el) return
  if (shot) el.remove()
  else el.textContent = text
}

async function main(): Promise<void> {
  const t0 = performance.now()
  const params = parseParams(window.location.search)
  const shot = new URLSearchParams(window.location.search).get('shot') === '1'
  const canvas = document.getElementById('view')
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Не найден холст #view')
  const labels = document.getElementById('labels')
  if (!labels) throw new Error('Не найден контейнер #labels')
  setStatus('Загрузка…', shot)

  const width = params.w ?? window.innerWidth
  const height = params.h ?? window.innerHeight
  const { renderer, backend } = await createRenderer(canvas, params)
  renderer.setPixelRatio(1)
  renderer.setSize(width, height, false)
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`
  renderer.setClearColor(0x0b0e12, 1)

  const index = await loadEnvIndex()
  const tier = index.earth.tiers[params.tier]
  if (!tier) throw new Error(`В index.json нет уровня ${params.tier} (есть: ${index.tiers.join(', ')})`)
  const loader = createKtx2Loader(renderer, index)
  if (params.target !== 'auto') loader.workerConfig = forcedTarget(params.target)
  const basis = await loadCpuTranscoder(index)
  const ctx: Context = { renderer, loader, basis, params }

  // Перечень файлов KTX2 уровня.
  const entries: Entry[] = []
  tier.colour.forEach((f, i) => entries.push({ id: `colour_${pad2(i + 1)}`, kind: 'colour', month: i + 1, file: f as Ktx2File }))
  entries.push({ id: 'night', kind: 'night', month: null, file: tier.night as Ktx2File })
  entries.push({ id: 'clouds', kind: 'clouds', month: null, file: tier.clouds as Ktx2File })
  entries.push({ id: 'water', kind: 'water', month: null, file: tier.water as Ktx2File })
  entries.push({ id: 'moon.colour', kind: 'moonColour', month: null, file: index.moon.colour as Ktx2File })
  entries.push({ id: 'moon.normal', kind: 'moonNormal', month: null, file: index.moon.normal as Ktx2File })

  const [monthA, monthB] = params.months as [number, number]
  const shownIds = new Set<string>(params.view === 'months' ? entries.filter((e) => e.kind === 'colour').map((e) => e.id) : [`colour_${pad2(monthA)}`, `colour_${pad2(monthB)}`, 'night', 'clouds', 'water', 'moon.colour', 'moon.normal'])

  // Обработка файлов по одному: загрузка, сверка, показанные текстуры остаются.
  const reports = new Map<string, FileReport>()
  const textures = new Map<string, CompressedTexture>()
  const todo = params.verify === 'all' ? entries : entries.filter((e) => shownIds.has(e.id))
  let done = 0
  for (const entry of todo) {
    setStatus(`Файл ${++done} из ${todo.length}: ${entry.file.path}`, shot)
    const { report, texture: tex } = await processEntry(ctx, entry)
    reports.set(entry.id, report)
    if (tex && shownIds.has(entry.id)) textures.set(entry.id, tex)
    else tex?.dispose()
  }

  const binaries = await checkBinaries(index, monthB)

  // Плитки показа.
  const tiles: (Tile | null)[] = []
  const entryById = new Map(entries.map((e) => [e.id, e]))
  const tileFor = (id: string, shading: Shading, flipV: boolean, suffix = ''): Tile | null => {
    const entry = entryById.get(id)
    const tex = textures.get(id)
    const report = reports.get(id)
    if (!entry || !tex || !report) return null
    const lines = reportLines(entry, report)
    if (suffix) lines[0] = `${lines[0] ?? ''} ${suffix}`
    return { texture: tex, shading, flipV, head: lines[0] ?? id, lines: lines.slice(1), bad: !report.pass }
  }
  const failedSummary = (): string[] => {
    const all = [...reports.values()]
    const okSha = all.filter((r) => r.shaOk !== false).length
    const okGpu = all.filter((r) => r.pass).length
    const config = loader.workerConfig as unknown as Record<string, boolean>
    const etc1s = [...textures.entries()].find(([id]) => id.startsWith('colour_'))?.[1]
    const uastc = textures.get('moon.normal')
    return [
      `${backend} · ${params.view} · ${params.tier} · цель ${params.target}`,
      `GPU: ${compressionSupport(renderer).map((f) => f.replace(/^texture-compression-|^.*compressed_texture_/, '')).join(' ') || 'нет'}`,
      `ETC1S → ${etc1s ? formatName(etc1s.format) : '—'}  UASTC → ${uastc ? formatName(uastc.format) : '—'}`,
      `sha256 ${okSha}/${all.length} · GPU↔CPU+ориентация ${okGpu}/${all.length}`,
      `поддержка: ${Object.entries(config).filter(([k, v]) => v && k !== 'astcHDRSupported').map(([k]) => k.replace('Supported', '')).join(' ') || 'только RGBA8'}`,
    ]
  }

  if (params.view === 'months') {
    for (const entry of entries.filter((e) => e.kind === 'colour')) tiles.push(tileFor(entry.id, 'colour', true))
  } else {
    tiles.push(tileFor(`colour_${pad2(monthA)}`, 'colour', true))
    tiles.push(tileFor(`colour_${pad2(monthB)}`, 'colour', true))
    tiles.push(tileFor(`colour_${pad2(monthB)}`, 'colour', false, '(сырой uv)'))
    tiles.push(tileFor('night', 'colour', true))
    tiles.push(tileFor('clouds', 'data', true))
    tiles.push(tileFor('water', 'data', true))
    tiles.push(
      binaries.earthshine
        ? { texture: binaries.earthshine, shading: 'colour', flipV: true, head: `earthshine · ${MONTH_NAMES[monthB - 1] ?? ''}`, lines: ['180×90 RGB8 sRGB, ESH1', 'альбедо с облаками, W = 0,85'], bad: binaries.items.some((i) => !i.pass && i.name.startsWith('earthshine')) }
        : null,
    )
    tiles.push(
      binaries.stars
        ? { texture: binaries.stars, shading: 'colour', flipV: false, head: 'stars.bin', lines: [`${binaries.starCount} звёзд · 10 Б на звезду`, 'x — α 0…360°, вверху δ +90°'], bad: binaries.items.some((i) => !i.pass && i.name.startsWith('stars')) }
        : null,
    )
    tiles.push(tileFor('moon.colour', 'colour', true))
    tiles.push(tileFor('moon.normal', 'normal-shaded', true, '(наклоны ×4)'))
    tiles.push(tileFor('moon.normal', 'normal-raw', true, '(сырые RGB)'))
  }

  // Сцена: пиксельные координаты, начало внизу слева.
  const scene = new Scene()
  const camera = new OrthographicCamera(0, width, height, 0, -10, 10)
  const columns = 4
  const rows = 3
  const tw = width / columns
  const th = height / rows
  const mapW = tw - 8
  const mapH = mapW / 2
  const geometry = new PlaneGeometry(1, 1)
  const materials: MeshBasicNodeMaterial[] = []
  const place = (i: number): { col: number; row: number } => ({ col: i % columns, row: Math.floor(i / columns) })
  const addLabel = (col: number, row: number, head: string, lines: string[], bad: boolean, full = false): void => {
    const el = document.createElement('div')
    el.className = bad ? 'tile bad' : 'tile'
    el.style.left = `${col * tw + 4}px`
    el.style.top = `${row * th + 4 + (full ? 0 : mapH + 3)}px`
    el.style.width = `${tw - 8}px`
    el.style.height = `${full ? th - 8 : th - mapH - 8}px`
    const headEl = document.createElement('span')
    headEl.className = 'head'
    headEl.textContent = `${head}\n`
    el.append(headEl, document.createTextNode(lines.join('\n')))
    labels.append(el)
  }
  tiles.forEach((tile, i) => {
    const { col, row } = place(i)
    if (!tile) return
    const material = tileMaterial(tile)
    materials.push(material)
    const mesh = new Mesh(geometry, material)
    mesh.scale.set(mapW, mapH, 1)
    mesh.position.set(col * tw + tw / 2, height - (row * th + 4 + mapH / 2), 0)
    scene.add(mesh)
    addLabel(col, row, tile.head, tile.lines, tile.bad)
  })
  if (params.view === 'overview') {
    const { col, row } = place(11)
    addLabel(col, row, 'Сводка', failedSummary(), [...reports.values()].some((r) => !r.pass), true)
  }

  const draw = (): void => renderer.render(scene, camera)
  draw()
  await nextFrame()
  draw()
  const backendLike = renderer.backend as unknown as BackendLike
  if (backendLike.device) await backendLike.device.queue.onSubmittedWorkDone()
  await nextFrame()

  // Отчёт.
  const items: Item[] = []
  const reportList = todo.map((e) => reports.get(e.id)).filter((r): r is FileReport => r !== undefined)
  const shaOkCount = reportList.filter((r) => r.shaOk !== false).length
  items.push({ name: 'sha256 файлов', expected: reportList.length, measured: shaOkCount, tolerance: 0, pass: shaOkCount === reportList.length, about: 'байты, отданные сервером, против index.json' })
  for (const r of reportList) {
    const gpuOk = Number.isFinite(r.error) && r.error <= r.tolerance
    items.push({ name: `GPU↔CPU ${r.id}`, expected: 0, measured: round(r.error), tolerance: r.tolerance, pass: gpuOk && r.shaOk !== false, about: `${r.codec} → ${r.target}, уровень ${r.level}, ${r.points} точек, коды 8 бит${r.failure && !gpuOk ? `: ${r.failure}` : ''}` })
    const orientation = Math.min(r.errorMirrorY, r.errorMirrorX)
    items.push({ name: `север ${r.id}`, expected: r.minimum, measured: round(orientation), tolerance: 0, minimum: r.minimum, pass: Number.isFinite(orientation) && orientation >= r.minimum && !r.flipY, about: `зеркала: по вертикали ${round(r.errorMirrorY)}, по горизонтали ${round(r.errorMirrorX)}; flipY ${r.flipY ? 'да' : 'нет'}` })
  }
  items.push(...binaries.items)
  const pass = items.every((i) => i.pass || i.informational === true)

  const result = {
    lab: 'textures',
    check: 'textures',
    pass,
    backend,
    view: params.view,
    tier: params.tier,
    target: params.target,
    width,
    height,
    compression: compressionSupport(renderer),
    workerConfig: loader.workerConfig,
    targets: Object.fromEntries(reportList.map((r) => [r.id, r.target])),
    files: reportList,
    items,
    ms: Math.round(performance.now() - t0),
    memory: { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures },
  }
  const lw = window as unknown as LabWindow
  lw.__result = result
  setStatus(`${pass ? 'Готово' : 'ЕСТЬ ОШИБКИ'}: ${items.filter((i) => i.pass).length} из ${items.length}, ${result.ms} мс`, shot)
  lw.__done = true
}

/** Точка входа страницы lab/textures.html. */
export async function runTexturesLab(): Promise<void> {
  const lw = window as unknown as LabWindow
  try {
    await main()
  } catch (error) {
    lw.__error = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error)
    const el = document.getElementById('status')
    if (el) el.textContent = `Ошибка: ${lw.__error}`
  }
}
