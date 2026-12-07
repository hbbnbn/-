import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { ROOT, loadManifest, sourcePath } from '../tools/assets/fetch.mjs'
import {
  DEFAULT_BV,
  MAG_MAX,
  MAG_MIN,
  STAR_RECORD_BYTES,
  blackbodyLinearRgb,
  bvToLinearRgb,
  bvToTeff,
  decodeMagnitude,
  directionJ2000,
  encodeMagnitude,
  packStars,
  parseTdat,
  selectStars,
  unpackStars,
} from '../tools/assets/lib/stars.mjs'

const STARS_BIN = path.join(ROOT, 'public', 'assets', 'env', 'base', 'sky', 'stars.bin')

/** Маленькая таблица в формате HEASARC .tdat: поля и данные через «|». */
function tdat(rows: string[][]): string {
  const fields = ['name', 'hr', 'ra', 'dec', 'vmag', 'bv_color', 'spect_type']
  return ['<HEADER>', '#', `line[1] = ${fields.join(' ')}`, '#', '<DATA>', ...rows.map((r) => `${r.join('|')}|`), '<END>'].join('\n')
}

describe('звёзды: разбор таблицы BSC5', () => {
  const text = tdat([
    ['Alp CMa', '2491', '101.287', '-16.716', '-1.46', '0.00', 'A1V'],
    ['Alp Ori', '2061', '88.793', '7.407', '0.50', '1.85', 'M2Iab'],
    ['', '5', '10.0', '20.0', '5.5', '', 'K0'],
    ['Nova', '9', '', '', '', '', ''],
  ])

  it('читает поля по заголовку и пропускает пустые значения как NaN', () => {
    const rows = parseTdat(text)
    expect(rows).toHaveLength(4)
    expect(rows[0]).toMatchObject({ hr: 2491, ra: 101.287, dec: -16.716, vmag: -1.46, bv: 0, spect: 'A1V' })
    expect(rows[2]?.bv).toBeNaN()
    expect(rows[3]?.ra).toBeNaN()
  })

  it('без нужного поля или границ данных ругается', () => {
    expect(() => parseTdat('<DATA>\n<END>')).toThrow(/line\[1\]/)
    expect(() => parseTdat('line[1] = name hr ra dec vmag\n<DATA>\n<END>')).toThrow(/bv_color/)
    expect(() => parseTdat('line[1] = name hr ra dec vmag bv_color\nX')).toThrow(/DATA/)
  })

  it('оставляет настоящие звёзды и сортирует по блеску, затем по номеру HR', () => {
    const rows = selectStars(parseTdat(text))
    expect(rows.map((r) => r.hr)).toEqual([2491, 2061, 5])
    const tie = selectStars([
      { hr: 9, name: '', ra: 0, dec: 0, vmag: 3, bv: 0, spect: '' },
      { hr: 3, name: '', ra: 0, dec: 0, vmag: 3, bv: 0, spect: '' },
    ])
    expect(tie.map((r) => r.hr)).toEqual([3, 9])
  })
})

