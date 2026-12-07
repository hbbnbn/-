/**
 * Потоковый декодер базового (последовательного, Хаффман, 8 бит) JPEG.
 *
 * Зачем свой: BMNG — это 21600×10800, 233 млн пикселей. Декодер jpeg-js держит все блоки коэффициентов
 * в памяти и тратит на такой снимок 5,3 ГБ и 27 с. Здесь изображение отдаётся полосами по одной
 * строке MCU (8–16 строк пикселей), и памяти нужно на одну полосу. Прогрессивный JPEG, арифметическое
 * кодирование и 12 бит не поддерживаются: исходные снимки NASA, с которыми работает конвейер, —
 * базовые (проверено по маркеру SOF0).
 *
 * Выход полосы: 3 канала RGB (YCbCr переводится, если у файла нет метки Adobe «transform = 0») или
 * 1 канал яркости. Цветность при субдискретизации повторяется (без интерполяции): после уменьшения
 * картинки в 2–5 раз разницы нет.
 *
 *   decodeJpegRows(buffer, (y0, rows, count) => {...})   полосы подряд сверху вниз;
 *                                                         `rows` переиспользуется между вызовами
 *   decodeJpeg(buffer) → { width, height, channels, data }  целиком (для небольших снимков)
 */

const ZIGZAG = new Uint8Array([
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
])

const FAST_BITS = 9

/** Таблица Хаффмана: быстрый поиск по первым 9 битам и медленный путь для длинных кодов. */
function buildHuffman(counts, symbols) {
  const fast = new Uint16Array(1 << FAST_BITS)
  const maxcode = new Int32Array(18).fill(-1)
  const valoff = new Int32Array(18)
  let code = 0
  let k = 0
  for (let len = 1; len <= 16; len++) {
    const n = counts[len - 1]
    valoff[len] = k - code
    for (let i = 0; i < n; i++, k++, code++) {
      if (len <= FAST_BITS) {
        const first = code << (FAST_BITS - len)
        const span = 1 << (FAST_BITS - len)
        for (let j = 0; j < span; j++) fast[first + j] = (len << 8) | symbols[k]
      }
    }
    maxcode[len] = n > 0 ? code - 1 : -1
    code <<= 1
  }
  return { fast, maxcode, valoff, symbols: Uint8Array.from(symbols) }
}

