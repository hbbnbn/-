/**
 * Чтение TIFF, нужное конвейеру: полосы (strips), без сжатия или LZW с предсказателем 2, 8 бит на
 * компонент (снимок VIIRS 2015) или float32 без сжатия (высоты Луны LOLA). Плитки, BigTIFF,
 * 16 бит и разделённые плоскости не поддерживаются — исходники NASA, с которыми работает
 * конвейер, ими не пользуются; в таких случаях читатель сообщает об ошибке.
 */

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 }

/** Раскрывает LZW в варианте TIFF (старшие биты вперёд, смена длины кода на одну запись раньше). */
export function lzwDecode(input, expectedLength) {
  const out = new Uint8Array(expectedLength)
  const prefix = new Int32Array(4096)
  const suffix = new Uint8Array(4096)
  const first = new Uint8Array(4096)
  const length = new Uint16Array(4096)
  for (let i = 0; i < 256; i++) {
    suffix[i] = i
    first[i] = i
    length[i] = 1
    prefix[i] = -1
  }
  let next = 258
  let codeLen = 9
  let bitBuf = 0
  let bitCnt = 0
  let pos = 0
  let prev = -1
  let o = 0
  const emit = (code) => {
    const len = length[code]
    if (o + len > out.length) throw new Error('TIFF: LZW выдал больше данных, чем ожидалось')
    let w = o + len - 1
    let c = code
    while (c >= 0 && w >= o) {
      out[w--] = suffix[c]
      c = prefix[c]
    }
    o += len
  }
  for (;;) {
    while (bitCnt < codeLen) {
      if (pos >= input.length) return out.subarray(0, o) // обрыв потока: отдаём, что есть
      bitBuf = ((bitBuf << 8) | input[pos++]) >>> 0
      bitCnt += 8
      if (bitCnt > 24) break
    }
    if (bitCnt < codeLen) return out.subarray(0, o)
    const code = (bitBuf >>> (bitCnt - codeLen)) & ((1 << codeLen) - 1)
    bitCnt -= codeLen
    bitBuf &= (1 << bitCnt) - 1
    if (code === 257) break
    if (code === 256) {
      next = 258
      codeLen = 9
      prev = -1
      continue
    }
    if (prev === -1) {
      if (code > 255) throw new Error('TIFF: LZW: после очистки ожидался одиночный байт')
      emit(code)
      prev = code
      continue
    }
    if (code < next) {
      if (next < 4096) {
        prefix[next] = prev
        suffix[next] = first[code]
        first[next] = first[prev]
        length[next] = length[prev] + 1
        next++
      }
      emit(code)
    } else if (code === next && next < 4096) {
      prefix[next] = prev
      suffix[next] = first[prev]
      first[next] = first[prev]
      length[next] = length[prev] + 1
      next++
      emit(code)
    } else {
      throw new Error('TIFF: LZW: неверный код')
    }
    if (next === 511) codeLen = 10
    else if (next === 1023) codeLen = 11
    else if (next === 2047) codeLen = 12
    prev = code
  }
  return out.subarray(0, o)
}

/**
 * Разбирает TIFF. Возвращает { width, height, samples, bits, floatData, data, tags }, где `data` —
 * Uint8Array (8 бит, значения подряд по пикселям) или Float32Array (float32), размер
 * width·height·samples.
 */
export function readTiff(input) {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input)
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const order = String.fromCharCode(buf[0], buf[1])
  const le = order === 'II'
  if (!le && order !== 'MM') throw new Error('TIFF: неверный порядок байтов')
  const magic = dv.getUint16(2, le)
  if (magic !== 42) throw new Error(`TIFF: магическое число ${magic} (BigTIFF не поддерживается)`)
  let ifd = dv.getUint32(4, le)
  const tags = {}
  const count = dv.getUint16(ifd, le)
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12
    const tag = dv.getUint16(e, le)
    const type = dv.getUint16(e + 2, le)
    const n = dv.getUint32(e + 4, le)
    const size = (TYPE_SIZE[type] ?? 1) * n
    const at = size <= 4 ? e + 8 : dv.getUint32(e + 8, le)
    const values = []
    if (type === 3 || type === 4 || type === 1) {
      for (let k = 0; k < n; k++) {
        values.push(type === 3 ? dv.getUint16(at + k * 2, le) : type === 4 ? dv.getUint32(at + k * 4, le) : buf[at + k])
      }
    } else if (type === 12 && n <= 8) {
      for (let k = 0; k < n; k++) values.push(dv.getFloat64(at + k * 8, le))
    }
    tags[tag] = values
  }
  ifd = 0
  const one = (tag, dflt) => (tags[tag] && tags[tag].length > 0 ? tags[tag][0] : dflt)
  const width = one(256)
  const height = one(257)
  const samples = one(277, 1)
  const bitsList = tags[258] ?? [8]
  const bits = bitsList[0]
  const compression = one(259, 1)
  const predictor = one(317, 1)
  const planar = one(284, 1)
  const sampleFormat = one(339, 1)
  const rowsPerStrip = Math.min(one(278, height), height)
  if (tags[324]) throw new Error('TIFF: плитки не поддерживаются')
  if (planar !== 1) throw new Error('TIFF: разделённые плоскости не поддерживаются')
  if (!bitsList.every((b) => b === bits)) throw new Error('TIFF: разная разрядность компонентов')
  const floatData = sampleFormat === 3 && bits === 32
  if (!(bits === 8 || floatData)) throw new Error(`TIFF: ${bits} бит (формат ${sampleFormat}) не поддерживается`)
  if (compression !== 1 && compression !== 5) throw new Error(`TIFF: сжатие ${compression} не поддерживается`)
  const offsets = tags[273]
  const counts = tags[279]
  if (!offsets || !counts) throw new Error('TIFF: нет описания полос')
  const bytesPerSample = bits >> 3
  const rowBytes = width * samples * bytesPerSample
  const raw = new Uint8Array(rowBytes * height)
  for (let s = 0; s < offsets.length; s++) {
    const y0 = s * rowsPerStrip
    const rows = Math.min(rowsPerStrip, height - y0)
    if (rows <= 0) break
    const strip = buf.subarray(offsets[s], offsets[s] + counts[s])
    const want = rows * rowBytes
    let decoded = compression === 5 ? lzwDecode(strip, want) : strip.subarray(0, want)
    if (decoded.length < want) throw new Error(`TIFF: полоса ${s} короче ожидаемого (${decoded.length} < ${want})`)
    if (predictor === 2) {
      if (bits !== 8) throw new Error('TIFF: предсказатель 2 поддержан только для 8 бит')
      if (decoded.buffer === buf.buffer) decoded = Uint8Array.from(decoded)
      for (let r = 0; r < rows; r++) {
        const base = r * rowBytes
        for (let i = samples; i < rowBytes; i++) decoded[base + i] = (decoded[base + i] + decoded[base + i - samples]) & 255
      }
    }
    raw.set(decoded.subarray(0, want), y0 * rowBytes)
  }
  if (!floatData) return { width, height, samples, bits, floatData, data: raw, tags }
  const data = new Float32Array(width * height * samples)
  const rv = new DataView(raw.buffer)
  for (let i = 0; i < data.length; i++) data[i] = rv.getFloat32(i * 4, le)
  return { width, height, samples, bits, floatData, data, tags }
}
