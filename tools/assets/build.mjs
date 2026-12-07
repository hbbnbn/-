#!/usr/bin/env node
/**
 * Сборка данных окружения (Земля, ночь, облака, звёзды, Луна) в `public/assets/env/`.
 *
 *   npm run assets                       уровень base (идёт в git, всего до 10 МБ)
 *   npm run assets -- --tier high        base + high (8192×4096; high в git не входит)
 *   npm run assets -- --only moon,stars  только эти задания (индекс дополняется прежним)
 *   npm run assets -- --jobs 2           число параллельных заданий (по умолчанию 3 для base, 2 для high)
 *   npm run assets -- --no-fetch         не проверять и не докачивать исходники
 *   npm run assets -- --verify           только проверить файлы по index.json
 *   npm run assets -- --out каталог      писать не в public/assets/env (для сравнений)
 *
 * Исходники качает fetch.mjs в .cache/assets/ с проверкой SHA-256 (tools/assets/manifest.json).
 * Сборка детерминирована: одни и те же исходники дают байт в байт те же файлы (случайности нет,
 * времени и путей в файлах нет), поэтому повторный запуск не пачкает git.
 *
 * Что получается (каталог env/, пути в index.json):
 *   base/earth/colour_01…12.ktx2   цвет Земли по месяцам 2004, 4096×2048, sRGB, ETC1S      (E1, BMNG без рельефа)
 *   base/earth/night.ktx2          огни городов 2016, 4096×2048, sRGB (серый), ETC1S       (E3)
 *   base/earth/clouds.ktx2         прозрачность облаков 2015, 2048×1024, линейная, ETC1S   (E4 + E1 + E6)
 *   base/earth/water.ktx2          доля воды, 4096×2048, линейная, ETC1S                   (E6 + E1)
 *   base/earth/earthshine.bin      альбедо 180×90 по 12 месяцам для расчёта света от Земли
 *   base/sky/stars.bin             9096 звёзд BSC5, 10 байт на звезду (формат — в lib/stars.mjs) (S1)
 *   base/moon/colour.ktx2          цвет Луны 2048×1024, sRGB, ETC1S                        (M1)
 *   base/moon/normal.ktx2          нормали рельефа 1024×512, UASTC, система «восток-север-вверх» (M2)
 *   basis/basis_transcoder.{js,wasm}  транскодер Basis из three/examples (T1)
 *   high/earth/{colour_NN,night,clouds,water}.ktx2  то же в 8192×4096 (только с --tier high)
 *   index.json                     перечень уровней и файлов с размерами, хешами и PSNR
 *
 * Не используются до решения владельца (правило 2): GEBCO (рельеф, батиметрия) и диффузный Млечный
 * Путь SVS (Gaia) — они в manifest.json со статусом pending-owner, сюда не попадают.
 *
 * Задания идут в дочерних процессах (WASM-кодировщик Basis однопоточный и тянет до 2 ГБ на карту
 * 8192×4096). Промежуточные данные для расчёта света от Земли лежат в .cache/assets/work/.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ROOT, ensureSources, loadManifest, prettyJson, sourcePath } from './fetch.mjs'
import { CLOUD_WHITE, applyGlint, applyIceReliability, cloudAlphaRaw, estimateGlint } from './lib/clouds.mjs'
import { SRGB_TO_LINEAR, linearToSrgb8, luminance709 } from './lib/color.mjs'
import { INDEX_FORMAT, assembleIndex, verifyFiles } from './lib/index.mjs'
import { decodeJpegRows, jpegInfo } from './lib/jpeg.mjs'
import { decodeKtx2Level, encodeKtx2, psnrRgb, readKtx2Info } from './lib/ktx2.mjs'
import { heightsToNormals } from './lib/moon.mjs'
import { Resampler } from './lib/resample.mjs'
import { parseTdat, packStars, selectStars } from './lib/stars.mjs'
import { readTiff } from './lib/tiff.mjs'
import { MOSAIC_H, MOSAIC_W, mosaicWater, patchAntarctica } from './lib/watermask.mjs'
import zlib from 'node:zlib'

const SELF = fileURLToPath(import.meta.url)
const WORK = path.join(ROOT, '.cache', 'assets', 'work')

/** Размеры карт по уровням: Земля (цвет, огни, вода) и облака. */
const SPEC = {
  base: { earth: [4096, 2048], clouds: [2048, 1024] },
  high: { earth: [8192, 4096], clouds: [8192, 4096] },
}
const TIER_ORDER = ['base', 'high']