function parseHeaders(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('JPEG: нет маркера SOI')
  const qt = []
  const dc = []
  const ac = []
  let frame = null
  let restartInterval = 0
  let adobeTransform = -1
  let p = 2
  while (p < buf.length) {
    if (buf[p] !== 0xff) {
      p++
      continue
    }
    let m = buf[p + 1]
    while (m === 0xff) m = buf[++p + 1]
    p += 2
    if (m === 0xd8 || m === 0x01 || m === 0x00 || (m >= 0xd0 && m <= 0xd7)) continue
    if (m === 0xd9) break
    const len = (buf[p] << 8) | buf[p + 1]
    const end = p + len
    if (m === 0xdb) {
      let q = p + 2
      while (q < end) {
        const pq = buf[q] >> 4
        const tq = buf[q] & 15
        q++
        const t = new Int32Array(64)
        for (let i = 0; i < 64; i++) {
          t[ZIGZAG[i]] = pq ? (buf[q] << 8) | buf[q + 1] : buf[q]
          q += pq ? 2 : 1
        }
        qt[tq] = t
      }
    } else if (m === 0xc4) {
      let q = p + 2
      while (q < end) {
        const tc = buf[q] >> 4
        const th = buf[q] & 15
        q++
        const counts = buf.subarray(q, q + 16)
        q += 16
        const total = counts.reduce((s, v) => s + v, 0)
        const table = buildHuffman(counts, buf.subarray(q, q + total))
        q += total
        ;(tc === 0 ? dc : ac)[th] = table
      }
    } else if (m === 0xc0 || m === 0xc1) {
      const precision = buf[p + 2]
      if (precision !== 8) throw new Error(`JPEG: точность ${precision} бит не поддерживается`)
      const height = (buf[p + 3] << 8) | buf[p + 4]
      const width = (buf[p + 5] << 8) | buf[p + 6]
      const nc = buf[p + 7]
      const comps = []
      for (let i = 0; i < nc; i++) {
        const o = p + 8 + i * 3
        comps.push({ id: buf[o], h: buf[o + 1] >> 4, v: buf[o + 1] & 15, tq: buf[o + 2] })
      }
      frame = { width, height, comps }
    } else if (m >= 0xc2 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      throw new Error(`JPEG: кадр типа SOF${m - 0xc0} не поддерживается (нужен базовый SOF0)`)
    } else if (m === 0xdd) {
      restartInterval = (buf[p + 2] << 8) | buf[p + 3]
    } else if (m === 0xee && buf[p + 2] === 0x41 && buf[p + 3] === 0x64 && buf[p + 4] === 0x6f && buf[p + 5] === 0x62 && buf[p + 6] === 0x65) {
      adobeTransform = buf[p + 13]
    } else if (m === 0xda) {
      if (!frame) throw new Error('JPEG: SOS раньше SOF')
      const ns = buf[p + 2]
      if (ns !== frame.comps.length) throw new Error('JPEG: поддержан только один сканирующий проход со всеми компонентами')
      const scan = []
      for (let i = 0; i < ns; i++) {
        const id = buf[p + 3 + i * 2]
        const comp = frame.comps.find((c) => c.id === id)
        if (!comp) throw new Error('JPEG: неизвестный компонент в SOS')
        scan.push({ comp, dc: buf[p + 4 + i * 2] >> 4, ac: buf[p + 4 + i * 2] & 15 })
      }
      return { frame, qt, dc, ac, restartInterval, adobeTransform, scan, dataStart: end }
    }
    p = end
  }
  throw new Error('JPEG: не найден проход SOS')
}

// Целочисленное ОДКП (jidctint, 8×8): константы в формате с 12 двоичными разрядами.
const F_0_5411 = 2217
const F_M1_8477 = -7568
const F_0_7653 = 3135
const F_1_1758 = 4816
const F_0_2986 = 1223
const F_2_0531 = 8410
const F_3_0727 = 12586
const F_1_5013 = 6149
const F_M0_8999 = -3685
const F_M2_5629 = -10497
const F_M1_9615 = -8034
const F_M0_3901 = -1597

const ws = new Int32Array(64)

