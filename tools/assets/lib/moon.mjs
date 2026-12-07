/**
 * Рельеф Луны: карта высот LOLA (CGI Moon Kit, ldem_4.tif: 1440×720, float32, километры от
 * радиуса 1737,4 км, долгота 0° в центре, строка 0 — север) → карта нормалей.
 *
 * Нормаль задана в локальной системе «восток, север, вверх» (вверх — по радиусу) и записана как
 * RGB = (n + 1)/2 · 255: R — к востоку (+долгота), G — к северу, B — вверх. Система не зависит от
 * развёртки и касательных сетки: в шейдере восток и север берутся из положения точки на шаре
 * (восток = нормированное векторное произведение оси вращения и радиуса, север = радиус × восток).
 * Для встроенного normalMap three.js надо переводить в касательное пространство самому.
 *
 * Высоты предварительно увеличиваются до размера карты бикубически (Catmull–Rom), производные —
 * центральные разности на сфере; у полюсов (|φ| > 84°) наклон плавно гасится: равнопромежуточная
 * сетка там сильно пересэмплирована, и разности по долготе превращаются в шум.
 */
import { resampleImage } from './resample.mjs'

export const MOON_RADIUS_M = 1737400

/** Нормали по высотам (км). Возвращает Uint8Array RGBA (dstW·dstH·4) и статистику наклонов. */
export function heightsToNormals(heightsKm, srcW, srcH, dstW, dstH) {
  const h = resampleImage(heightsKm, srcW, srcH, 1, dstW, dstH, { filter: 'catmull', wrapX: true, wrapY: false })
  for (let i = 0; i < h.length; i++) h[i] *= 1000
  const out = new Uint8Array(dstW * dstH * 4)
  const dLon = (2 * Math.PI) / dstW
  const dLat = Math.PI / dstH
  let sumSlope = 0
  let maxSlope = 0
  for (let y = 0; y < dstH; y++) {
    const lat = Math.PI / 2 - (y + 0.5) * dLat
    const cosLat = Math.max(Math.cos(lat), 0.05)
    const dx = 2 * MOON_RADIUS_M * cosLat * dLon
    const dy = 2 * MOON_RADIUS_M * dLat
    const latDeg = Math.abs((lat * 180) / Math.PI)
    const fade = latDeg <= 84 ? 1 : Math.max(0, 1 - (latDeg - 84) / 4) // 84°…88° → 1…0
    const yn = Math.max(0, y - 1)
    const ys = Math.min(dstH - 1, y + 1)
    for (let x = 0; x < dstW; x++) {
      const xw = (x - 1 + dstW) % dstW
      const xe = (x + 1) % dstW
      const dhE = ((h[y * dstW + xe] - h[y * dstW + xw]) / dx) * fade
      const dhN = ((h[yn * dstW + x] - h[ys * dstW + x]) / dy) * fade
      const inv = 1 / Math.sqrt(dhE * dhE + dhN * dhN + 1)
      const nx = -dhE * inv
      const ny = -dhN * inv
      const nz = inv
      const o = (y * dstW + x) * 4
      out[o] = Math.round((nx * 0.5 + 0.5) * 255)
      out[o + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      out[o + 2] = Math.round((nz * 0.5 + 0.5) * 255)
      out[o + 3] = 255
      const slope = Math.sqrt(dhE * dhE + dhN * dhN)
      sumSlope += slope
      if (slope > maxSlope) maxSlope = slope
    }
  }
  return { rgba: out, meanSlopeDeg: (Math.atan(sumSlope / (dstW * dstH)) * 180) / Math.PI, maxSlopeDeg: (Math.atan(maxSlope) * 180) / Math.PI }
}

/** Из байтов RGB-нормали (R, G, B) обратно в единичный вектор (восток, север, вверх). */
export function decodeNormal(r, g, b) {
  const x = (r / 255) * 2 - 1
  const y = (g / 255) * 2 - 1
  const z = (b / 255) * 2 - 1
  const l = Math.hypot(x, y, z) || 1
  return [x / l, y / l, z / l]
}
