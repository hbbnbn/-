import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { applyGlint, applyIceReliability, cloudAlphaRaw, estimateGlint, CLOUD_WHITE, ICE_RELIABLE_BELOW, ICE_UNRELIABLE_ABOVE } from '../tools/assets/lib/clouds.mjs'
import { SRGB_TO_LINEAR, linearToSrgb8, linearToSrgbUnit, luminance709, srgbUnitToLinear, unitToByte } from '../tools/assets/lib/color.mjs'
import { INDEX_FORMAT, INDEX_VERSION, LAYOUT_NOTES, assembleIndex, collectFiles, sha256File, sumBytes, verifyFiles } from '../tools/assets/lib/index.mjs'
import { decodeJpeg, jpegInfo } from '../tools/assets/lib/jpeg.mjs'
import { decodeNormal, heightsToNormals } from '../tools/assets/lib/moon.mjs'
import { decodePng, encodePng } from '../tools/assets/lib/png.mjs'
import { Resampler, axisPlan, resampleImage } from '../tools/assets/lib/resample.mjs'
import { lzwDecode, readTiff } from '../tools/assets/lib/tiff.mjs'
import { MOSAIC_H, MOSAIC_W, TILE, mosaicWater, patchAntarctica } from '../tools/assets/lib/watermask.mjs'

describe('цвет: sRGB и линейный свет', () => {
  it('таблица: 0 → 0, 255 → 1, 128 → 0,2158, возрастает', () => {
    expect(SRGB_TO_LINEAR[0]).toBe(0)
    expect(SRGB_TO_LINEAR[255]).toBeCloseTo(1, 6)
    expect(SRGB_TO_LINEAR[128]).toBeCloseTo(0.21586, 4)
    for (let i = 1; i < 256; i++) expect(SRGB_TO_LINEAR[i] ?? 0).toBeGreaterThan(SRGB_TO_LINEAR[i - 1] ?? 0)
  })

  it('кодирование по таблице порогов возвращает исходный код для всех 256 значений', () => {
    for (let i = 0; i < 256; i++) expect(linearToSrgb8(SRGB_TO_LINEAR[i] ?? 0)).toBe(i)
  })

  it('обрезает вне диапазона и на NaN, не убывает', () => {
    expect(linearToSrgb8(-1)).toBe(0)
    expect(linearToSrgb8(Number.NaN)).toBe(0)
    expect(linearToSrgb8(2)).toBe(255)
    let previous = 0
    for (let x = 0; x <= 1; x += 0.001) {
      const code = linearToSrgb8(x)
      expect(code).toBeGreaterThanOrEqual(previous)
      previous = code
    }
  })

  it('непрерывные функции взаимно обратны; половина линейного света — код 188', () => {
    for (const x of [0, 0.001, 0.01, 0.2, 0.5, 0.9, 1]) expect(srgbUnitToLinear(linearToSrgbUnit(x))).toBeCloseTo(x, 9)
    expect(linearToSrgb8(0.5)).toBe(188)
  })

  it('данные без передаточной функции: 0…1 → 0…255 с округлением', () => {
    expect(unitToByte(0)).toBe(0)
    expect(unitToByte(1)).toBe(255)
    expect(unitToByte(0.5)).toBe(128)
    expect(unitToByte(-3)).toBe(0)
    expect(unitToByte(Number.NaN)).toBe(0)
    expect(luminance709(1, 1, 1)).toBeCloseTo(1, 12)
  })
})

