import { describe, expect, it } from 'vitest'
import { decodeKtx2Level, encodeKtx2, psnrRgb, readKtx2Info } from '../tools/assets/lib/ktx2.mjs'

/** Плавная цветная картинка 64×32 с резкой деталью: градиенты и светлый прямоугольник. */
function testImage(width: number, height: number): Uint8Array {
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      let r = 30 + (200 * x) / (width - 1)
      let g = 40 + (160 * y) / (height - 1)
      let b = 110 + 80 * Math.sin(x / 7 + y / 5)
      if (x >= width / 2 && x < (3 * width) / 4 && y >= height / 4 && y < height / 2) {
        r = 235
        g = 235
        b = 220
      }
      rgba[o] = Math.round(r)
      rgba[o + 1] = Math.round(g)
      rgba[o + 2] = Math.round(b)
      rgba[o + 3] = 255
    }
  }
  return rgba
}

// Кодировщик Basis — WASM, на медленной машине холодный запуск занимает секунды.
const TIMEOUT = 120_000

describe('KTX2 (Basis Universal): кодирование и распаковка тем же транскодером, что у сайта', () => {
  const width = 64
  const height = 32
  const image = testImage(width, height)

  it(
    'ETC1S, sRGB: заголовок, мипы до 1×1, BasisLZ, распаковка близка к исходнику',
    async () => {
      const bytes = await encodeKtx2({ width, height, rgba: image, mode: 'etc1s', srgb: true, quality: 200, effort: 1 })
      const info = readKtx2Info(bytes)
      expect([info.width, info.height]).toEqual([width, height])
      expect(info.levelCount).toBe(7) // 64 → 1
      expect(info.vkFormat).toBe(0)
      expect(info.etc1s).toBe(true)
      expect(info.uastc).toBe(false)
      expect(info.srgb).toBe(true)
      expect(info.supercompression).toBe(1)
      const level0 = await decodeKtx2Level(bytes, 0)
      expect([level0.width, level0.height, level0.levels]).toEqual([width, height, 7])
      expect(level0.rgba.length).toBe(width * height * 4)
      expect(psnrRgb(level0.rgba, image, width, height)).toBeGreaterThan(26)
      // Север не переворачивается: верхняя строка файла — это верхняя строка картинки (там 30,40…).
      expect(level0.rgba[1]).toBeLessThan(80)
      expect(level0.rgba[((height - 1) * width + width - 1) * 4 + 1]).toBeGreaterThan(160)
      const level1 = await decodeKtx2Level(bytes, 1)
      expect([level1.width, level1.height]).toEqual([32, 16])
      const level6 = await decodeKtx2Level(bytes, 6)
      expect([level6.width, level6.height]).toEqual([1, 1])
    },
    TIMEOUT,
  )

  it(
    'UASTC, линейные данные: передаточная функция линейная, Zstandard, почти без потерь',
    async () => {
      const bytes = await encodeKtx2({ width, height, rgba: image, mode: 'uastc', srgb: false, uastcLevel: 2, zstd: true })
      const info = readKtx2Info(bytes)
      expect(info.uastc).toBe(true)
      expect(info.etc1s).toBe(false)
      expect(info.srgb).toBe(false)
      expect(info.supercompression).toBe(2)
      const level0 = await decodeKtx2Level(bytes, 0)
      expect(level0.uastc).toBe(true)
      expect(psnrRgb(level0.rgba, image, width, height)).toBeGreaterThan(36)
    },
    TIMEOUT,
  )

  it(
    'размер RGBA неверный — понятная ошибка до кодирования',
    async () => {
      await expect(encodeKtx2({ width: 4, height: 4, rgba: new Uint8Array(10) })).rejects.toThrow(/ожидалось 64 байт/)
    },
    TIMEOUT,
  )

  it('чужой файл не принимается', () => {
    expect(() => readKtx2Info(new Uint8Array(100))).toThrow(/сигнатур/)
  })
})