describe('звёзды: цвет по B−V', () => {
  it('температура по Ballesteros: Солнце 5778 К, Вега около 10 000 К, Бетельгейзе около 3300 К', () => {
    expect(bvToTeff(0.65)).toBeCloseTo(5778, -1)
    expect(bvToTeff(0)).toBeGreaterThan(9900)
    expect(bvToTeff(0)).toBeLessThan(10300)
    expect(bvToTeff(1.85)).toBeGreaterThan(3200)
    expect(bvToTeff(1.85)).toBeLessThan(3500)
  })

  it('наибольший канал равен 1, синие звёзды синие, красные красные', () => {
    for (const bv of [-0.3, 0, 0.3, 0.65, 1, 1.4, 1.85, 2]) {
      const rgb = bvToLinearRgb(bv)
      expect(Math.max(...rgb)).toBeCloseTo(1, 12)
      expect(Math.min(...rgb)).toBeGreaterThan(0)
    }
    const blue = bvToLinearRgb(-0.3)
    expect(blue[2]).toBe(1)
    expect(blue[0]).toBeLessThan(0.5)
    const red = bvToLinearRgb(1.85)
    expect(red[0]).toBe(1)
    expect(red[2]).toBeLessThan(0.3)
  })

  it('Солнце слегка жёлтое: красный наибольший, синий около 0,8 (линейный sRGB, D65)', () => {
    const [r, g, b] = bvToLinearRgb(0.65)
    expect(r).toBe(1)
    expect(g).toBeGreaterThan(0.85)
    expect(g).toBeLessThan(0.91)
    expect(b).toBeGreaterThan(0.78)
    expect(b).toBeLessThan(0.86)
  })

  it('с ростом B−V отношение красного к синему растёт монотонно', () => {
    let previous = 0
    for (let bv = -0.4; bv <= 2.0001; bv += 0.1) {
      const [r, , b] = bvToLinearRgb(bv)
      const ratio = r / b
      expect(ratio).toBeGreaterThan(previous)
      previous = ratio
    }
  })

  it('без B−V берётся солнечное 0,65, выход за 0,4…2,0 обрезается', () => {
    expect(DEFAULT_BV).toBe(0.65)
    expect(bvToLinearRgb(Number.NaN)).toEqual(bvToLinearRgb(0.65))
    expect(bvToLinearRgb(5)).toEqual(bvToLinearRgb(2))
    expect(bvToLinearRgb(-5)).toEqual(bvToLinearRgb(-0.4))
  })

  it('чёрное тело 6500 К близко к белому (D65)', () => {
    const [r, g, b] = blackbodyLinearRgb(6500)
    expect(Math.max(r, g, b)).toBeCloseTo(1, 12)
    expect(Math.min(r, g, b)).toBeGreaterThan(0.93)
  })
})

describe('звёзды: звёздная величина', () => {
  it('границы диапазона −2…8 дают 0 и 255, вне диапазона обрезается', () => {
    expect(MAG_MIN).toBe(-2)
    expect(MAG_MAX).toBe(8)
    expect(encodeMagnitude(-2)).toBe(0)
    expect(encodeMagnitude(8)).toBe(255)
    expect(encodeMagnitude(-10)).toBe(0)
    expect(encodeMagnitude(12)).toBe(255)
  })

  it('кодирование и обратное чтение расходятся не больше чем на полшага (0,0196)', () => {
    const half = (MAG_MAX - MAG_MIN) / 255 / 2
    let worst = 0
    for (let v = MAG_MIN; v <= MAG_MAX; v += 0.0137) worst = Math.max(worst, Math.abs(decodeMagnitude(encodeMagnitude(v)) - v))
    expect(worst).toBeLessThanOrEqual(half + 1e-12)
    expect(Math.abs(decodeMagnitude(encodeMagnitude(-1.46)) + 1.46)).toBeLessThan(0.02)
  })

  it('обратное чтение возрастает с байтом', () => {
    for (let b = 1; b < 256; b++) expect(decodeMagnitude(b)).toBeGreaterThan(decodeMagnitude(b - 1))
  })
})