describe('изменение размера: линейный свет, замыкание по долготе', () => {
  it('планы осей: веса дают единицу, индексы в пределах', () => {
    for (const filter of ['lanczos3', 'box', 'catmull', 'triangle'] as const) {
      for (const [src, dst] of [
        [64, 16],
        [16, 64],
        [10, 7],
      ] as const) {
        for (const wrap of [true, false]) {
          const plan = axisPlan(src, dst, filter, wrap)
          for (let j = 0; j < dst; j++) {
            let sum = 0
            for (let t = plan.offsets[j] ?? 0; t < (plan.offsets[j + 1] ?? 0); t++) {
              sum += plan.w[t] ?? 0
              expect(plan.idx[t]).toBeGreaterThanOrEqual(0)
              expect(plan.idx[t]).toBeLessThan(src)
            }
            expect(sum).toBeCloseTo(1, 5)
          }
        }
      }
    }
  })

  it('постоянное изображение остаётся постоянным', () => {
    const src = new Float32Array(16 * 8).fill(0.37)
    const out = resampleImage(src, 16, 8, 1, 8, 4, { filter: 'lanczos3' })
    for (const v of out) expect(v).toBeCloseTo(0.37, 5)
  })

  it('шахматка 0/255 в sRGB при вдвое меньшем размере даёт линейные 0,5, то есть код 188', () => {
    const w = 8
    const h = 8
    const src = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) src[y * w + x] = (x + y) % 2 === 0 ? 255 : 0
    const out = resampleImage(src, w, h, 1, 4, 4, { filter: 'box', wrapX: false, lut: SRGB_TO_LINEAR })
    for (const v of out) {
      expect(v).toBeCloseTo(0.5, 5)
      expect(linearToSrgb8(v)).toBe(188)
    }
  })

  it('по долготе изображение замкнуто: яркий пиксель в столбце 0 влияет на последний столбец результата', () => {
    const src = new Float32Array(8)
    src[0] = 1
    const wrapped = resampleImage(src, 8, 1, 1, 4, 1, { filter: 'triangle', wrapX: true })
    const clamped = resampleImage(src, 8, 1, 1, 4, 1, { filter: 'triangle', wrapX: false })
    expect(wrapped[3]).toBeGreaterThan(0.05)
    expect(clamped[3]).toBe(0)
    // Для сравнения: слева от шва влияние есть в обоих режимах.
    expect(wrapped[0]).toBeGreaterThan(0.2)
  })

  it('строки принимаются только по порядку', () => {
    const rs = new Resampler({ srcW: 4, srcH: 4, dstW: 2, dstH: 2, channels: 1, filter: 'box', onRow: () => {} })
    rs.push(0, new Float32Array(4))
    expect(() => rs.push(2, new Float32Array(4))).toThrow(/по порядку/)
  })

  it('потоковый результат равен целому: те же числа при подаче по строкам и сразу', () => {
    const w = 12
    const h = 9
    const src = new Float32Array(w * h * 3)
    for (let i = 0; i < src.length; i++) src[i] = ((i * 2654435761) % 1000) / 1000
    const whole = resampleImage(src, w, h, 3, 5, 4, { filter: 'lanczos3' })
    const rows = new Float32Array(5 * 4 * 3)
    const rs = new Resampler({ srcW: w, srcH: h, dstW: 5, dstH: 4, channels: 3, filter: 'lanczos3', onRow: (j, row) => rows.set(row, j * 5 * 3) })
    for (let y = 0; y < h; y++) rs.push(y, src.subarray(y * w * 3, (y + 1) * w * 3))
    expect(Array.from(rows)).toEqual(Array.from(whole))
  })
})

