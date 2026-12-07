/**
 * KTX2 (Basis Universal): кодирование в сборке и проверочная распаковка.
 *
 * Кодировщик — WASM из пакета ktx2-encoder 0.5.4 (Basis Universal, Apache-2.0). Параметры
 * выставляются прямо на BasisEncoder, потому что обёртка пакета не отдаёт sRGB-фильтрацию мипов
 * и нормали. Версия 0.5.4, а не 0.6.0: у 0.6.0 предел 12 Мпикс на исходник, а карта 8192×4096 —
 * 33,5 Мпикс.
 *
 * Сжатие:
 *   etc1s  — для цвета, огней, облаков, масок (малый размер: ≈ 0,5…1 бит на пиксель);
 *   uastc  — только где ETC1S не хватает (нормали): ≈ 4 бита на пиксель до zstd.
 * Мипы строятся кодировщиком; для цветных карт — в линейном свете (`srgb: true`).
 *
 * Проверка: `createTranscoder()` загружает транскодер Basis из three (тот же файл, что уходит на
 * сайт) и переводит любой уровень в RGBA8, чтобы в сборке считать PSNR и проверять ориентацию.
 * KTX2 в three не переворачивается: строка 0 файла — это v = 0.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const require = createRequire(import.meta.url)

let encoderModule = null
async function basisEncoderModule() {
  if (!encoderModule) {
    const { NodeBasisEncoder } = await import('ktx2-encoder')
    encoderModule = await new NodeBasisEncoder().init()
  }
  return encoderModule
}

/**
 * Кодирует RGBA8 (width·height·4 байт, строка 0 — верх) в KTX2.
 * Параметры: mode 'etc1s' | 'uastc'; srgb — цветовая карта (передаточная функция sRGB в файле и
 * фильтрация мипов в линейном свете) или данные; quality 1…255 и effort 0…6 для ETC1S;
 * uastcLevel 0…4 и rdo для UASTC; normalMap — настройки кодека для нормалей; mips — строить мипы.
 */
export async function encodeKtx2({ width, height, rgba, mode = 'etc1s', srgb = true, quality = 128, effort = 2, uastcLevel = 2, rdo = false, rdoQuality = 1, zstd = true, normalMap = false, mips = true, wrapMips = true }) {
  if (rgba.length !== width * height * 4) throw new Error(`ktx2: ожидалось ${width * height * 4} байт RGBA, получено ${rgba.length}`)
  const basis = await basisEncoderModule()
  const enc = new basis.BasisEncoder()
  try {
    enc.setDebug(false)
    enc.setComputeStats(false)
    enc.setCreateKTX2File(true)
    enc.setKTX2SRGBTransferFunc(srgb)
    enc.setPerceptual(srgb)
    enc.setMipGen(mips)
    enc.setMipSRGB(srgb)
    enc.setMipWrapping(wrapMips)
    enc.setCheckForAlpha(false)
    enc.setForceAlpha(false)
    if (normalMap) {
      enc.setNormalMap()
      enc.setMipRenormalize(true)
    }
    if (mode === 'uastc') {
      enc.setUASTC(true)
      enc.setPackUASTCFlags(uastcLevel)
      enc.setKTX2UASTCSupercompression(zstd)
      if (rdo) {
        enc.setRDOUASTC(true)
        enc.setRDOUASTCQualityScalar(rdoQuality)
      }
    } else {
      enc.setUASTC(false)
      enc.setQualityLevel(quality)
      enc.setCompressionLevel(effort)
    }
    enc.setTexType(0)
    enc.setSliceSourceImage(0, rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height, 0)
    let capacity = Math.ceil(width * height * 4 * (mips ? 4 / 3 : 1)) + 65536
    for (let attempt = 0; attempt < 3; attempt++) {
      const out = new Uint8Array(capacity)
      const n = enc.encode(out)
      if (n > 0) return out.slice(0, n)
      capacity *= 2
    }
    throw new Error('ktx2: кодировщик не выдал результата')
  } finally {
    enc.delete()
  }
}