describe('звёзды: направление и упаковка', () => {
  it('направление J2000: оси и склонение с правильным знаком', () => {
    expect(directionJ2000(0, 0)).toEqual([1, 0, 0])
    const [x, y] = directionJ2000(90, 0)
    expect(x).toBeCloseTo(0, 12)
    expect(y).toBeCloseTo(1, 12)
    expect(directionJ2000(0, 90)[2]).toBeCloseTo(1, 12)
    // Сириус: южное склонение даёт отрицательный z (в файле takram такие звёзды сдвинуты к северу).
    const [sx, sy, sz] = directionJ2000(101.287, -16.716)
    expect(sz).toBeCloseTo(-0.28763, 4)
    expect(sx).toBeCloseTo(-0.18745, 4)
    expect(sy).toBeCloseTo(0.93922, 4)
  })

  const stars = selectStars(
    parseTdat(
      tdat([
        ['Alp CMa', '2491', '101.287', '-16.716', '-1.46', '0.00', 'A1V'],
        ['Alp Ori', '2061', '88.793', '7.407', '0.50', '1.85', 'M2Iab'],
        ['', '5', '10.0', '20.0', '5.5', '', 'K0'],
        ['Polaris', '424', '37.95', '89.264', '1.98', '0.60', 'F7'],
      ]),
    ),
  )

  it('запись 10 байт: направление int16×3, величина uint8, цвет uint8×3 (наибольший канал 255)', () => {
    const bytes = packStars(stars)
    expect(STAR_RECORD_BYTES).toBe(10)
    expect(bytes.length).toBe(stars.length * 10)
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    // Первая запись — Сириус.
    const d = directionJ2000(101.287, -16.716)
    for (let k = 0; k < 3; k++) expect(dv.getInt16(k * 2, true)).toBe(Math.round((d[k] ?? 0) * 32767))
    expect(bytes[6]).toBe(encodeMagnitude(-1.46))
    for (let i = 0; i < stars.length; i++) expect(Math.max(bytes[i * 10 + 7] ?? 0, bytes[i * 10 + 8] ?? 0, bytes[i * 10 + 9] ?? 0)).toBe(255)
  })

  it('чтение возвращает то, что упаковано: единичные векторы с точностью 1/32767, величины с шагом 0,039', () => {
    const data = unpackStars(packStars(stars))
    expect(data.count).toBe(stars.length)
    stars.forEach((s, i) => {
      const d = directionJ2000(s.ra, s.dec)
      for (let k = 0; k < 3; k++) expect(Math.abs((data.direction[i * 3 + k] ?? 9) - (d[k] ?? 0))).toBeLessThan(1 / 32767)
      expect(Math.hypot(data.direction[i * 3] ?? 0, data.direction[i * 3 + 1] ?? 0, data.direction[i * 3 + 2] ?? 0)).toBeCloseTo(1, 3)
      expect(Math.abs((data.magnitude[i] ?? 99) - s.vmag)).toBeLessThanOrEqual(0.0197)
      const rgb = bvToLinearRgb(s.bv)
      for (let k = 0; k < 3; k++) expect(Math.abs((data.rgb[i * 3 + k] ?? 9) - (rgb[k] ?? 0))).toBeLessThanOrEqual(0.5 / 255 + 1e-6)
    })
  })

  it('размер не кратен 10 — ошибка', () => {
    expect(() => unpackStars(new Uint8Array(11))).toThrow(/кратен 10/)
  })
})

