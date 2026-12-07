/**
 * Сборка и проверка `public/assets/env/index.json`: перечень файлов окружения по уровням качества.
 *
 * Приложение читает index.json и берёт лучший из присутствующих уровней (`tiers`, от худшего к
 * лучшему). Уровень high в git не входит: его файлы появляются только после
 * `npm run assets -- --tier high`, и только тогда индекс его упоминает.
 *
 * Пути в индексе — от каталога `public/assets/env/`, в браузере их надо складывать с
 * `import.meta.env.BASE_URL + 'assets/env/'`. Текстуры KTX2 в three.js не переворачиваются:
 * строка 0 файла — это v = 0; во всех картах Земли и Луны строка 0 — север.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const INDEX_FORMAT = 'salyut7-env-assets'
export const INDEX_VERSION = 1
export const TIER_ORDER = ['base', 'high']

const MONTHS = 12

export const LAYOUT_NOTES = {
  earth:
    'Равнопромежуточные карты: столбец 0 — долгота −180°, строка 0 — широта +90° (север). colour — 12 месячных карт BMNG 2004 (sRGB), night — огни Black Marble 2016 (sRGB, серый), clouds — прозрачность облаков VIIRS 2015 (линейная), water — доля воды MODIS (линейная, 255 — вода). Мипы заложены в файлы; фильтрация мипов цветных карт сделана в линейном свете.',
  earthshine:
    'earthshine.bin: заголовок 12 байт (ESH1, ширина u16, высота u16, месяцев u8, каналов u8, резерв u16; порядок байтов little-endian), далее месяцы подряд, в месяце — строки с севера на юг, в строке — пиксели с долготы −180°, в пикселе — R, G, B как uint8 sRGB. Альбедо отображаемой Земли: цвет поверхности месяца, смешанный с облаками (W = 0,85).',
  stars:
    'stars.bin: записи по 10 байт (формат takram three-atmosphere): int16×3 направление J2000 (/32767), uint8 величина V (−2 + b/255·10), uint8×3 линейный RGB (наибольший канал 255). Сортировка по блеску.',
  moon: 'Равнопромежуточные карты, долгота 0° в центре, строка 0 — север. colour — sRGB; normal — линейная, нормаль в системе (восток, север, вверх): RGB = (n + 1)/2.',
}

/** Собирает индекс из записей заданий (см. build.mjs). */
export function assembleIndex(entries, { tiers, sources }) {
  const byId = new Map()
  for (const e of entries) byId.set(e.id, e)
  const get = (id) => {
    const e = byId.get(id)
    if (!e) throw new Error(`index: нет записи ${id}`)
    return e
  }
  const clean = (e) => {
    const { id, tier, ...rest } = e
    void id
    void tier
    return rest
  }
  const earthTiers = {}
  for (const tier of tiers) {
    const colour = []
    for (let m = 1; m <= MONTHS; m++) colour.push(clean(get(`earth.colour.${tier}.${String(m).padStart(2, '0')}`)))
    const night = clean(get(`earth.night.${tier}`))
    const clouds = clean(get(`earth.clouds.${tier}`))
    const water = clean(get(`earth.water.${tier}`))
    earthTiers[tier] = { width: colour[0].width, height: colour[0].height, colour, night, clouds, water }
  }
  const basis = [clean(get('basis.js')), clean(get('basis.wasm'))]
  const index = {
    format: INDEX_FORMAT,
    version: INDEX_VERSION,
    tiers: [...tiers],
    layout: LAYOUT_NOTES,
    basis: { dir: 'basis', files: basis },
    earth: { months: MONTHS, tiers: earthTiers, earthshine: clean(get('earth.earthshine')) },
    stars: clean(get('stars')),
    moon: { colour: clean(get('moon.colour')), normal: clean(get('moon.normal')) },
    sources,
  }
  index.bytes = Object.fromEntries(tiers.map((t) => [t, sumBytes(index, t)]))
  return index
}

/** Все записи с путём файла: [{ path, bytes, sha256, tier }]. Общие файлы относятся к уровню base. */
export function collectFiles(index) {
  const out = []
  const walk = (node, tier) => {
    if (Array.isArray(node)) {
      for (const n of node) walk(n, tier)
    } else if (node && typeof node === 'object') {
      if (typeof node.path === 'string' && typeof node.sha256 === 'string') out.push({ ...node, tier: node.tier ?? tier })
      else for (const [k, v] of Object.entries(node)) if (k !== 'layout' && k !== 'sources') walk(v, TIER_ORDER.includes(k) ? k : tier)
    }
  }
  walk(index, 'base')
  return out
}

/** Сумма байт файлов уровня (для base — включая общие файлы: звёзды, Луну, транскодер, альбедо). */
export function sumBytes(index, tier) {
  return collectFiles(index)
    .filter((f) => f.tier === tier)
    .reduce((s, f) => s + f.bytes, 0)
}

export function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

/** Проверка: каждый файл индекса существует, размер и SHA-256 совпадают. Возвращает список ошибок. */
export function verifyFiles(index, rootDir) {
  const errors = []
  const seen = new Set()
  for (const f of collectFiles(index)) {
    if (seen.has(f.path)) errors.push(`${f.path}: записан в индексе дважды`)
    seen.add(f.path)
    const file = path.join(rootDir, f.path)
    if (!fs.existsSync(file)) {
      errors.push(`${f.path}: файла нет`)
      continue
    }
    const size = fs.statSync(file).size
    if (size !== f.bytes) {
      errors.push(`${f.path}: размер ${size} вместо ${f.bytes}`)
      continue
    }
    const hash = sha256File(file)
    if (hash !== f.sha256) errors.push(`${f.path}: SHA-256 ${hash} вместо ${f.sha256}`)
  }
  return errors
}
