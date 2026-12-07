#!/usr/bin/env node
/**
 * Скачивание исходных данных окружения в кеш сборки (вне git) с проверкой размера и SHA-256.
 *
 *   node tools/assets/fetch.mjs                    все используемые источники
 *   node tools/assets/fetch.mjs --only E1,S1       только эти (ключи или id из manifest.json)
 *   node tools/assets/fetch.mjs --include-pending  и источники, ждущие решения владельца
 *   node tools/assets/fetch.mjs --seed <каталог>   сначала искать готовые файлы там (по размеру и хешу)
 *   node tools/assets/fetch.mjs --refresh          скачать заново, не доверяя кешу (проверка адресов)
 *   node tools/assets/fetch.mjs --record           записать в manifest.json хеш и размер, где их нет
 *   node tools/assets/fetch.mjs --node             качать через fetch Node, а не curl
 *   node tools/assets/fetch.mjs --offline          сеть не трогать: только проверить кеш (и сид)
 *
 * Кеш: .cache/assets/<ключ>/<файл> (у каждого источника свой каталог). Каталоги для --seed берутся
 * ещё из переменной SALYUT_ASSETS_SEED (через «:»). Качает curl: он сам берёт прокси из HTTPS_PROXY,
 * а на GitHub Actions идёт напрямую. Если curl нет — fetch Node в дочернем процессе с
 * NODE_USE_ENV_PROXY=1 (Node ≥ 22.21 тогда тоже идёт через HTTPS_PROXY). Зависшая закачка
 * обрывается: curl — по скорости ниже 5 КБ/с две минуты подряд или по часу работы, Node — по получасу.
 *
 * Скачанное — недоверенные данные: файлы только читаются декодерами сборки, ничего не исполняется.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const MANIFEST_PATH = path.join(ROOT, 'tools', 'assets', 'manifest.json')
export const CACHE_DIR = path.join(ROOT, '.cache', 'assets')
const USER_AGENT = 'Mozilla/5.0'

export function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
}

/**
 * JSON с отступами, но массивы из простых значений и короткие плоские объекты — в одну строку
 * (плитки и списки файлов иначе растягиваются на тысячи строк). Вывод детерминирован.
 */
export function prettyJson(value, indent = '') {
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]'
    if (value.every((v) => v === null || typeof v !== 'object')) return JSON.stringify(value)
    const inner = indent + '  '
    return '[\n' + value.map((v) => inner + prettyJson(v, inner)).join(',\n') + '\n' + indent + ']'
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value)
    if (keys.length === 0) return '{}'
    const flat = keys.every((k) => value[k] === null || typeof value[k] !== 'object')
    if (flat && JSON.stringify(value).length <= 140) {
      return '{ ' + keys.map((k) => `${JSON.stringify(k)}: ${JSON.stringify(value[k])}`).join(', ') + ' }'
    }
    const inner = indent + '  '
    return '{\n' + keys.map((k) => `${inner}${JSON.stringify(k)}: ${prettyJson(value[k], inner)}`).join(',\n') + '\n' + indent + '}'
  }
  return JSON.stringify(value)
}

export function sha256Buffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    fs.createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}

/** Хеш набора плиток: SHA-256 от строк «row/col sha256\n» в порядке строк и столбцов. */
export function tileSetHash(tiles) {
  const lines = [...tiles].sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((t) => `${t[0]}/${t[1]} ${t[3]}\n`)
  return sha256Buffer(Buffer.from(lines.join(''), 'utf8'))
}

/** Путь к файлу источника в кеше; для плиток — к файлу плитки (row, col), для npm — к файлу пакета. */
export function sourcePath(src, a, b) {
  if (src.kind === 'tiles') return path.join(CACHE_DIR, src.key, `${a}_${b}.png`)
  if (src.kind === 'npm') return path.join(ROOT, 'node_modules', src.package.replace(/@[^@/]+$/, ''), a)
  return path.join(CACHE_DIR, src.key, src.file)
}

/** Источники по списку ключей или id (`E1` выбирает все `E1-xx`). */
export function selectSources(manifest, { only = null, includePending = false } = {}) {
  return manifest.sources.filter((s) => {
    if (only && !only.some((k) => s.key === k || s.id === k)) return false
    if (s.status === 'pending-owner' && !includePending && !(only && only.includes(s.key))) return false
    return true
  })
}