/** Заголовок KTX2: размеры, число уровней, схема сжатия, передаточная функция в DFD. */
export function readKtx2Info(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const id = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]
  for (let i = 0; i < 12; i++) if (bytes[i] !== id[i]) throw new Error('ktx2: неверная сигнатура')
  const u32 = (o) => dv.getUint32(o, true)
  const levelCount = Math.max(1, u32(40))
  const dfdOffset = u32(48)
  // DFD: общий размер (4 байта), затем блок: слово 0 — vendor/type, слово 1 — версия/размер, слово 2 — модель, примитивы, передача, флаги.
  const colorModel = bytes[dfdOffset + 12]
  const transfer = bytes[dfdOffset + 14]
  const levels = []
  for (let i = 0; i < levelCount; i++) {
    const o = 80 + i * 24
    levels.push({ offset: Number(dv.getBigUint64(o, true)), bytes: Number(dv.getBigUint64(o + 8, true)), uncompressedBytes: Number(dv.getBigUint64(o + 16, true)) })
  }
  return {
    vkFormat: u32(12),
    width: u32(20),
    height: u32(24),
    layerCount: u32(32),
    faceCount: u32(36),
    levelCount,
    supercompression: u32(44), // 0 нет, 1 BasisLZ (ETC1S), 2 Zstandard
    colorModel, // 163 = ETC1S, 166 = UASTC
    transfer, // 1 линейная, 2 sRGB
    srgb: transfer === 2,
    etc1s: colorModel === 163,
    uastc: colorModel === 166,
    levels,
  }
}

let transcoderPromise = null

/** Загружает транскодер Basis (файл three, который уходит на сайт) для проверки в Node. */
export function createTranscoder() {
  transcoderPromise ??= (async () => {
    const dir = path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'basis')
    const file = path.join(dir, 'basis_transcoder.js')
    const code = readFileSync(file, 'utf8')
    const mod = { exports: {} }
    new Function('module', 'exports', 'require', '__filename', '__dirname', code)(mod, mod.exports, require, file, dir)
    const basis = await mod.exports({ wasmBinary: readFileSync(path.join(dir, 'basis_transcoder.wasm')) })
    basis.initializeBasis()
    return basis
  })()
  return transcoderPromise
}

/** Уровень KTX2 → RGBA8 (транскодирование в RGBA32). Возвращает { width, height, rgba, uastc, levels }. */
export async function decodeKtx2Level(bytes, level = 0) {
  const basis = await createTranscoder()
  const file = new basis.KTX2File(bytes)
  try {
    if (!file.isValid()) throw new Error('ktx2: транскодер не принял файл')
    const levels = file.getLevels()
    if (level >= levels) throw new Error(`ktx2: нет уровня ${level} (всего ${levels})`)
    const width = Math.max(1, file.getWidth() >> level)
    const height = Math.max(1, file.getHeight() >> level)
    if (!file.startTranscoding()) throw new Error('ktx2: startTranscoding не удалось')
    const RGBA32 = 13
    const size = file.getImageTranscodedSizeInBytes(level, 0, 0, RGBA32)
    const dst = new Uint8Array(size)
    if (!file.transcodeImage(dst, level, 0, 0, RGBA32, 0, -1, -1)) throw new Error('ktx2: transcodeImage не удалось')
    return { width, height, rgba: dst, uastc: file.isUASTC(), levels }
  } finally {
    file.close()
    file.delete()
  }
}

/** PSNR по трём каналам RGB, дБ (для сжатых данных с каналом A игнорируется). */
export function psnrRgb(a, b, width, height) {
  let se = 0
  const n = width * height
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const d = a[i * 4 + c] - b[i * 4 + c]
      se += d * d
    }
  }
  const mse = se / (n * 3)
  return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse)
}
