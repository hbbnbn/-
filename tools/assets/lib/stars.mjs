/**
 * Звёзды: Yale Bright Star Catalogue (BSC5, таблица HEASARC `heasarc_bsc5p`) → компактный бинарный файл.
 *
 * Формат `stars.bin` совпадает с форматом `stars.bin` пакета takram/three-atmosphere, его читает
 * StarsNode без переделок. Записи по 10 байт, порядок байтов little-endian, звёзды отсортированы
 * по блеску (сначала яркие), при равном блеске — по номеру HR:
 *
 *   смещение  размер  поле
 *   0         int16   x  ┐ единичный вектор направления в экваториальной системе J2000
 *   2         int16   y  │ (x к точке весеннего равноденствия, z к северному полюсу мира),
 *   4         int16   z  ┘ значение = round(компонента · 32767)
 *   6         uint8   звёздная величина V: V = −2 + байт / 255 · 10 (диапазон −2…8, шаг 0,039)
 *   7         uint8   R ┐ цвет звезды: линейный sRGB, наибольший канал = 255. Яркость сюда
 *   8         uint8   G │ не входит (она в величине V); светимость цвета 0,5…0,95, поэтому
 *   9         uint8   B ┘ синие звёзды в обычном порядке выходят чуть темнее красных.
 *
 * Число записей = размер файла / 10. Положения — J2000 без собственных движений (за 1982–86 годы
 * сдвиг не больше десятков угловых секунд).
 *
 * Цвет: B−V → эффективная температура по Ballesteros (2012), далее цвет чёрного тела при этой
 * температуре (кривые сложения CIE 1931 в аппроксимации Wyman, Sloan, Shirley 2013) → линейный
 * sRGB с белой точкой D65. У 310 звёзд (самая яркая V = 3,68) B−V в каталоге нет: для них
 * берётся солнечное 0,65.
 *
 * Положения берутся из десятичных столбцов ra и dec каталога. Файл takram для южного неба в них
 * не совпадает: 4634 из 4665 звёзд с отрицательным склонением сдвинуты к северу (до 2°) — похоже,
 * знак склонения применён только к градусам при разборе «−16 42 58». Здесь этой ошибки нет.
 */

export const STAR_RECORD_BYTES = 10
export const MAG_MIN = -2
export const MAG_MAX = 8
export const DEFAULT_BV = 0.65

/** Разбор таблицы .tdat (HEASARC): поля берутся по строке `line[1] = …`, данные — между <DATA> и <END>. */
export function parseTdat(text) {
  const lines = text.split(/\r?\n/)
  const head = lines.find((l) => l.startsWith('line[1]'))
  if (!head) throw new Error('tdat: нет описания полей line[1]')
  const fields = head.slice(head.indexOf('=') + 1).trim().split(/\s+/)
  const col = Object.fromEntries(fields.map((f, i) => [f, i]))
  for (const need of ['hr', 'ra', 'dec', 'vmag', 'bv_color']) if (!(need in col)) throw new Error(`tdat: нет поля ${need}`)
  const start = lines.indexOf('<DATA>')
  const end = lines.indexOf('<END>')
  if (start < 0 || end < 0) throw new Error('tdat: нет <DATA>/<END>')
  const num = (s) => (s !== undefined && s.trim() !== '' ? Number(s) : NaN)
  const rows = []
  for (let i = start + 1; i < end; i++) {
    const p = lines[i].split('|')
    if (p.length < fields.length) continue
    rows.push({
      hr: num(p[col.hr]),
      name: (p[col.alt_name ?? col.name] ?? '').trim(),
      ra: num(p[col.ra]),
      dec: num(p[col.dec]),
      vmag: num(p[col.vmag]),
      bv: num(p[col.bv_color]),
      spect: (p[col.spect_type] ?? '').trim(),
    })
  }
  return rows
}

/** Эффективная температура по показателю цвета B−V (Ballesteros 2012), К. */
export function bvToTeff(bv) {
  return 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))
}

function lobe(l, mu, s1, s2) {
  const t = (l - mu) / (l < mu ? s1 : s2)
  return Math.exp(-0.5 * t * t)
}