/** Параметры кодирования (измерения: docs/accuracy.md, раздел данных окружения; PSNR пишется в index.json). */
const ENC = {
  colour: { mode: 'etc1s', srgb: true, quality: 128, effort: 2, minPsnr: 30 },
  night: { mode: 'etc1s', srgb: true, quality: 192, effort: 2, minPsnr: 30 },
  clouds: { mode: 'etc1s', srgb: false, quality: 255, effort: 2, minPsnr: 22 },
  water: { mode: 'etc1s', srgb: false, quality: 128, effort: 2, minPsnr: 25 },
  moonColour: { mode: 'etc1s', srgb: true, quality: 128, effort: 2, minPsnr: 30 },
  moonNormal: { mode: 'uastc', srgb: false, uastcLevel: 2, normalMap: true, zstd: true },
}

const ALBEDO_W = 180
const ALBEDO_H = 90
const MONTHS = 12
const pad2 = (n) => String(n).padStart(2, '0')

// ---------------------------------------------------------------------------------------------
// Общие помощники

let OUT = path.join(ROOT, 'public', 'assets', 'env')

const manifest = loadManifest()
const srcByKey = new Map(manifest.sources.map((s) => [s.key, s]))
function source(key) {
  const s = srcByKey.get(key)
  if (!s) throw new Error(`нет источника ${key} в manifest.json`)
  return s
}
function readSource(key) {
  const b = fs.readFileSync(sourcePath(source(key)))
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Пишет файл в каталог результата и возвращает { path, bytes, sha256 }. */
function writeOut(rel, bytes) {
  const file = path.join(OUT, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, bytes)
  return { path: rel, bytes: bytes.length, sha256: sha256(bytes) }
}

/** Кодирует RGBA в KTX2, проверяет распаковкой (PSNR), пишет файл. */
async function writeKtx2(id, rel, { width, height, rgba }, enc, sources, log) {
  const { minPsnr, ...opts } = enc
  const t0 = Date.now()
  const bytes = await encodeKtx2({ width, height, rgba, ...opts })
  const t1 = Date.now()
  const info = readKtx2Info(bytes)
  if (info.width !== width || info.height !== height) throw new Error(`${rel}: в файле ${info.width}×${info.height}, ожидалось ${width}×${height}`)
  if (info.srgb !== !!opts.srgb) throw new Error(`${rel}: передаточная функция в файле не совпала с заказанной`)
  const dec = await decodeKtx2Level(bytes, 0)
  const psnr = Math.round(psnrRgb(rgba, dec.rgba, width, height) * 100) / 100
  if (minPsnr && psnr < minPsnr) throw new Error(`${rel}: PSNR ${psnr} дБ ниже допустимых ${minPsnr} дБ`)
  const file = writeOut(rel, bytes)
  log?.(`  ${rel}  ${width}×${height}  ${(file.bytes / 1024).toFixed(0)} КиБ  PSNR ${psnr} дБ  (кодирование ${((t1 - t0) / 1000).toFixed(1)} с)`)
  return {
    id,
    ...file,
    width,
    height,
    levels: info.levelCount,
    codec: info.uastc ? 'uastc' : 'etc1s',
    colorSpace: info.srgb ? 'srgb' : 'linear',
    psnr,
    sources,
  }
}

function packRgb(row, w, dst, j) {
  for (let x = 0, o = j * w * 4; x < w; x++, o += 4) {
    dst[o] = linearToSrgb8(row[x * 3])
    dst[o + 1] = linearToSrgb8(row[x * 3 + 1])
    dst[o + 2] = linearToSrgb8(row[x * 3 + 2])
    dst[o + 3] = 255
  }
}
function packGreySrgb(row, w, dst, j) {
  for (let x = 0, o = j * w * 4; x < w; x++, o += 4) {
    const v = linearToSrgb8(row[x])
    dst[o] = dst[o + 1] = dst[o + 2] = v
    dst[o + 3] = 255
  }
}
function packGreyData(row, w, dst, j, scale = 1) {
  for (let x = 0, o = j * w * 4; x < w; x++, o += 4) {
    const t = row[x] * scale
    const v = t <= 0 ? 0 : t >= 255 ? 255 : Math.round(t)
    dst[o] = dst[o + 1] = dst[o + 2] = v
    dst[o + 3] = 255
  }
}

/** Прогоняет строки JPEG через набор ресэмплеров. */
function streamJpeg(buf, makeSinks) {
  const { width, height, channels } = jpegInfo(buf)
  const sinks = makeSinks({ width, height, channels })
  const stride = width * channels
  decodeJpegRows(buf, (y0, rows, count) => {
    for (let y = 0; y < count; y++) {
      const row = rows.subarray(y * stride, (y + 1) * stride)
      for (const s of sinks) s.push(y0 + y, row)
    }
  })
  return { width, height, channels }
}

// ---------------------------------------------------------------------------------------------
// Задания. Каждое возвращает список записей для index.json.

/** Цвет Земли одного месяца (E1) на всех заказанных уровнях + грубое альбедо для света от Земли. */
async function jobColour(month, tiers, log) {
  const key = `E1-${pad2(month)}`
  const buf = readSource(key)
  const outs = tiers.map((tier) => {
    const [w, h] = SPEC[tier].earth
    return { tier, w, h, rgba: new Uint8Array(w * h * 4) }
  })
  const albedo = new Float32Array(ALBEDO_W * ALBEDO_H * 3)
  streamJpeg(buf, ({ width, height, channels }) => {
    if (width !== 21600 || height !== 10800 || channels !== 3) throw new Error(`${key}: неожиданный размер ${width}×${height}×${channels}`)
    const sinks = outs.map(
      (o) =>
        new Resampler({
          srcW: width, srcH: height, dstW: o.w, dstH: o.h, channels: 3, filter: 'lanczos3', lut: SRGB_TO_LINEAR,
          onRow: (j, row) => packRgb(row, o.w, o.rgba, j),
        }),
    )
    sinks.push(
      new Resampler({
        srcW: width, srcH: height, dstW: ALBEDO_W, dstH: ALBEDO_H, channels: 3, filter: 'box', lut: SRGB_TO_LINEAR,
        onRow: (j, row) => albedo.set(row, j * ALBEDO_W * 3),
      }),
    )
    return sinks
  })
  fs.mkdirSync(WORK, { recursive: true })
  fs.writeFileSync(path.join(WORK, `albedo_${pad2(month)}.f32`), Buffer.from(albedo.buffer))
  const entries = []
  for (const o of outs) {
    entries.push(await writeKtx2(`earth.colour.${o.tier}.${pad2(month)}`, `${o.tier}/earth/colour_${pad2(month)}.ktx2`, { width: o.w, height: o.h, rgba: o.rgba }, ENC.colour, [key], log))
  }
  return entries
}

/** Огни городов (E3): серый JPEG 13500×6750 → sRGB-карты. */
async function jobNight(tiers, log) {
  const buf = readSource('E3')
  const outs = tiers.map((tier) => {
    const [w, h] = SPEC[tier].earth
    return { tier, w, h, rgba: new Uint8Array(w * h * 4) }
  })
  streamJpeg(buf, ({ width, height, channels }) => {
    if (channels !== 1) throw new Error(`E3: ожидался серый JPEG, каналов ${channels}`)
    return outs.map(
      (o) =>
        new Resampler({
          srcW: width, srcH: height, dstW: o.w, dstH: o.h, channels: 1, filter: 'lanczos3', lut: SRGB_TO_LINEAR,
          onRow: (j, row) => packGreySrgb(row, o.w, o.rgba, j),
        }),
    )
  })
  const entries = []
  for (const o of outs) entries.push(await writeKtx2(`earth.night.${o.tier}`, `${o.tier}/earth/night.ktx2`, { width: o.w, height: o.h, rgba: o.rgba }, ENC.night, ['E3'], log))
  return entries
}

/** Плитки E6 → мозаика 10240×5120 (255 — вода) без правок. */
function loadWaterMosaic() {
  const e6 = source('E6')
  return mosaicWater((r, c) => fs.readFileSync(sourcePath(e6, r, c)))
}

/** Маска воды: плитки MODIS + достроенная Антарктида (по BMNG февраля) → доля воды на заказанных уровнях. */
async function jobWater(tiers, log) {
  const mosaic = loadWaterMosaic()
  const lum = new Float32Array(MOSAIC_W * MOSAIC_H)
  streamJpeg(readSource('E1-02'), ({ width, height }) => [
    new Resampler({
      srcW: width, srcH: height, dstW: MOSAIC_W, dstH: MOSAIC_H, channels: 3, filter: 'box', lut: SRGB_TO_LINEAR,
      onRow: (j, row) => {
        for (let x = 0; x < MOSAIC_W; x++) lum[j * MOSAIC_W + x] = luminance709(row[x * 3], row[x * 3 + 1], row[x * 3 + 2])
      },
    }),
  ])
  const changed = patchAntarctica(mosaic, MOSAIC_W, MOSAIC_H, lum)
  log?.(`  Антарктида: достроено ${changed} пикселей суши из ${MOSAIC_W * MOSAIC_H}`)
  const entries = []
  for (const tier of tiers) {
    const [w, h] = SPEC[tier].earth
    const rgba = new Uint8Array(w * h * 4)
    const rs = new Resampler({ srcW: MOSAIC_W, srcH: MOSAIC_H, dstW: w, dstH: h, channels: 1, filter: 'box', wrapX: true, onRow: (j, row) => packGreyData(row, w, rgba, j) })
    for (let y = 0; y < MOSAIC_H; y++) rs.push(y, mosaic.subarray(y * MOSAIC_W, (y + 1) * MOSAIC_W))
    entries.push(await writeKtx2(`earth.water.${tier}`, `${tier}/earth/water.ktx2`, { width: w, height: h, rgba }, ENC.water, ['E6', 'E1-02'], log))
  }
  return entries
}

/** Облака: VIIRS 2015 (E4) против BMNG октября (E1-10), маска воды (E6) → прозрачность. */
async function jobClouds(tiers, log) {
  const W = 10800
  const H = 5400
  const t = readTiff(fs.readFileSync(sourcePath(source('E4'))))
  if (t.width !== W || t.height !== H || t.samples !== 3 || t.bits !== 8) throw new Error(`E4: неожиданный формат ${t.width}×${t.height}×${t.samples}`)
  const viirs = t.data
  // Яркость основы (октябрь 2004), сведённая 2×2 в линейном свете до размера снимка VIIRS.
  const baseY = new Float32Array(W * H)
  streamJpeg(readSource('E1-10'), ({ width, height }) => [
    new Resampler({
      srcW: width, srcH: height, dstW: W, dstH: H, channels: 3, filter: 'box', lut: SRGB_TO_LINEAR,
      onRow: (j, row) => {
        for (let x = 0; x < W; x++) baseY[j * W + x] = luminance709(row[x * 3], row[x * 3 + 1], row[x * 3 + 2])
      },
    }),
  ])
  // Вода в сетке снимка (ближайший пиксель мозаики).
  const mosaic = loadWaterMosaic()
  const water = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) {
    const yy = Math.floor(((y + 0.5) * MOSAIC_H) / H)
    for (let x = 0; x < W; x++) water[y * W + x] = mosaic[yy * MOSAIC_W + Math.floor(((x + 0.5) * MOSAIC_W) / W)]
  }
  const { alpha, nodata } = cloudAlphaRaw({ viirs, baseY, width: W, height: H })
  const glint = estimateGlint({ alpha, baseY, water, nodata, width: W, height: H })
  const maxGlint = applyGlint(alpha, glint, water, W, H)
  applyIceReliability(alpha, baseY)
  log?.(`  блик: наибольшее вычитание ${maxGlint.toFixed(3)}`)

  // Грубая облачность для света от Земли.
  const cover = new Float32Array(ALBEDO_W * ALBEDO_H)
  const cs = new Resampler({ srcW: W, srcH: H, dstW: ALBEDO_W, dstH: ALBEDO_H, channels: 1, filter: 'box', onRow: (j, row) => cover.set(row, j * ALBEDO_W) })
  for (let y = 0; y < H; y++) cs.push(y, alpha.subarray(y * W, (y + 1) * W))
  fs.mkdirSync(WORK, { recursive: true })
  fs.writeFileSync(path.join(WORK, 'cloud_cover.f32'), Buffer.from(cover.buffer))

  const entries = []
  for (const tier of tiers) {
    const [w, h] = SPEC[tier].clouds
    const rgba = new Uint8Array(w * h * 4)
    const rs = new Resampler({ srcW: W, srcH: H, dstW: w, dstH: h, channels: 1, filter: 'lanczos3', onRow: (j, row) => packGreyData(row, w, rgba, j, 255) })
    for (let y = 0; y < H; y++) rs.push(y, alpha.subarray(y * W, (y + 1) * W))
    entries.push(await writeKtx2(`earth.clouds.${tier}`, `${tier}/earth/clouds.ktx2`, { width: w, height: h, rgba }, ENC.clouds, ['E4', 'E1-10', 'E6'], log))
  }
  return entries
}

