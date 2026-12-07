/**
 * Минимальный PNG: чтение (плитки маски суши и воды GIBS — палитровые 8 бит с tRNS; в общем виде
 * поддержаны все типы цвета без чересстрочной развёртки) и запись (для предпросмотров).
 */
import { deflateSync, inflateSync } from 'node:zlib'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function chunks(buf) {
  if (buf.length < 8 || !Buffer.from(buf.subarray(0, 8)).equals(SIGNATURE)) throw new Error('PNG: нет сигнатуры')
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const out = []
  let pos = 8
  while (pos + 12 <= buf.length) {
    const len = view.getUint32(pos)
    const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7])
    out.push({ type, data: buf.subarray(pos + 8, pos + 8 + len) })
    pos += 12 + len
    if (type === 'IEND') break
  }
  return out
}

/** Распаковывает PNG в RGBA 8 бит: { width, height, data: Uint8Array (w·h·4) }. */
export function decodePng(input) {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input)
  let ihdr = null
  let plte = null
  let trns = null
  const idat = []
  for (const c of chunks(buf)) {
    if (c.type === 'IHDR') ihdr = c.data
    else if (c.type === 'PLTE') plte = c.data
    else if (c.type === 'tRNS') trns = c.data
    else if (c.type === 'IDAT') idat.push(Buffer.from(c.data))
  }
  if (!ihdr) throw new Error('PNG: нет IHDR')
  const hv = new DataView(ihdr.buffer, ihdr.byteOffset, ihdr.byteLength)
  const width = hv.getUint32(0)
  const height = hv.getUint32(4)
  const depth = ihdr[8]
  const type = ihdr[9]
  if (ihdr[12] !== 0) throw new Error('PNG: чересстрочная развёртка не поддерживается')
  const samples = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]
  if (!samples) throw new Error(`PNG: тип цвета ${type} не поддерживается`)
  const bitsPerPixel = samples * depth
  const stride = Math.ceil((width * bitsPerPixel) / 8)
  const bpp = Math.max(1, bitsPerPixel >> 3)
  const raw = inflateSync(Buffer.concat(idat))
  if (raw.length < (stride + 1) * height) throw new Error('PNG: данных меньше, чем нужно')

  // Снятие фильтров построчно.
  const img = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const ft = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const dst = y * stride
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i]
      const a = i >= bpp ? img[dst + i - bpp] : 0
      const b = y > 0 ? img[dst - stride + i] : 0
      const c = i >= bpp && y > 0 ? img[dst - stride + i - bpp] : 0
      let v
      switch (ft) {
        case 0:
          v = x
          break
        case 1:
          v = x + a
          break
        case 2:
          v = x + b
          break
        case 3:
          v = x + ((a + b) >> 1)
          break
        case 4: {
          const p = a + b - c
          const pa = Math.abs(p - a)
          const pb = Math.abs(p - b)
          const pc = Math.abs(p - c)
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
          break
        }
        default:
          throw new Error(`PNG: неизвестный фильтр ${ft}`)
      }
      img[dst + i] = v & 255
    }
  }

  // Выборка значения компонента (depth 1/2/4/8/16 → 0…255 для 8 и 16 бит, индекс для палитры).
  const out = new Uint8Array(width * height * 4)
  const sampleAt = (y, px, comp) => {
    const rowOff = y * stride
    if (depth === 8) return img[rowOff + px * samples + comp]
    if (depth === 16) return img[rowOff + (px * samples + comp) * 2]
    const bit = (px * samples + comp) * depth
    const byte = img[rowOff + (bit >> 3)]
    return (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1)
  }
  const scale = depth < 8 && type !== 3 ? 255 / ((1 << depth) - 1) : 1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      if (type === 3) {
        const idx = sampleAt(y, x, 0)
        if (!plte) throw new Error('PNG: нет палитры')
        out[o] = plte[idx * 3]
        out[o + 1] = plte[idx * 3 + 1]
        out[o + 2] = plte[idx * 3 + 2]
        out[o + 3] = trns && idx < trns.length ? trns[idx] : 255
      } else if (type === 0 || type === 4) {
        const g = Math.round(sampleAt(y, x, 0) * scale)
        out[o] = out[o + 1] = out[o + 2] = g
        out[o + 3] = type === 4 ? sampleAt(y, x, 1) : 255
      } else {
        out[o] = sampleAt(y, x, 0)
        out[o + 1] = sampleAt(y, x, 1)
        out[o + 2] = sampleAt(y, x, 2)
        out[o + 3] = type === 6 ? sampleAt(y, x, 3) : 255
      }
    }
  }
  return { width, height, data: out }
}

// Таблица CRC-32.
const CRC = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC[n] = c >>> 0
}
function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'latin1')
  Buffer.from(data.buffer, data.byteOffset, data.length).copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

/** Пишет PNG из 1 (серый), 3 (RGB) или 4 (RGBA) каналов по 8 бит. Фильтр «вычитание соседа слева». */
export function encodePng(width, height, channels, data) {
  const type = { 1: 0, 3: 2, 4: 6 }[channels]
  if (type === undefined) throw new Error('PNG: каналов должно быть 1, 3 или 4')
  const stride = width * channels
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1)
    raw[o] = 1
    for (let i = 0; i < stride; i++) raw[o + 1 + i] = (data[y * stride + i] - (i >= channels ? data[y * stride + i - channels] : 0)) & 255
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = type
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', new Uint8Array(0))])
}
