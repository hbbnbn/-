/**
 * Маска воды из плиток MODIS Terra Land/Water Mask (GIBS, уровень 4: 20×10 плиток по 512 пикселей,
 * 10240×5120, равнопромежуточная проекция от −180° и 90° с.ш.).
 *
 * Плитки — палитровые PNG: индекс 1 (RGB 168,248,255, непрозрачный) — вода, индекс 0 (прозрачный) —
 * суша. В этом наборе нет Антарктиды: плитки южнее 54° ю. ш. целиком «вода». Поэтому южнее
 * заданной широты (по умолчанию 60° ю. ш.) сушей считается всё, что ярче порога на снимке BMNG
 * февраля (летом юга льда на море минимум; морской лёд тоже не вода для бликов).
 */
import { decodePng } from './png.mjs'

export const TILE = 512
export const TILE_ROWS = 10
export const TILE_COLS = 20
export const MOSAIC_W = TILE * TILE_COLS
export const MOSAIC_H = TILE * TILE_ROWS

/** Сборка мозаики из плиток. `readTile(row, col)` возвращает байты PNG. Результат: 255 вода, 0 суша. */
export function mosaicWater(readTile) {
  const out = new Uint8Array(MOSAIC_W * MOSAIC_H)
  for (let r = 0; r < TILE_ROWS; r++) {
    for (let c = 0; c < TILE_COLS; c++) {
      const t = decodePng(readTile(r, c))
      if (t.width !== TILE || t.height !== TILE) throw new Error(`watermask: плитка ${r}/${c} размером ${t.width}×${t.height}`)
      for (let y = 0; y < TILE; y++) {
        const o = (r * TILE + y) * MOSAIC_W + c * TILE
        for (let x = 0; x < TILE; x++) {
          const i = (y * TILE + x) * 4
          out[o + x] = t.data[i + 3] > 0 && t.data[i + 2] > 200 ? 255 : 0
        }
      }
    }
  }
  return out
}

/**
 * Достраивает Антарктиду: южнее `latLimit` пиксели, ярче `threshold` на карте яркости основы
 * (линейная яркость BMNG февраля в той же сетке), становятся сушей. Меняет только воду.
 * Возвращает число переведённых в сушу пикселей.
 */
export function patchAntarctica(mask, width, height, lum, { latLimit = -60, threshold = 0.2 } = {}) {
  let changed = 0
  const y0 = Math.ceil(((90 - latLimit) / 180) * height)
  for (let y = y0; y < height; y++) {
    for (let x = 0, i = y * width; x < width; x++, i++) {
      if (mask[i] === 255 && lum[i] > threshold) {
        mask[i] = 0
        changed++
      }
    }
  }
  return changed
}