/** Звёзды BSC5 → stars.bin. */
async function jobStars(log) {
  const text = zlib.gunzipSync(fs.readFileSync(sourcePath(source('S1')))).toString('utf8')
  const stars = selectStars(parseTdat(text))
  const bytes = packStars(stars)
  const file = writeOut('base/sky/stars.bin', bytes)
  log?.(`  base/sky/stars.bin  ${stars.length} звёзд, ${file.bytes} Б`)
  return [{ id: 'stars', ...file, count: stars.length, recordBytes: 10, magnitudeRange: [stars[0].vmag, stars[stars.length - 1].vmag], sources: ['S1'] }]
}

/** Транскодер Basis из three (T1) → basis/. */
async function jobBasis(log) {
  const dir = path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'basis')
  const entries = []
  for (const [id, name] of [['basis.js', 'basis_transcoder.js'], ['basis.wasm', 'basis_transcoder.wasm']]) {
    const file = writeOut(`basis/${name}`, new Uint8Array(fs.readFileSync(path.join(dir, name))))
    entries.push({ id, ...file, sources: ['T1'] })
    log?.(`  basis/${name}  ${file.bytes} Б`)
  }
  return entries
}

/** Луна: цвет (M1) как есть и нормали рельефа из высот LOLA (M2). */
async function jobMoon(log) {
  const entries = []
  const colourBuf = readSource('M1')
  const rgba = new Uint8Array(2048 * 1024 * 4)
  let w = 0
  let h = 0
  streamJpeg(colourBuf, ({ width, height, channels: ch }) => {
    if (width !== 2048 || height !== 1024 || ch !== 3) throw new Error(`M1: неожиданный размер ${width}×${height}×${ch}`)
    w = width
    h = height
    return [
      {
        push(y, row) {
          for (let x = 0, o = y * width * 4; x < width; x++, o += 4) {
            rgba[o] = row[x * 3]
            rgba[o + 1] = row[x * 3 + 1]
            rgba[o + 2] = row[x * 3 + 2]
            rgba[o + 3] = 255
          }
        },
      },
    ]
  })
  entries.push(await writeKtx2('moon.colour', 'base/moon/colour.ktx2', { width: w, height: h, rgba }, ENC.moonColour, ['M1'], log))
  const tif = readTiff(fs.readFileSync(sourcePath(source('M2'))))
  if (!tif.floatData || tif.width !== 1440 || tif.height !== 720) throw new Error('M2: ожидались высоты float32 1440×720')
  const nw = 1024
  const nh = 512
  const { rgba: normals, meanSlopeDeg, maxSlopeDeg } = heightsToNormals(tif.data, tif.width, tif.height, nw, nh)
  log?.(`  нормали Луны: средний наклон ${meanSlopeDeg.toFixed(2)}°, наибольший ${maxSlopeDeg.toFixed(1)}°`)
  const e = await writeKtx2('moon.normal', 'base/moon/normal.ktx2', { width: nw, height: nh, rgba: normals }, ENC.moonNormal, ['M2'], log)
  e.frame = 'east-north-up'
  e.meanSlopeDeg = Math.round(meanSlopeDeg * 100) / 100
  delete e.psnr // для нормалей PSNR по цвету ничего не говорит
  entries.push(e)
  return entries
}