/** Индекс файлов каталогов-источников по размеру (ссылки на каталоги проходятся один раз). */
function buildSeedIndex(dirs) {
  const bySize = new Map()
  const seen = new Set()
  const walk = (dir) => {
    let real
    try {
      real = fs.realpathSync(dir)
    } catch {
      return
    }
    if (seen.has(real)) return
    seen.add(real)
    for (const name of fs.readdirSync(real)) {
      const p = path.join(real, name)
      let st
      try {
        st = fs.statSync(p)
      } catch {
        continue
      }
      if (st.isDirectory()) walk(p)
      else if (st.isFile()) {
        if (!bySize.has(st.size)) bySize.set(st.size, [])
        bySize.get(st.size).push(p)
      }
    }
  }
  for (const d of dirs) walk(d)
  return bySize
}

let curlChecked = null
function hasCurl() {
  if (curlChecked === null) curlChecked = spawnSync('curl', ['--version'], { stdio: 'ignore' }).status === 0
  return curlChecked
}

function run(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], env: env ?? process.env })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd}: код ${code}: ${err.trim().slice(0, 500)}`))))
  })
}

// Загрузчик для запасного пути: fetch Node с прокси из окружения, повтор при сбое.
const NODE_DOWNLOADER = `
const [url, out] = process.argv.slice(1)
const fs = require('node:fs'), { Readable } = require('node:stream'), { pipeline } = require('node:stream/promises')
;(async () => {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': ${JSON.stringify(USER_AGENT)} }, redirect: 'follow', signal: AbortSignal.timeout(1800000) })
      if (!r.ok) throw new Error('HTTP ' + r.status)
      await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(out))
      return
    } catch (e) {
      if (attempt >= 5) { console.error(String(e)); process.exit(1) }
      await new Promise((res) => setTimeout(res, 5000))
    }
  }
})()
`

async function download(url, dest, useNode) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const tmp = `${dest}.part`
  fs.rmSync(tmp, { force: true })
  if (!useNode && hasCurl()) {
    await run('curl', ['-fsSL', '--retry', '5', '--retry-delay', '5', '--retry-all-errors', '--connect-timeout', '30', '--max-time', '3600', '--speed-limit', '5000', '--speed-time', '120', '-A', USER_AGENT, '-o', tmp, url])
  } else {
    await run(process.execPath, ['-e', NODE_DOWNLOADER, url, tmp], { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' })
  }
  return tmp
}

/**
 * Один файл: кеш → сид → сеть. Проверяет размер и хеш; при `record` и пустых полях записывает их.
 * Возвращает, откуда взят файл.
 */
async function ensureFile(entry, dest, url, ctx) {
  const known = entry.sha256 !== '' && entry.bytes > 0
  if (!known && !ctx.record) throw new Error(`${ctx.label}: в манифесте нет хеша и размера; запустите с --record`)
  if (!ctx.refresh && fs.existsSync(dest)) {
    const size = fs.statSync(dest).size
    if (known && size === entry.bytes && (await sha256File(dest)) === entry.sha256) return 'кеш'
    if (!known) {
      entry.bytes = size
      entry.sha256 = await sha256File(dest)
      return 'кеш, записан хеш'
    }
  }
  if (!ctx.refresh && known && ctx.seeds) {
    for (const cand of ctx.seeds.get(entry.bytes) ?? []) {
      if ((await sha256File(cand)) === entry.sha256) {
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.copyFileSync(cand, dest)
        return `сид ${cand}`
      }
    }
  }
  if (ctx.offline) throw new Error(`${ctx.label}: нет в кеше или хеш не совпал, а режим --offline сеть не трогает (${path.relative(ROOT, dest)})`)
  const t0 = Date.now()
  const tmp = await download(url, dest, ctx.useNode)
  const size = fs.statSync(tmp).size
  const hash = await sha256File(tmp)
  if (known && (size !== entry.bytes || hash !== entry.sha256)) {
    fs.rmSync(tmp, { force: true })
    throw new Error(`${ctx.label}: скачанное не совпало с манифестом: ${size} Б, ${hash} (ожидалось ${entry.bytes} Б, ${entry.sha256})`)
  }
  if (!known) {
    entry.bytes = size
    entry.sha256 = hash
  }
  fs.renameSync(tmp, dest)
  return `сеть, ${((Date.now() - t0) / 1000).toFixed(1)} с${known ? '' : ', записан хеш'}`
}

async function pool(items, n, fn) {
  let next = 0
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      await fn(items[i], i)
    }
  })
  await Promise.all(workers)
}

async function ensureTiles(src, ctx) {
  const g = src.grid
  if (src.tiles.length === 0) {
    if (!ctx.record) throw new Error(`${src.key}: в манифесте нет списка плиток; запустите с --record`)
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) src.tiles.push([r, c, 0, ''])
  }
  const counts = {}
  await pool(src.tiles, 4, async (t) => {
    const entry = { bytes: t[2], sha256: t[3] }
    const url = src.url.replace('{row}', String(t[0])).replace('{col}', String(t[1]))
    const how = await ensureFile(entry, sourcePath(src, t[0], t[1]), url, { ...ctx, label: `${src.key} ${t[0]}/${t[1]}` })
    t[2] = entry.bytes
    t[3] = entry.sha256
    const k = how.split(',')[0].split(' ')[0]
    counts[k] = (counts[k] ?? 0) + 1
  })
  const total = src.tiles.reduce((s, t) => s + t[2], 0)
  const hash = tileSetHash(src.tiles)
  if (src.sha256 !== '' && (src.sha256 !== hash || src.bytes !== total)) throw new Error(`${src.key}: хеш набора плиток не совпал с манифестом`)
  src.bytes = total
  src.sha256 = hash
  return `${src.tiles.length} плиток (${Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(', ')})`
}

async function ensureNpm(src) {
  const pkgName = src.package.replace(/@[^@/]+$/, '')
  const want = src.package.slice(pkgName.length + 1)
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', pkgName, 'package.json'), 'utf8'))
  if (pkg.version !== want) throw new Error(`${src.key}: установлен ${pkgName}@${pkg.version}, в манифесте ${want}`)
  for (const f of src.files) {
    const p = sourcePath(src, f.path)
    const size = fs.statSync(p).size
    const hash = await sha256File(p)
    if (size !== f.bytes || hash !== f.sha256) throw new Error(`${src.key}: ${f.path} не совпал с манифестом`)
  }
  src.sha256 = sha256Buffer(Buffer.from(src.files.map((f) => `${f.path} ${f.sha256}\n`).join(''), 'utf8'))
  return `node_modules/${pkgName}`
}

/**
 * Обеспечить наличие источников в кеше. `keys` — ключи или id; пусто — все используемые.
 * Возвращает манифест (с записанными хешами, если `record`).
 */
export async function ensureSources({ only = null, includePending = false, seeds = [], refresh = false, record = false, useNode = false, offline = false, quiet = false } = {}) {
  const manifest = loadManifest()
  const list = selectSources(manifest, { only, includePending })
  const seedDirs = [...seeds, ...(process.env.SALYUT_ASSETS_SEED ?? '').split(':').filter(Boolean)]
  if (offline && refresh) throw new Error('--offline и --refresh вместе не работают')
  const ctx = { refresh, record, useNode, offline, seeds: seedDirs.length > 0 ? buildSeedIndex(seedDirs) : null }
  const before = JSON.stringify(manifest)
  for (const src of list) {
    const t0 = Date.now()
    let how
    if (src.kind === 'tiles') how = await ensureTiles(src, ctx)
    else if (src.kind === 'npm') how = await ensureNpm(src)
    else how = await ensureFile(src, sourcePath(src), src.url, { ...ctx, label: src.key })
    if (!quiet) console.log(`✓ ${src.key.padEnd(8)} ${String(src.bytes).padStart(11)} Б  ${src.sha256.slice(0, 16)}…  ${how}  (${((Date.now() - t0) / 1000).toFixed(1)} с)`)
  }
  if (record && JSON.stringify(manifest) !== before) {
    fs.writeFileSync(MANIFEST_PATH, prettyJson(manifest) + '\n')
    if (!quiet) console.log(`Манифест обновлён: ${path.relative(ROOT, MANIFEST_PATH)}`)
  }
  return manifest
}

function parseArgs(argv) {
  const o = { only: null, includePending: false, seeds: [], refresh: false, record: false, useNode: false, offline: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--only') o.only = argv[++i].split(',')
    else if (a === '--include-pending') o.includePending = true
    else if (a === '--seed') o.seeds.push(path.resolve(argv[++i]))
    else if (a === '--refresh') o.refresh = true
    else if (a === '--record') o.record = true
    else if (a === '--node') o.useNode = true
    else if (a === '--offline') o.offline = true
    else throw new Error(`Неизвестный аргумент: ${a}`)
  }
  return o
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensureSources(parseArgs(process.argv.slice(2))).catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