describe('PNG', () => {
  it('запись и чтение: серый, RGB и RGBA', () => {
    const gray = encodePng(3, 2, 1, Uint8Array.from([0, 50, 100, 150, 200, 255]))
    const g = decodePng(gray)
    expect([g.width, g.height]).toEqual([3, 2])
    expect(Array.from(g.data.subarray(0, 8))).toEqual([0, 0, 0, 255, 50, 50, 50, 255])
    const rgb = encodePng(2, 1, 3, Uint8Array.from([10, 20, 30, 40, 50, 60]))
    expect(Array.from(decodePng(rgb).data)).toEqual([10, 20, 30, 255, 40, 50, 60, 255])
    const rgba = encodePng(2, 1, 4, Uint8Array.from([10, 20, 30, 128, 40, 50, 60, 0]))
    expect(Array.from(decodePng(rgba).data)).toEqual([10, 20, 30, 128, 40, 50, 60, 0])
  })

  it('палитровый PNG с tRNS (как плитки маски воды GIBS): индекс 0 прозрачный, индекс 1 непрозрачный', () => {
    const png = paletteTile(4, 2, (x) => (x % 2 === 0 ? 0 : 1))
    const t = decodePng(png)
    expect(Array.from(t.data.subarray(0, 8))).toEqual([0, 0, 0, 0, 168, 248, 255, 255].map((v, i) => (i < 3 ? t.data[i] ?? v : v)))
    expect(t.data[3]).toBe(0)
    expect(Array.from(t.data.subarray(4, 8))).toEqual([168, 248, 255, 255])
  })

  it('плохая сигнатура — ошибка', () => {
    expect(() => decodePng(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toThrow(/сигнатур/)
  })
})

describe('маска воды MODIS', () => {
  it('мозаика 10240×5120 из 200 плиток: вода только там, где плитка непрозрачная', () => {
    const land = paletteTile(TILE, TILE, () => 0)
    const water = paletteTile(TILE, TILE, () => 1)
    const mask = mosaicWater((r, c) => (r === 0 && c === 0 ? water : land))
    expect(mask.length).toBe(MOSAIC_W * MOSAIC_H)
    expect([MOSAIC_W, MOSAIC_H]).toEqual([10240, 5120])
    expect(mask[0]).toBe(255)
    expect(mask[(TILE - 1) * MOSAIC_W + TILE - 1]).toBe(255)
    expect(mask[TILE]).toBe(0)
    expect(mask[TILE * MOSAIC_W]).toBe(0)
    expect(mask[MOSAIC_W * MOSAIC_H - 1]).toBe(0)
  })

  it('плитка не того размера — ошибка', () => {
    const small = paletteTile(8, 8, () => 0)
    expect(() => mosaicWater(() => small)).toThrow(/размером/)
  })

  it('Антарктида достраивается только южнее −60° и только там, где основа ярче порога', () => {
    const w = 4
    const h = 18 // 10° на строку
    const mask = new Uint8Array(w * h).fill(255)
    const lum = new Float32Array(w * h).fill(0.9)
    lum[(h - 1) * w + 1] = 0.05 // тёмный пиксель у самого полюса остаётся водой
    const changed = patchAntarctica(mask, w, h, lum, { latLimit: -60, threshold: 0.2 })
    // Строки с 15 по 17 лежат южнее −60° (широта центра −65°, −75°, −85°), в каждой 4 пикселя без одного тёмного.
    expect(changed).toBe(3 * w - 1)
    expect(mask[14 * w]).toBe(255)
    expect(mask[15 * w]).toBe(0)
    expect(mask[(h - 1) * w + 1]).toBe(255)
    expect(patchAntarctica(mask, w, h, lum)).toBe(0)
  })
})

describe('облака: прозрачность из снимка VIIRS и основы BMNG', () => {
  const rgb = (r: number, g: number, b: number): number[] => [r, g, b]

  it('снимок равен основе — прозрачность 0; облако яркости W над тёмной землёй — около 1', () => {
    const yb = SRGB_TO_LINEAR[40] ?? 0
    const cloud = linearToSrgb8(CLOUD_WHITE)
    const viirs = Uint8Array.from([...rgb(40, 40, 40), ...rgb(cloud, cloud, cloud)])
    const { alpha, nodata } = cloudAlphaRaw({ viirs, baseY: Float32Array.from([luminance709(yb, yb, yb), luminance709(yb, yb, yb)]), width: 2, height: 1 })
    expect(alpha[0]).toBeCloseTo(0, 5)
    expect(alpha[1]).toBeGreaterThan(0.99)
    expect(Array.from(nodata)).toEqual([0, 0])
  })

  it('чёрные пиксели — нет данных (полярная ночь), цветные — не облако', () => {
    const viirs = Uint8Array.from([...rgb(0, 0, 0), ...rgb(255, 0, 0), ...rgb(220, 200, 200)])
    const { alpha, nodata } = cloudAlphaRaw({ viirs, baseY: new Float32Array(3).fill(0.02), width: 3, height: 1 })
    expect(Array.from(nodata)).toEqual([1, 0, 0])
    expect(alpha[0]).toBe(0)
    expect(alpha[1]).toBe(0)
    // Лёгкая окраска (насыщенность 0,09) ослабляет, но не убирает облако.
    expect(alpha[2]).toBeGreaterThan(0.4)
    expect(alpha[2]).toBeLessThan(0.9)
  })

  it('над льдом прозрачность гасится: ниже 0,45 без изменений, выше 0,72 — ноль, посередине — линейно', () => {
    expect(ICE_RELIABLE_BELOW).toBe(0.45)
    expect(ICE_UNRELIABLE_ABOVE).toBe(0.72)
    const alpha = Float32Array.from([0.8, 0.8, 0.8, 0.8])
    applyIceReliability(alpha, Float32Array.from([0.3, 0.45, (0.45 + 0.72) / 2, 0.9]))
    expect(alpha[0]).toBeCloseTo(0.8, 6)
    expect(alpha[1]).toBeCloseTo(0.8, 6)
    expect(alpha[2]).toBeCloseTo(0.4, 6)
    expect(alpha[3]).toBe(0)
  })

  it('блик: ровное поле (хоть нулевое, хоть полупрозрачное) блика не даёт', () => {
    const width = 360
    const height = 180
    const n = width * height
    const water = new Uint8Array(n).fill(255)
    const nodata = new Uint8Array(n)
    const baseY = new Float32Array(n).fill(0.03)
    for (const level of [0, 0.5]) {
      const alpha = new Float32Array(n).fill(level)
      const g = estimateGlint({ alpha, baseY, water, nodata, width, height, rows: 36, cols: 72 })
      expect([g.rows, g.cols]).toEqual([36, 72])
      expect(g.glint.length).toBe(36 * 72)
      expect(Math.max(...g.glint)).toBe(0)
    }
  })

  it('вычитание блика: a′ = (a − G)/(1 − G) над водой, суша не меняется, возвращается наибольшее G', () => {
    const width = 8
    const height = 4
    const glint = { glint: new Float32Array(4 * 8).fill(0.2), rows: 4, cols: 8 }
    const alpha = new Float32Array(width * height).fill(0.6)
    const water = new Uint8Array(width * height).fill(255)
    water[0] = 0
    const maxG = applyGlint(alpha, glint, water, width, height)
    expect(maxG).toBeCloseTo(0.2, 6)
    expect(alpha[0]).toBeCloseTo(0.6, 6)
    expect(alpha[1]).toBeCloseTo(0.5, 6)
  })
})

describe('Луна: нормали из высот', () => {
  it('плоское поле: нормаль вверх, RGB = (128, 128, 255)', () => {
    const { rgba, meanSlopeDeg, maxSlopeDeg } = heightsToNormals(new Float32Array(32 * 16), 32, 16, 32, 16)
    for (let i = 0; i < 32 * 16; i++) expect(Array.from(rgba.subarray(i * 4, i * 4 + 4))).toEqual([128, 128, 255, 255])
    expect(meanSlopeDeg).toBe(0)
    expect(maxSlopeDeg).toBe(0)
    const n = decodeNormal(128, 128, 255)
    expect(n[2]).toBeGreaterThan(0.9999)
    expect(Math.hypot(...n)).toBeCloseTo(1, 12)
  })

  it('бугор на экваторе: на западном склоне нормаль смотрит на запад, на северном — на север (строка 0 — север)', () => {
    const w = 64
    const h = 32
    const heights = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x - 32) / 4
        const dy = (y - 16) / 4
        heights[y * w + x] = 150 * Math.exp(-(dx * dx + dy * dy))
      }
    }
    const { rgba, maxSlopeDeg } = heightsToNormals(heights, w, h, w, h)
    const at = (x: number, y: number): [number, number, number] => decodeNormal(rgba[(y * w + x) * 4] ?? 0, rgba[(y * w + x) * 4 + 1] ?? 0, rgba[(y * w + x) * 4 + 2] ?? 0)
    const west = at(29, 16)
    const east = at(35, 16)
    const north = at(32, 13)
    const south = at(32, 19)
    expect(west[0]).toBeLessThan(-0.1)
    expect(east[0]).toBeGreaterThan(0.1)
    expect(north[1]).toBeGreaterThan(0.1)
    expect(south[1]).toBeLessThan(-0.1)
    // Бугор симметричен: восток и запад отличаются только знаком.
    expect(east[0] + west[0]).toBeCloseTo(0, 1)
    expect(maxSlopeDeg).toBeGreaterThan(10)
  })
})