/**
 * Альбедо для света от Земли: поверхность месяца (линейный свет, среднее по ячейке 2°×2° из BMNG)
 * смешана с облачностью ячейки: A = B·(1 − c) + W·c. Формат файла — в index.json (layout.earthshine).
 */
async function jobEarthshine(log) {
  const coverFile = path.join(WORK, 'cloud_cover.f32')
  if (!fs.existsSync(coverFile)) throw new Error('earthshine: нет облачности (сначала задание clouds)')
  const cb = fs.readFileSync(coverFile)
  const cover = new Float32Array(cb.buffer, cb.byteOffset, cb.byteLength / 4)
  const header = 12
  const per = ALBEDO_W * ALBEDO_H * 3
  const out = new Uint8Array(header + MONTHS * per)
  out.set([0x45, 0x53, 0x48, 0x31]) // «ESH1»
  const dv = new DataView(out.buffer)
  dv.setUint16(4, ALBEDO_W, true)
  dv.setUint16(6, ALBEDO_H, true)
  out[8] = MONTHS
  out[9] = 3
  let weighted = 0
  let wsum = 0
  let lo = 1
  let hi = 0
  for (let m = 1; m <= MONTHS; m++) {
    const f = path.join(WORK, `albedo_${pad2(m)}.f32`)
    if (!fs.existsSync(f)) throw new Error(`earthshine: нет ${path.basename(f)} (сначала задания colour)`)
    const ab = fs.readFileSync(f)
    const alb = new Float32Array(ab.buffer, ab.byteOffset, ab.byteLength / 4)
    for (let y = 0; y < ALBEDO_H; y++) {
      const lat = 90 - ((y + 0.5) * 180) / ALBEDO_H
      const wy = Math.cos((lat * Math.PI) / 180)
      for (let x = 0; x < ALBEDO_W; x++) {
        const c = cover[y * ALBEDO_W + x]
        const k = (y * ALBEDO_W + x) * 3
        const o = header + (m - 1) * per + k
        const lin = [0, 0, 0]
        for (let ch = 0; ch < 3; ch++) {
          lin[ch] = alb[k + ch] * (1 - c) + CLOUD_WHITE * c
          out[o + ch] = linearToSrgb8(lin[ch])
        }
        const Y = luminance709(lin[0], lin[1], lin[2])
        weighted += wy * Y
        wsum += wy
        if (Y < lo) lo = Y
        if (Y > hi) hi = Y
      }
    }
  }
  const file = writeOut('base/earth/earthshine.bin', out)
  const mean = Math.round((weighted / wsum) * 1000) / 1000
  log?.(`  base/earth/earthshine.bin  ${file.bytes} Б; средняя яркость альбедо (по площади, 12 месяцев) ${mean}, от ${lo.toFixed(3)} до ${hi.toFixed(3)}`)
  return [{ id: 'earth.earthshine', ...file, width: ALBEDO_W, height: ALBEDO_H, months: MONTHS, channels: 3, meanLuminance: mean, sources: ['E1', 'E4', 'E6'] }]
}