/** Обратное ДКП блока из `blk` (коэффициенты с учётом квантования, в естественном порядке) в `out`. */
function idct8x8(blk, out, outPos, stride) {
  for (let i = 0; i < 8; i++) {
    const s0 = blk[i]
    const s1 = blk[i + 8]
    const s2 = blk[i + 16]
    const s3 = blk[i + 24]
    const s4 = blk[i + 32]
    const s5 = blk[i + 40]
    const s6 = blk[i + 48]
    const s7 = blk[i + 56]
    if (s1 === 0 && s2 === 0 && s3 === 0 && s4 === 0 && s5 === 0 && s6 === 0 && s7 === 0) {
      const d = s0 * 4
      ws[i] = ws[i + 8] = ws[i + 16] = ws[i + 24] = ws[i + 32] = ws[i + 40] = ws[i + 48] = ws[i + 56] = d
      continue
    }
    let p1 = (s2 + s6) * F_0_5411
    let t2 = p1 + s6 * F_M1_8477
    let t3 = p1 + s2 * F_0_7653
    let t0 = (s0 + s4) * 4096
    let t1 = (s0 - s4) * 4096
    let x0 = t0 + t3
    const x3 = t0 - t3
    const x1 = t1 + t2
    const x2 = t1 - t2
    t0 = s7
    t1 = s5
    t2 = s3
    t3 = s1
    let p3 = t0 + t2
    let p4 = t1 + t3
    p1 = t0 + t3
    let p2 = t1 + t2
    const p5 = (p3 + p4) * F_1_1758
    t0 *= F_0_2986
    t1 *= F_2_0531
    t2 *= F_3_0727
    t3 *= F_1_5013
    p1 = p5 + p1 * F_M0_8999
    p2 = p5 + p2 * F_M2_5629
    p3 *= F_M1_9615
    p4 *= F_M0_3901
    t3 += p1 + p4
    t2 += p2 + p3
    t1 += p2 + p4
    t0 += p1 + p3
    x0 += 512
    ws[i] = (x0 + t3) >> 10
    ws[i + 56] = (x0 - t3) >> 10
    ws[i + 8] = (x1 + 512 + t2) >> 10
    ws[i + 48] = (x1 + 512 - t2) >> 10
    ws[i + 16] = (x2 + 512 + t1) >> 10
    ws[i + 40] = (x2 + 512 - t1) >> 10
    ws[i + 24] = (x3 + 512 + t0) >> 10
    ws[i + 32] = (x3 + 512 - t0) >> 10
  }
  for (let r = 0; r < 8; r++) {
    const b = r * 8
    const s0 = ws[b]
    const s1 = ws[b + 1]
    const s2 = ws[b + 2]
    const s3 = ws[b + 3]
    const s4 = ws[b + 4]
    const s5 = ws[b + 5]
    const s6 = ws[b + 6]
    const s7 = ws[b + 7]
    let p1 = (s2 + s6) * F_0_5411
    let t2 = p1 + s6 * F_M1_8477
    let t3 = p1 + s2 * F_0_7653
    let t0 = (s0 + s4) * 4096
    let t1 = (s0 - s4) * 4096
    const bias = 65536 + (128 << 17)
    const x0 = t0 + t3 + bias
    const x3 = t0 - t3 + bias
    const x1 = t1 + t2 + bias
    const x2 = t1 - t2 + bias
    t0 = s7
    t1 = s5
    t2 = s3
    t3 = s1
    let p3 = t0 + t2
    let p4 = t1 + t3
    p1 = t0 + t3
    let p2 = t1 + t2
    const p5 = (p3 + p4) * F_1_1758
    t0 *= F_0_2986
    t1 *= F_2_0531
    t2 *= F_3_0727
    t3 *= F_1_5013
    p1 = p5 + p1 * F_M0_8999
    p2 = p5 + p2 * F_M2_5629
    p3 *= F_M1_9615
    p4 *= F_M0_3901
    t3 += p1 + p4
    t2 += p2 + p3
    t1 += p2 + p4
    t0 += p1 + p3
    const o = outPos + r * stride
    out[o] = (x0 + t3) >> 17
    out[o + 7] = (x0 - t3) >> 17
    out[o + 1] = (x1 + t2) >> 17
    out[o + 6] = (x1 - t2) >> 17
    out[o + 2] = (x2 + t1) >> 17
    out[o + 5] = (x2 - t1) >> 17
    out[o + 3] = (x3 + t0) >> 17
    out[o + 4] = (x3 - t0) >> 17
  }
}

// Таблицы перевода YCbCr → RGB (как в libjpeg, 16 двоичных разрядов).
const CR_R = new Int32Array(256)
const CB_B = new Int32Array(256)
const CR_G = new Int32Array(256)
const CB_G = new Int32Array(256)
for (let i = 0; i < 256; i++) {
  const x = i - 128
  CR_R[i] = Math.round(1.402 * x)
  CB_B[i] = Math.round(1.772 * x)
  CR_G[i] = -Math.round(0.714136 * x * 65536)
  CB_G[i] = -Math.round(0.344136 * x * 65536) + 32768
}

/**
 * Декодирует JPEG полосами сверху вниз. `onRows(y0, rows, count)`: `rows` — Uint8ClampedArray
 * размером `count × width × channels`, переиспользуется между вызовами.
 * Возвращает { width, height, channels }.
 */