describe('stars.bin в репозитории (public/assets/env/base/sky)', () => {
  const bytes = fs.existsSync(STARS_BIN) ? new Uint8Array(fs.readFileSync(STARS_BIN)) : null

  it.skipIf(bytes === null)('9096 звёзд, по 10 байт, от самой яркой к самой слабой', () => {
    const data = unpackStars(bytes as Uint8Array)
    expect(data.count).toBe(9096)
    expect((bytes as Uint8Array).length).toBe(90960)
    for (let i = 1; i < data.count; i++) expect(data.magnitude[i] ?? 0).toBeGreaterThanOrEqual((data.magnitude[i - 1] ?? 0) - 1e-6)
    expect(data.magnitude[0]).toBeLessThan(-1.4)
    expect(data.magnitude[data.count - 1]).toBeLessThan(8)
  })

  it.skipIf(bytes === null)('Сириус первый, Канопус второй, у обоих южное склонение и величины −1,46 и −0,74', () => {
    const data = unpackStars(bytes as Uint8Array)
    const dec = (i: number): number => (Math.asin(data.direction[i * 3 + 2] ?? 0) * 180) / Math.PI
    const ra = (i: number): number => (((Math.atan2(data.direction[i * 3 + 1] ?? 0, data.direction[i * 3] ?? 0) * 180) / Math.PI) + 360) % 360
    expect(ra(0)).toBeCloseTo(101.287, 1)
    expect(dec(0)).toBeCloseTo(-16.716, 1)
    expect(data.magnitude[0]).toBeCloseTo(-1.46, 1)
    expect(ra(1)).toBeCloseTo(95.988, 1)
    expect(dec(1)).toBeCloseTo(-52.696, 1)
    expect(data.magnitude[1]).toBeCloseTo(-0.74, 1)
  })

  it.skipIf(bytes === null)('Вега и Арктур на северных склонениях, Бетельгейзе красная, Ригель синяя', () => {
    const data = unpackStars(bytes as Uint8Array)
    const find = (raDeg: number, decDeg: number): number => {
      const d = directionJ2000(raDeg, decDeg)
      let best = -1
      let bestChord = Infinity
      for (let i = 0; i < data.count; i++) {
        // Хорда между единичными векторами: у малых углов она точнее, чем арккосинус скалярного произведения.
        const chord = Math.hypot((data.direction[i * 3] ?? 0) - (d[0] ?? 0), (data.direction[i * 3 + 1] ?? 0) - (d[1] ?? 0), (data.direction[i * 3 + 2] ?? 0) - (d[2] ?? 0))
        if (chord < bestChord) {
          bestChord = chord
          best = i
        }
      }
      // Ближайшая звезда обязана быть в пределах 0,01° (шаг int16 — 0,002°, округления каталога — 0,0001°).
      expect(2 * Math.asin(bestChord / 2) * (180 / Math.PI)).toBeLessThan(0.01)
      return best
    }
    const vega = find(279.2347, 38.7837)
    const arcturus = find(213.9153, 19.1824)
    const betelgeuse = find(88.7929, 7.4071)
    const rigel = find(78.6345, -8.2016)
    expect(data.magnitude[vega]).toBeCloseTo(0.03, 1)
    expect(data.magnitude[arcturus]).toBeCloseTo(-0.05, 1)
    expect(data.rgb[betelgeuse * 3]).toBe(1)
    expect(data.rgb[betelgeuse * 3 + 2] ?? 1).toBeLessThan(0.3)
    expect(data.rgb[rigel * 3 + 2]).toBe(1)
    expect(data.rgb[rigel * 3] ?? 1).toBeLessThan(0.6)
  })

  it.skipIf(bytes === null)('звёзд не слабее 6,5: около 8400; не слабее 3,0: около 170', () => {
    const data = unpackStars(bytes as Uint8Array)
    let n65 = 0
    let n30 = 0
    for (let i = 0; i < data.count; i++) {
      if ((data.magnitude[i] ?? 99) <= 6.5) n65++
      if ((data.magnitude[i] ?? 99) <= 3) n30++
    }
    expect(n65).toBeGreaterThan(8350)
    expect(n65).toBeLessThan(8450)
    expect(n30).toBeGreaterThan(130)
    expect(n30).toBeLessThan(230)
  })

  it.skipIf(bytes === null)('южное небо заполнено: доля звёзд с отрицательным склонением 40…55 %', () => {
    const data = unpackStars(bytes as Uint8Array)
    let south = 0
    for (let i = 0; i < data.count; i++) if ((data.direction[i * 3 + 2] ?? 0) < 0) south++
    expect(south / data.count).toBeGreaterThan(0.4)
    expect(south / data.count).toBeLessThan(0.55)
  })
})

describe('пересборка stars.bin из источника S1 (если он в .cache)', () => {
  const manifest = loadManifest()
  const s1 = manifest.sources.find((s) => s.key === 'S1')
  const file = s1 ? sourcePath(s1) : ''
  const have = file !== '' && fs.existsSync(file) && fs.existsSync(STARS_BIN)

  it.skipIf(!have)('байты совпадают с закоммиченным файлом (сборка детерминирована)', () => {
    const text = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8')
    const bytes = packStars(selectStars(parseTdat(text)))
    expect(Buffer.from(bytes).equals(fs.readFileSync(STARS_BIN))).toBe(true)
  })
})