// ---------------------------------------------------------------------------------------------
// Оркестрация

function jobList(tiers) {
  const list = ['clouds']
  for (let m = 1; m <= MONTHS; m++) list.push(`colour:${pad2(m)}`)
  list.push('night', 'water', 'moon', 'stars', 'basis')
  void tiers
  return list
}

async function runJob(name, tiers, log) {
  if (name.startsWith('colour:')) return jobColour(Number(name.slice(7)), tiers, log)
  switch (name) {
    case 'clouds': return jobClouds(tiers, log)
    case 'night': return jobNight(tiers, log)
    case 'water': return jobWater(tiers, log)
    case 'moon': return jobMoon(log)
    case 'stars': return jobStars(log)
    case 'basis': return jobBasis(log)
    case 'earthshine': return jobEarthshine(log)
    default: throw new Error(`неизвестное задание ${name}`)
  }
}

/** Запускает задание в дочернем процессе; возвращает записи и вывод. */
function spawnJob(name, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--max-old-space-size=3072', SELF, '--job', name, '--tier', args.tier, '--out', OUT], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', reject)
    child.on('close', (code) => {
      const m = out.match(/^RESULT (.*)$/m)
      const log = out.replace(/^RESULT .*$/m, '').trimEnd()
      if (code !== 0 || !m) reject(new Error(`${name}: код ${code}\n${log}\n${err.trim()}`))
      else resolve({ entries: JSON.parse(m[1]), log })
    })
  })
}