export function decodeJpegRows(buf, onRows) {
  const { frame, qt, dc, ac, restartInterval, adobeTransform, scan, dataStart } = parseHeaders(buf)
  const { width, height } = frame
  const nc = frame.comps.length
  if (nc !== 1 && nc !== 3) throw new Error(`JPEG: ${nc} компонентов не поддерживается`)
  const single = nc === 1
  const hMax = single ? 1 : Math.max(...frame.comps.map((c) => c.h))
  const vMax = single ? 1 : Math.max(...frame.comps.map((c) => c.v))
  const mcuW = 8 * hMax
  const mcuH = 8 * vMax
  const mcusPerLine = Math.ceil(width / mcuW)
  const mcuRows = Math.ceil(height / mcuH)

  const planes = scan.map((s) => {
    const h = single ? 1 : s.comp.h
    const v = single ? 1 : s.comp.v
    const stride = mcusPerLine * h * 8
    return { h, v, stride, data: new Uint8ClampedArray(stride * v * 8), q: qt[s.comp.tq], dcT: dc[s.dc], acT: ac[s.ac], pred: 0 }
  })
  for (const pl of planes) if (!pl.q || !pl.dcT || !pl.acT) throw new Error('JPEG: не хватает таблиц')

  // Отображение x выходного пикселя на столбец плоскости компонента (повтор цветности).
  const xmaps = planes.map((pl) => {
    const m = new Int32Array(width)
    for (let x = 0; x < width; x++) m[x] = Math.floor((x * pl.h) / hMax)
    return m
  })
  const ymaps = planes.map((pl) => {
    const m = new Int32Array(mcuH)
    for (let y = 0; y < mcuH; y++) m[y] = Math.floor((y * pl.v) / vMax)
    return m
  })

  const rowsOut = new Uint8ClampedArray(mcuH * width * nc)
  const rgbDirect = nc === 3 && adobeTransform === 0

  // Битовый поток.
  let pos = dataStart
  let bitBuf = 0
  let bitCnt = 0
  let marker = false
  const fill = () => {
    while (bitCnt <= 24) {
      let b = 0
      if (!marker && pos < buf.length) {
        b = buf[pos++]
        if (b === 0xff) {
          const b2 = buf[pos]
          if (b2 === 0) pos++
          else {
            marker = true
            pos--
            b = 0
          }
        }
      }
      bitBuf = (bitBuf << 8) | b
      bitCnt += 8
    }
  }
  const huff = (h) => {
    if (bitCnt < 16) fill()
    const f = h.fast[(bitBuf >>> (bitCnt - FAST_BITS)) & ((1 << FAST_BITS) - 1)]
    if (f !== 0) {
      bitCnt -= f >> 8
      return f & 255
    }
    const v16 = (bitBuf >>> (bitCnt - 16)) & 0xffff
    for (let l = FAST_BITS + 1; l <= 16; l++) {
      const code = v16 >>> (16 - l)
      if (code <= h.maxcode[l]) {
        bitCnt -= l
        return h.symbols[h.valoff[l] + code]
      }
    }
    throw new Error('JPEG: неверный код Хаффмана (повреждённый файл)')
  }
  const receiveExtend = (n) => {
    if (bitCnt < n) fill()
    bitCnt -= n
    const v = (bitBuf >>> bitCnt) & ((1 << n) - 1)
    return v < 1 << (n - 1) ? v - (1 << n) + 1 : v
  }

  const blk = new Int32Array(64)
  const decodeBlock = (pl, outPos) => {
    const t = huff(pl.dcT)
    if (t > 11) throw new Error('JPEG: неверная категория DC')
    pl.pred += t === 0 ? 0 : receiveExtend(t)
    const q = pl.q
    blk[0] = pl.pred * q[0]
    let k = 1
    let dcOnly = true
    while (k < 64) {
      const rs = huff(pl.acT)
      const s = rs & 15
      const r = rs >> 4
      if (s === 0) {
        if (rs !== 0xf0) break
        k += 16
        continue
      }
      k += r
      if (k > 63) throw new Error('JPEG: выход за блок (повреждённый файл)')
      const zz = ZIGZAG[k++]
      blk[zz] = receiveExtend(s) * q[zz]
      dcOnly = false
    }
    const stride = pl.stride
    if (dcOnly) {
      const v = ((blk[0] + 4) >> 3) + 128
      const c = v < 0 ? 0 : v > 255 ? 255 : v
      const d = pl.data
      for (let r = 0; r < 8; r++) {
        const o = outPos + r * stride
        d[o] = d[o + 1] = d[o + 2] = d[o + 3] = d[o + 4] = d[o + 5] = d[o + 6] = d[o + 7] = c
      }
    } else {
      idct8x8(blk, pl.data, outPos, stride)
      blk.fill(0)
    }
    blk[0] = 0
  }
  let mcuCount = 0
  for (let my = 0; my < mcuRows; my++) {
    for (let mx = 0; mx < mcusPerLine; mx++) {
      if (restartInterval > 0 && mcuCount > 0 && mcuCount % restartInterval === 0) {
        bitCnt = 0
        bitBuf = 0
        while (pos + 1 < buf.length && !(buf[pos] === 0xff && buf[pos + 1] >= 0xd0 && buf[pos + 1] <= 0xd7)) pos++
        pos += 2
        marker = false
        for (const pl of planes) pl.pred = 0
      }
      mcuCount++
      for (const pl of planes) {
        for (let by = 0; by < pl.v; by++) {
          for (let bx = 0; bx < pl.h; bx++) {
            decodeBlock(pl, (by * 8) * pl.stride + (mx * pl.h + bx) * 8)
          }
        }
      }
    }
    // Полоса готова: перевод в RGB / яркость с повтором цветности.
    const y0 = my * mcuH
    const count = Math.min(mcuH, height - y0)
    if (single) {
      const pl = planes[0]
      for (let y = 0; y < count; y++) rowsOut.set(pl.data.subarray(y * pl.stride, y * pl.stride + width), y * width)
    } else {
      const [p0, p1, p2] = planes
      const [xm0, xm1, xm2] = xmaps
      const [ym0, ym1, ym2] = ymaps
      for (let y = 0; y < count; y++) {
        const r0 = ym0[y] * p0.stride
        const r1 = ym1[y] * p1.stride
        const r2 = ym2[y] * p2.stride
        let o = y * width * 3
        if (rgbDirect) {
          for (let x = 0; x < width; x++, o += 3) {
            rowsOut[o] = p0.data[r0 + xm0[x]]
            rowsOut[o + 1] = p1.data[r1 + xm1[x]]
            rowsOut[o + 2] = p2.data[r2 + xm2[x]]
          }
        } else {
          for (let x = 0; x < width; x++, o += 3) {
            const Y = p0.data[r0 + xm0[x]]
            const cb = p1.data[r1 + xm1[x]]
            const cr = p2.data[r2 + xm2[x]]
            rowsOut[o] = Y + CR_R[cr]
            rowsOut[o + 1] = Y + ((CB_G[cb] + CR_G[cr]) >> 16)
            rowsOut[o + 2] = Y + CB_B[cb]
          }
        }
      }
    }
    onRows(y0, rowsOut, count)
  }
  return { width, height, channels: single ? 1 : 3 }
}

/** Размеры и число каналов без декодирования: { width, height, channels }. */
export function jpegInfo(buf) {
  const { frame } = parseHeaders(buf)
  return { width: frame.width, height: frame.height, channels: frame.comps.length === 1 ? 1 : 3 }
}

/** Целиком: { width, height, channels, data: Uint8Array }. */
export function decodeJpeg(buf) {
  const probe = parseHeaders(buf).frame
  const channels = probe.comps.length === 1 ? 1 : 3
  const data = new Uint8Array(probe.width * probe.height * channels)
  const info = decodeJpegRows(buf, (y0, rows, count) => {
    data.set(rows.subarray(0, count * probe.width * channels), y0 * probe.width * channels)
  })
  return { width: info.width, height: info.height, channels, data }
}