describe('TIFF', () => {
  it('LZW из примера спецификации TIFF 6.0: 7 7 7 8 8 7 7 6 6', () => {
    const packed = packCodes([256, 7, 258, 8, 8, 258, 6, 6, 257], 9)
    expect(Array.from(lzwDecode(packed, 9))).toEqual([7, 7, 7, 8, 8, 7, 7, 6, 6])
  })

  it('8 бит без сжатия', () => {
    const t = readTiff(buildTiff({ width: 3, height: 2, data: Uint8Array.from([1, 2, 3, 4, 5, 6]) }))
    expect([t.width, t.height, t.samples, t.bits, t.floatData]).toEqual([3, 2, 1, 8, false])
    expect(Array.from(t.data)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('8 бит, LZW и предсказатель 2 (разности по строке)', () => {
    // Строка 9 пикселей: 7 7 7 8 8 7 7 6 6; с предсказателем в файле лежат разности.
    const pixels = [7, 7, 7, 8, 8, 7, 7, 6, 6]
    const diffs = pixels.map((v, i) => (i === 0 ? v : (v - (pixels[i - 1] ?? 0) + 256) & 255))
    const compressed = packCodes([256, ...diffs, 257], 9)
    const t = readTiff(buildTiff({ width: 9, height: 1, data: compressed, compression: 5, predictor: 2 }))
    expect(Array.from(t.data)).toEqual(pixels)
  })

  it('float32: значения читаются как есть', () => {
    const floats = new Float32Array([-1.5, 0, 2.25, 1737.4])
    const t = readTiff(buildTiff({ width: 2, height: 2, bits: 32, sampleFormat: 3, data: new Uint8Array(floats.buffer) }))
    expect(t.floatData).toBe(true)
    expect(Array.from(t.data as Float32Array)).toEqual([-1.5, 0, 2.25, Math.fround(1737.4)])
  })

  it('неподдерживаемое (16 бит) — понятная ошибка', () => {
    expect(() => readTiff(buildTiff({ width: 1, height: 1, bits: 16, data: new Uint8Array(2) }))).toThrow(/не поддерживается/)
  })
})

describe('JPEG (базовый, потоковый декодер сборки)', () => {
  const W = 40
  const H = 24
  /** Те же формулы, по которым PIL рисовал картинку перед сжатием (качество 95). */
  const analytic = (x: number, y: number): [number, number, number] => [Math.trunc(40 + (180 * x) / (W - 1)), Math.trunc(30 + (150 * y) / (H - 1)), Math.trunc(120 + 90 * Math.sin(x / 9 + y / 11))]
  const error = (data: Uint8Array, channels: 1 | 3): { mean: number; max: number } => {
    let sum = 0
    let max = 0
    let n = 0
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const a = analytic(x, y)
        for (let c = 0; c < channels; c++) {
          const expected = channels === 1 ? Math.round((299 * a[0] + 587 * a[1] + 114 * a[2]) / 1000) : a[c] ?? 0
          const e = Math.abs((data[(y * W + x) * channels + c] ?? 0) - expected)
          sum += e
          max = Math.max(max, e)
          n++
        }
      }
    }
    return { mean: sum / n, max }
  }

  it('4:4:4: ошибка против исходной картинки в пределах сжатия качества 95', () => {
    const jpeg = Buffer.from(JPEG_444, 'base64')
    expect(jpegInfo(jpeg)).toEqual({ width: W, height: H, channels: 3 })
    const d = decodeJpeg(jpeg)
    const e = error(d.data, 3)
    expect(e.mean).toBeLessThan(1.5)
    expect(e.max).toBeLessThanOrEqual(8)
  })

  it('4:2:0: цветность повторяется (без сглаживания), средняя ошибка мала', () => {
    const d = decodeJpeg(Buffer.from(JPEG_420, 'base64'))
    expect([d.width, d.height, d.channels]).toEqual([W, H, 3])
    expect(error(d.data, 3).mean).toBeLessThan(4)
  })

  it('серый: одна компонента, ошибка до 2 кодов', () => {
    const d = decodeJpeg(Buffer.from(JPEG_GRAY, 'base64'))
    expect(d.channels).toBe(1)
    expect(error(d.data, 1).max).toBeLessThanOrEqual(2)
  })

  it('обрезанный или чужой файл — ошибка, а не мусор', () => {
    expect(() => decodeJpeg(Buffer.from('not a jpeg'))).toThrow()
  })
})

describe('index.json: сборка, перечень файлов, проверка', () => {
  const entry = (id: string, tier: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id, tier, path: `${tier}/${id}.bin`, bytes: 10, sha256: 'a'.repeat(64), ...extra })
  const entries: Record<string, unknown>[] = []
  for (const tier of ['base', 'high']) {
    for (let m = 1; m <= 12; m++) entries.push(entry(`earth.colour.${tier}.${String(m).padStart(2, '0')}`, tier, { width: 4096, height: 2048 }))
    for (const k of ['night', 'clouds', 'water']) entries.push(entry(`earth.${k}.${tier}`, tier))
  }
  for (const id of ['earth.earthshine', 'stars', 'moon.colour', 'moon.normal', 'basis.js', 'basis.wasm']) entries.push(entry(id, 'base'))

  it('структура: уровни, 12 месяцев, служебные поля убраны, суммы по уровням', () => {
    const index = assembleIndex(entries as never, { tiers: ['base'], sources: [{ key: 'E1-01', sha256: 'b'.repeat(64), bytes: 1 }] })
    expect(index.format).toBe(INDEX_FORMAT)
    expect(index.version).toBe(INDEX_VERSION)
    expect(index.tiers).toEqual(['base'])
    expect(index.layout).toBe(LAYOUT_NOTES)
    expect(index.earth.months).toBe(12)
    expect(Object.keys(index.earth.tiers)).toEqual(['base'])
    expect(index.earth.tiers.base?.colour).toHaveLength(12)
    expect(index.earth.tiers.base?.width).toBe(4096)
    expect(JSON.stringify(index)).not.toContain('"id"')
    expect(JSON.stringify(index)).not.toContain('"tier"')
    // base: 12 + 3 файлов уровня и 6 общих, по 10 байт.
    expect(index.bytes.base).toBe((12 + 3 + 6) * 10)
    expect(collectFiles(index)).toHaveLength(21)
    expect(sumBytes(index, 'high')).toBe(0)
  })

  it('оба уровня: файлы high считаются отдельно', () => {
    const index = assembleIndex(entries as never, { tiers: ['base', 'high'], sources: [] })
    expect(index.tiers).toEqual(['base', 'high'])
    expect(sumBytes(index, 'base')).toBe((12 + 3 + 6) * 10)
    expect(sumBytes(index, 'high')).toBe((12 + 3) * 10)
    expect(collectFiles(index).filter((f) => f.tier === 'high')).toHaveLength(15)
  })

  it('нет нужной записи — ошибка с именем', () => {
    expect(() => assembleIndex(entries.filter((e) => e.id !== 'stars') as never, { tiers: ['base'], sources: [] })).toThrow(/stars/)
  })

  it('проверка файлов: совпадение, неверный хеш, неверный размер, нет файла, дубликат', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salyut7-index-'))
    try {
      fs.writeFileSync(path.join(dir, 'a.bin'), 'hello')
      fs.writeFileSync(path.join(dir, 'b.bin'), 'world!')
      const sha = (s: string): string => sha256File(path.join(dir, s))
      const good = { path: 'a.bin', bytes: 5, sha256: sha('a.bin') }
      expect(verifyFiles({ files: [good] }, dir)).toEqual([])
      expect(verifyFiles({ files: [{ ...good, sha256: 'f'.repeat(64) }] }, dir)[0]).toMatch(/SHA-256/)
      expect(verifyFiles({ files: [{ ...good, bytes: 6 }] }, dir)[0]).toMatch(/размер 5 вместо 6/)
      expect(verifyFiles({ files: [{ path: 'c.bin', bytes: 1, sha256: 'a'.repeat(64) }] }, dir)[0]).toMatch(/файла нет/)
      expect(verifyFiles({ files: [good, good] }, dir)[0]).toMatch(/дважды/)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('SHA-256 файла совпадает с независимым расчётом', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salyut7-sha-'))
    try {
      const file = path.join(dir, 'x')
      fs.writeFileSync(file, 'abc')
      expect(sha256File(file)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

// ---------------------------------------------------------------------------------------------
// Построители тестовых файлов

function crcChunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(body) >>> 0)
  return Buffer.concat([length, body, crc])
}

/** Палитровый PNG: индекс 0 — прозрачный (tRNS), индекс 1 — (168, 248, 255) непрозрачный, как в плитках GIBS. */
function paletteTile(width: number, height: number, index: (x: number, y: number) => number): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 3
  const raw = Buffer.alloc(height * (width + 1))
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw[y * (width + 1) + 1 + x] = index(x, y)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    crcChunk('IHDR', header),
    crcChunk('PLTE', Uint8Array.from([0, 0, 0, 168, 248, 255])),
    crcChunk('tRNS', Uint8Array.from([0, 255])),
    crcChunk('IDAT', zlib.deflateSync(raw)),
    crcChunk('IEND', new Uint8Array(0)),
  ])
}

/** Упаковка кодов LZW старшими битами вперёд (длина кода одна на все коды). */
function packCodes(codes: number[], bits: number): Uint8Array {
  const out: number[] = []
  let acc = 0
  let count = 0
  for (const code of codes) {
    acc = (acc << bits) | code
    count += bits
    while (count >= 8) {
      out.push((acc >> (count - 8)) & 255)
      count -= 8
    }
    acc &= (1 << count) - 1
  }
  if (count > 0) out.push((acc << (8 - count)) & 255)
  return Uint8Array.from(out)
}

interface TiffSpec {
  width: number
  height: number
  bits?: number
  sampleFormat?: number
  compression?: number
  predictor?: number
  data: Uint8Array
}

/** TIFF с одной полосой: данные сразу после заголовка, затем каталог (little-endian). */
function buildTiff({ width, height, bits = 8, sampleFormat = 1, compression = 1, predictor = 1, data }: TiffSpec): Uint8Array {
  const entries: [number, number, number][] = [
    [256, 4, width],
    [257, 4, height],
    [258, 3, bits],
    [259, 3, compression],
    [262, 3, 1],
    [273, 4, 8],
    [277, 3, 1],
    [278, 4, height],
    [279, 4, data.length],
  ]
  if (predictor !== 1) entries.push([317, 3, predictor])
  if (sampleFormat !== 1) entries.push([339, 3, sampleFormat])
  entries.sort((a, b) => a[0] - b[0])
  const ifd = 8 + data.length + (data.length % 2)
  const out = new Uint8Array(ifd + 2 + entries.length * 12 + 4)
  const dv = new DataView(out.buffer)
  out.set([0x49, 0x49])
  dv.setUint16(2, 42, true)
  dv.setUint32(4, ifd, true)
  out.set(data, 8)
  dv.setUint16(ifd, entries.length, true)
  entries.forEach(([tag, type, value], i) => {
    const o = ifd + 2 + i * 12
    dv.setUint16(o, tag, true)
    dv.setUint16(o + 2, type, true)
    dv.setUint32(o + 4, 1, true)
    if (type === 3) dv.setUint16(o + 8, value, true)
    else dv.setUint32(o + 8, value, true)
  })
  return out
}

// JPEG 40×24, качество 95 (PIL), плавный градиент: 4:4:4, 4:2:0 и серый.
const JPEG_444 =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAAYACgDAREAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD4N8LfC0IFP2b9K/vPJcPGjBM+ewGettanc6P8OhGoAg/SvosRmsMNS3P0DKc4u1qbtr4GCKMQ/pX5JxVxhGjCS5j9VyTNG2tS5D4Jzj9z+lfyvxlxs5OSUj9hyPM9FqaWneADIw/cfpX86Z1xHPE1HqfrmTZtZLU09E+HAjVcwfpX+sLx8MNS3P8AEzK85ba1Ois/AoRR+5/SvzniXiyNGD94/UclzW9tS7F4K6Yh/Sv5e4z431klI/YMjzPbUv2PgMyMP3P6V/M/EHFE8RUfvH6/k2bcqWp0+gfDUyMv7j9K+NpYqeJqn6dlmdqKWpfsfAXlqP3H6V/qjn/E8MPTfvH+J2TZrdrUvw+CT0EP6V/M/GfG9uZcx+vZHme2pdtPAjOwHkfpX8u8TcWyrza5j9hyXNbJanRaJ8N3kdf9HP5V+byx88TV3P1HK86UUtTvvCvwrLFT9l9O1fa5DhXVmmz77AZ9a2p//9k='
const JPEG_420 =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAAYACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD4N8LfC0IFP2b9K7nR/h0I1AEH6V6donw4EarmD9K6Kz8ChFH7n9K/uTFcSYTh7Lb81rI+S4W4ylVnH3jyy18DBFGIf0q5D4Jzj9z+leqReCumIf0q/Y+AzIw/c/pX8UeLXjLKrOdKnU/E/q7gjiiyi3I8u07wAZGH7j9KK940D4amRl/cfpRX8mV+IMZmFV1rvU/pbK+M4wwiXMX7HwF5aj9x+lX4fBJ6CH9KKK/sLxb4nzehQnGE7I/w14JzHFNx1Ltp4EZ2A8j9K6LRPhu8jr/o5/Kiiv8APrPs3x+NzJ+1lfU/rbhLM8XGEbSO+8K/CssVP2X07UUUV+jZBhKM8vTaP23BZzj1QXvH/9k='
const JPEG_GRAY =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/wAALCAAYACgBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APg3wt8LQgU/Zv0rudH+HQjUAQfpW7a+BgijEP6Vch8E5x+5/StLTvABkYfuP0rT0T4cCNVzB+ldFZ+BQij9z+lXYvBXTEP6VfsfAZkYfuf0rp9A+GpkZf3H6VfsfAXlqP3H6Vfh8EnoIf0q7aeBGdgPI/Sui0T4bvI6/wCjn8q77wr8KyxU/ZfTtX//2Q=='