async function pool(items, n, fn) {
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker))
}

function previousEntries(file) {
  if (!fs.existsSync(file)) return []
  const idx = JSON.parse(fs.readFileSync(file, 'utf8'))
  const out = []
  const idOf = (path0) => {
    const m = path0.match(/^(base|high)\/earth\/(colour)_(\d\d)\.ktx2$/)
    if (m) return `earth.${m[2]}.${m[1]}.${m[3]}`
    const e = path0.match(/^(base|high)\/earth\/(night|clouds|water)\.ktx2$/)
    if (e) return `earth.${e[2]}.${e[1]}`
    return { 'base/earth/earthshine.bin': 'earth.earthshine', 'base/sky/stars.bin': 'stars', 'base/moon/colour.ktx2': 'moon.colour', 'base/moon/normal.ktx2': 'moon.normal', 'basis/basis_transcoder.js': 'basis.js', 'basis/basis_transcoder.wasm': 'basis.wasm' }[path0]
  }
  const walk = (node) => {
    if (Array.isArray(node)) node.forEach(walk)
    else if (node && typeof node === 'object') {
      if (typeof node.path === 'string' && typeof node.sha256 === 'string') {
        const id = idOf(node.path)
        if (id) out.push({ id, ...node })
      } else for (const [k, v] of Object.entries(node)) if (k !== 'layout' && k !== 'sources') walk(v)
    }
  }
  walk(idx)
  return out
}