/** Кривые сложения CIE 1931 (аппроксимация Wyman–Sloan–Shirley), λ в нанометрах. */
export function cie1931(l) {
  return [
    1.056 * lobe(l, 599.8, 37.9, 31.0) + 0.362 * lobe(l, 442.0, 16.0, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2),
    0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1),
    1.217 * lobe(l, 437.0, 11.8, 36.0) + 0.681 * lobe(l, 459.0, 26.0, 13.8),
  ]
}

/** Линейный sRGB (D65) чёрного тела при температуре T (К), нормированный так, что наибольший канал равен 1. */
export function blackbodyLinearRgb(T) {
  const c2 = 1.438777e-2
  let X = 0
  let Y = 0
  let Z = 0
  for (let l = 360; l <= 830; l += 1) {
    const m = l * 1e-9
    const b = 1 / (m ** 5 * (Math.exp(c2 / (m * T)) - 1))
    const [x, y, z] = cie1931(l)
    X += b * x
    Y += b * y
    Z += b * z
  }
  const r = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z
  const g = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z
  const bl = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z
  const rgb = [Math.max(r, 0), Math.max(g, 0), Math.max(bl, 0)]
  const mx = Math.max(rgb[0], rgb[1], rgb[2])
  return [rgb[0] / mx, rgb[1] / mx, rgb[2] / mx]
}

/** Цвет звезды по B−V: линейный sRGB, наибольший канал равен 1. Допустимый B−V ограничен −0,4…2,0. */
export function bvToLinearRgb(bv) {
  const v = Number.isFinite(bv) ? bv : DEFAULT_BV
  return blackbodyLinearRgb(bvToTeff(Math.min(2, Math.max(-0.4, v))))
}

/** Звёздная величина → байт и обратно (диапазон −2…8, вне диапазона обрезается). */
export function encodeMagnitude(v) {
  const c = Math.min(MAG_MAX, Math.max(MAG_MIN, v))
  return Math.round(((c - MAG_MIN) / (MAG_MAX - MAG_MIN)) * 255)
}
export function decodeMagnitude(b) {
  return MAG_MIN + (b / 255) * (MAG_MAX - MAG_MIN)
}

/** Единичный вектор J2000 по прямому восхождению и склонению в градусах. */
export function directionJ2000(raDeg, decDeg) {
  const ra = (raDeg * Math.PI) / 180
  const dec = (decDeg * Math.PI) / 180
  const c = Math.cos(dec)
  return [c * Math.cos(ra), c * Math.sin(ra), Math.sin(dec)]
}

/** Оставляет настоящие звёзды (есть положение и блеск) и сортирует: по блеску, затем по номеру HR. */
export function selectStars(rows) {
  return rows
    .filter((s) => Number.isFinite(s.ra) && Number.isFinite(s.dec) && Number.isFinite(s.vmag))
    .sort((a, b) => a.vmag - b.vmag || a.hr - b.hr)
}

/** Упаковка в бинарный формат (см. заголовок файла). */
export function packStars(stars) {
  const out = new Uint8Array(stars.length * STAR_RECORD_BYTES)
  const dv = new DataView(out.buffer)
  stars.forEach((s, i) => {
    const o = i * STAR_RECORD_BYTES
    const d = directionJ2000(s.ra, s.dec)
    for (let k = 0; k < 3; k++) dv.setInt16(o + k * 2, Math.round(d[k] * 32767), true)
    out[o + 6] = encodeMagnitude(s.vmag)
    const rgb = bvToLinearRgb(s.bv)
    for (let k = 0; k < 3; k++) out[o + 7 + k] = Math.round(rgb[k] * 255)
  })
  return out
}

/** Чтение того же формата: { count, direction (3n), magnitude (n), rgb (3n, 0…1) }. */
export function unpackStars(bytes) {
  if (bytes.length % STAR_RECORD_BYTES !== 0) throw new Error('stars.bin: размер не кратен 10')
  const n = bytes.length / STAR_RECORD_BYTES
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const direction = new Float32Array(n * 3)
  const magnitude = new Float32Array(n)
  const rgb = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const o = i * STAR_RECORD_BYTES
    for (let k = 0; k < 3; k++) direction[i * 3 + k] = dv.getInt16(o + k * 2, true) / 32767
    magnitude[i] = decodeMagnitude(bytes[o + 6])
    for (let k = 0; k < 3; k++) rgb[i * 3 + k] = bytes[o + 7 + k] / 255
  }
  return { count: n, direction, magnitude, rgb }
}