function parseArgs(argv) {
  const o = { tier: 'base', jobs: null, only: null, noFetch: false, verify: false, job: null, out: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--tier') o.tier = argv[++i]
    else if (a === '--jobs') o.jobs = Number(argv[++i])
    else if (a === '--only') o.only = argv[++i].split(',')
    else if (a === '--no-fetch') o.noFetch = true
    else if (a === '--verify') o.verify = true
    else if (a === '--job') o.job = argv[++i]
    else if (a === '--out') o.out = path.resolve(argv[++i])
    else throw new Error(`Неизвестный аргумент: ${a}`)
  }
  if (!TIER_ORDER.includes(o.tier)) throw new Error('--tier: base | high')
  return o
}

/** Уровни, которые надо собрать: все до заказанного включительно. */
function tiersUpTo(tier) {
  return TIER_ORDER.slice(0, TIER_ORDER.indexOf(tier) + 1)
}

/** Ключи источников, нужные заданиям (для проверки и докачки). */
function neededSources(jobs) {
  const keys = new Set()
  for (const j of jobs) {
    if (j.startsWith('colour:')) keys.add(`E1-${pad2(Number(j.slice(7)))}`)
    else if (j === 'clouds') ['E4', 'E1-10', 'E6'].forEach((k) => keys.add(k))
    else if (j === 'night') keys.add('E3')
    else if (j === 'water') ['E6', 'E1-02'].forEach((k) => keys.add(k))
    else if (j === 'moon') ['M1', 'M2'].forEach((k) => keys.add(k))
    else if (j === 'stars') keys.add('S1')
    else if (j === 'basis') keys.add('T1')
  }
  return [...keys]
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.out) OUT = o.out
  const tiers = tiersUpTo(o.tier)

  if (o.job) {
    // Дочерний процесс: одно задание, результат — строкой RESULT.
    const entries = await runJob(o.job, tiers, (s) => console.log(s))
    console.log(`RESULT ${JSON.stringify(entries)}`)
    return
  }

  const indexFile = path.join(OUT, 'index.json')
  if (o.verify) {
    const idx = JSON.parse(fs.readFileSync(indexFile, 'utf8'))
    const errors = verifyFiles(idx, OUT)
    if (errors.length > 0) {
      console.error(errors.join('\n'))
      process.exit(1)
    }
    console.log(`index.json: файлы на месте, размеры и SHA-256 совпадают (уровни: ${idx.tiers.join(', ')}; base ${idx.bytes.base} Б)`)
    return
  }

  const t0 = Date.now()
  let jobs = jobList(tiers)
  const wantEarthshine = !o.only || o.only.includes('earthshine')
  if (o.only) jobs = jobs.filter((j) => o.only.includes(j) || (j.startsWith('colour:') && o.only.includes('colour')))
  if (!o.noFetch) await ensureSources({ only: neededSources(jobs), quiet: false })

  const nJobs = o.jobs ?? Math.max(1, Math.min(os.cpus().length, o.tier === 'high' ? 2 : 3))
  console.log(`Сборка окружения: уровни ${tiers.join(' + ')}, заданий ${jobs.length}, параллельно ${nJobs}`)
  const entries = new Map()
  const failures = []
  await pool(jobs, nJobs, async (name) => {
    const s = Date.now()
    try {
      const r = await spawnJob(name, { tier: o.tier })
      for (const e of r.entries) entries.set(e.id, e)
      console.log(`✓ ${name.padEnd(10)} ${((Date.now() - s) / 1000).toFixed(1).padStart(6)} с\n${r.log}`)
    } catch (e) {
      failures.push(name)
      console.error(`✗ ${name}: ${e.message}`)
    }
  })
  if (failures.length > 0) {
    console.error(`Не удались задания: ${failures.join(', ')}`)
    process.exit(1)
  }
  if (wantEarthshine) {
    const s = Date.now()
    const r = await spawnJob('earthshine', { tier: o.tier })
    for (const e of r.entries) entries.set(e.id, e)
    console.log(`✓ ${'earthshine'.padEnd(10)} ${((Date.now() - s) / 1000).toFixed(1).padStart(6)} с\n${r.log}`)
  }

  // Индекс: свежие записи + прежние для заданий, которые в этот раз не запускались.
  for (const e of previousEntries(indexFile)) if (!entries.has(e.id)) entries.set(e.id, e)
  const used = [...new Set([...entries.values()].flatMap((e) => e.sources ?? []))]
  const srcList = manifest.sources
    .filter((s) => used.includes(s.key) || used.includes(s.id))
    .map((s) => ({ key: s.key, sha256: s.sha256, bytes: s.bytes }))
  const index = assembleIndex([...entries.values()], { tiers, sources: srcList })
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(indexFile, prettyJson(index) + '\n')
  const errors = verifyFiles(JSON.parse(fs.readFileSync(indexFile, 'utf8')), OUT)
  if (errors.length > 0) {
    console.error(errors.join('\n'))
    process.exit(1)
  }
  console.log(`\nindex.json (${INDEX_FORMAT}): уровни ${tiers.join(', ')}; ` + tiers.map((t) => `${t} ${(index.bytes[t] / 1048576).toFixed(2)} МиБ (${index.bytes[t]} Б)`).join(', ') + `; ${((Date.now() - t0) / 1000).toFixed(0)} с`)
  console.log(`SHA-256 index.json: ${sha256(fs.readFileSync(indexFile))}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.stack : e)
    process.exit(1)
  })
}
