import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROOT, loadManifest, selectSources, sha256File, tileSetHash } from '../tools/assets/fetch.mjs'
import type { ManifestSource } from '../tools/assets/fetch.mjs'
import { LAYOUT_NOTES, collectFiles, sumBytes, verifyFiles } from '../tools/assets/lib/index.mjs'
import type { EnvIndex } from '../tools/assets/lib/index.mjs'
import { readKtx2Info } from '../tools/assets/lib/ktx2.mjs'

const ENV_DIR = path.join(ROOT, 'public', 'assets', 'env')
const INDEX_PATH = path.join(ENV_DIR, 'index.json')
/** Бюджет базового уровня, который лежит в git: 10 МБ вместе с index.json. */
const BASE_BUDGET = 10_000_000

const manifest = loadManifest()
const bySourceKey = new Map<string, ManifestSource>(manifest.sources.map((s) => [s.key, s]))
const haveIndex = fs.existsSync(INDEX_PATH)
const index = haveIndex ? (JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8')) as EnvIndex) : null

describe('manifest.json: источники данных', () => {
  it('у каждого источника есть адрес, хеш, размер, авторская строка и лицензия', () => {
    expect(manifest.format).toBe('salyut7-asset-manifest')
    const keys = new Set<string>()
    for (const s of manifest.sources) {
      expect(keys.has(s.key), `ключ ${s.key} повторяется`).toBe(false)
      keys.add(s.key)
      expect(['used', 'pending-owner'], s.key).toContain(s.status)
      expect(s.sha256, s.key).toMatch(/^[0-9a-f]{64}$/)
      expect(s.bytes, s.key).toBeGreaterThan(0)
      expect(s.credit.length, `${s.key}: credit`).toBeGreaterThan(10)
      expect(s.licence.length, `${s.key}: licence`).toBeGreaterThan(5)
      expect(s.title.length, `${s.key}: title`).toBeGreaterThan(10)
      if (s.kind !== 'npm') expect(s.url, s.key).toMatch(/^https:\/\//)
    }
  })

  it('E1: двенадцать месячных основ BMNG без рельефа, по месяцу в имени файла', () => {
    const e1 = manifest.sources.filter((s) => s.id === 'E1')
    expect(e1.map((s) => s.key)).toEqual(Array.from({ length: 12 }, (_, i) => `E1-${String(i + 1).padStart(2, '0')}`))
    e1.forEach((s, i) => {
      expect(s.file, s.key).toContain(`2004${String(i + 1).padStart(2, '0')}`)
      expect(s.file, s.key).toContain('21600x10800')
      expect(s.url, s.key).toContain('bmng-base')
      expect(s.url, s.key).not.toMatch(/topo|bathy/)
    })
  })

  it('нужные источники используются: E1, E3, E4, E6, S1, M1, M2, T1', () => {
    const used = new Set(manifest.sources.filter((s) => s.status === 'used').map((s) => s.id))
    for (const id of ['E1', 'E3', 'E4', 'E6', 'S1', 'M1', 'M2', 'T1']) expect(used.has(id), id).toBe(true)
  })

  it('GEBCO (E5) и диффузный Млечный Путь (S2) ждут решения владельца и по умолчанию не берутся', () => {
    const pending = manifest.sources.filter((s) => s.status === 'pending-owner').map((s) => s.id)
    expect([...new Set(pending)].sort()).toEqual(['E5', 'S2'])
    const selected = selectSources(manifest).map((s) => s.id)
    expect(selected).not.toContain('E5')
    expect(selected).not.toContain('S2')
    const withPending = selectSources(manifest, { includePending: true }).map((s) => s.id)
    expect(withPending).toContain('E5')
    expect(withPending).toContain('S2')
    expect(selectSources(manifest, { only: ['E1'] })).toHaveLength(12)
    expect(selectSources(manifest, { only: ['E1-03'] })).toHaveLength(1)
  })

  it('E2 (ближние плитки) отложен явно, а не потерян', () => {
    expect(manifest.deferred?.map((d) => d.id)).toContain('E2')
    expect(manifest.sources.some((s) => s.id === 'E2')).toBe(false)
  })

  it('E6: 200 плиток сетки 20×10, хеш набора и общий размер сходятся', () => {
    const e6 = bySourceKey.get('E6')
    expect(e6?.kind).toBe('tiles')
    const tiles = e6?.tiles ?? []
    expect(tiles).toHaveLength(200)
    expect(e6?.grid).toMatchObject({ rows: 10, cols: 20, tile: 512 })
    expect(tileSetHash(tiles)).toBe(e6?.sha256)
    expect(tiles.reduce((s, t) => s + t[2], 0)).toBe(e6?.bytes)
    for (const t of tiles) expect(t[3]).toMatch(/^[0-9a-f]{64}$/)
    const seen = new Set(tiles.map((t) => `${t[0]}/${t[1]}`))
    expect(seen.size).toBe(200)
  })

  it('T1: транскодер Basis в node_modules/three совпадает с манифестом (версия three, хеши файлов)', async () => {
    const t1 = bySourceKey.get('T1')
    expect(t1?.kind).toBe('npm')
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'three', 'package.json'), 'utf8')) as { version: string }
    expect(t1?.package).toBe(`three@${pkg.version}`)
    for (const f of t1?.files ?? []) {
      const file = path.join(ROOT, 'node_modules', 'three', f.path)
      expect(fs.statSync(file).size, f.path).toBe(f.bytes)
      expect(await sha256File(file), f.path).toBe(f.sha256)
    }
  })

  it('кеш источников (если есть) совпадает с манифестом по размеру и хешу', async () => {
    for (const s of manifest.sources) {
      if (s.kind === 'tiles' || s.kind === 'npm' || !s.file) continue
      const file = path.join(ROOT, '.cache', 'assets', s.key, s.file)
      if (!fs.existsSync(file)) continue
      expect(fs.statSync(file).size, s.key).toBe(s.bytes)
      expect(await sha256File(file), s.key).toBe(s.sha256)
    }
  })
})

describe('.gitignore: кеш и высокий уровень не попадают в git', () => {
  const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split('\n')
  it('перечислены .cache/ и public/assets/env/high/', () => {
    expect(ignore).toContain('.cache/')
    expect(ignore).toContain('public/assets/env/high/')
  })
})

describe('public/assets/env/index.json: целостность', () => {
  it.skipIf(!haveIndex)('формат, версия и уровни: базовый всегда первый', () => {
    expect(index?.format).toBe('salyut7-env-assets')
    expect(index?.version).toBe(1)
    expect(index?.tiers[0]).toBe('base')
    expect(index?.layout).toEqual(LAYOUT_NOTES)
    expect(index?.earth.months).toBe(12)
  })

  it.skipIf(!haveIndex)('каждый файл из индекса есть на диске, размер и SHA-256 совпадают', () => {
    expect(index).not.toBeNull()
    expect(verifyFiles(index as EnvIndex, ENV_DIR)).toEqual([])
  })

  it.skipIf(!haveIndex)('в каталоге нет лишних файлов, не описанных в индексе (каталог high/ локальный, в git его нет)', () => {
    const listed = new Set(collectFiles(index as EnvIndex).map((f) => f.path))
    const found: string[] = []
    const walk = (dir: string): void => {
      for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name)
        if (fs.statSync(p).isDirectory()) walk(p)
        else found.push(path.relative(ENV_DIR, p).split(path.sep).join('/'))
      }
    }
    walk(ENV_DIR)
    const stray = found.filter((f) => f !== 'index.json' && !f.startsWith('high/') && !listed.has(f))
    expect(stray).toEqual([])
  })

  it.skipIf(!haveIndex)('базовый уровень укладывается в 10 МБ вместе с index.json; сумма в индексе верна', () => {
    const base = sumBytes(index as EnvIndex, 'base')
    expect(index?.bytes.base).toBe(base)
    const total = base + fs.statSync(INDEX_PATH).size
    expect(total).toBeLessThanOrEqual(BASE_BUDGET)
    expect(total).toBeGreaterThan(5_000_000)
  })

  it.skipIf(!haveIndex)('из ненужных источников ничего нет: ссылки только на используемые источники, хеши как в манифесте', () => {
    const list = (index as EnvIndex).sources
    expect(list.length).toBeGreaterThanOrEqual(18)
    for (const s of list) {
      const src = bySourceKey.get(s.key)
      expect(src, s.key).toBeDefined()
      expect(src?.status, s.key).toBe('used')
      expect(s.sha256, s.key).toBe(src?.sha256)
      expect(s.bytes, s.key).toBe(src?.bytes)
    }
    const ids = new Set(list.map((s) => s.key.split('-')[0]))
    expect(ids.has('E5')).toBe(false)
    expect(ids.has('S2')).toBe(false)
    for (const f of collectFiles(index as EnvIndex)) for (const k of (f.sources as string[] | undefined) ?? []) expect(['E1', 'E3', 'E4', 'E6', 'S1', 'M1', 'M2', 'T1', ...Array.from({ length: 12 }, (_, i) => `E1-${String(i + 1).padStart(2, '0')}`)], `${f.path}: ${k}`).toContain(k)
  })

  it.skipIf(!haveIndex)('нет внешних адресов: сайт не обращается к чужим серверам (правило 8)', () => {
    expect(JSON.stringify(index)).not.toMatch(/https?:\/\//)
    for (const f of collectFiles(index as EnvIndex)) expect(f.path, f.path).toMatch(/^[a-z0-9_/.]+$/)
  })

  it.skipIf(!haveIndex)('транскодер на сайте — байт в байт файл из three', () => {
    for (const f of (index as EnvIndex).basis.files) {
      const name = path.basename(f.path)
      const source = path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'basis', name)
      expect(fs.readFileSync(path.join(ENV_DIR, f.path)).equals(fs.readFileSync(source)), name).toBe(true)
    }
  })

  it.skipIf(!haveIndex)('все KTX2: заголовок совпадает с записью (размер, мипы, кодек, передаточная функция)', () => {
    const expectedSrgb = (p: string): boolean => /colour_|night|moon\/colour/.test(p)
    const files = collectFiles(index as EnvIndex).filter((f) => f.path.endsWith('.ktx2'))
    expect(files.filter((f) => f.tier === 'base')).toHaveLength(12 + 3 + 2)
    for (const f of files) {
      const info = readKtx2Info(new Uint8Array(fs.readFileSync(path.join(ENV_DIR, f.path))))
      const entry = f as typeof f & { width: number; height: number; levels: number; codec: string; colorSpace: string }
      expect([info.width, info.height], f.path).toEqual([entry.width, entry.height])
      expect(info.levelCount, f.path).toBe(entry.levels)
      expect(info.levelCount, f.path).toBe(Math.floor(Math.log2(Math.max(entry.width, entry.height))) + 1)
      expect(info.vkFormat, f.path).toBe(0) // Basis Universal: формат определяет транскодер
      expect(info.layerCount <= 1 && info.faceCount === 1, f.path).toBe(true)
      expect(info.srgb, f.path).toBe(expectedSrgb(f.path))
      expect(entry.colorSpace, f.path).toBe(info.srgb ? 'srgb' : 'linear')
      expect(entry.codec, f.path).toBe(info.uastc ? 'uastc' : 'etc1s')
      // UASTC — только там, где ETC1S не хватает: карта нормалей Луны.
      expect(info.uastc, f.path).toBe(f.path.endsWith('moon/normal.ktx2'))
      expect(info.supercompression, f.path).toBe(info.uastc ? 2 : 1)
    }
  })

  it.skipIf(!haveIndex)('размеры базового уровня: карты Земли 4096×2048, облака 2048×1024, Луна 2048×1024 и 1024×512', () => {
    const base = (index as EnvIndex).earth.tiers.base
    expect([base?.width, base?.height]).toEqual([4096, 2048])
    expect(base?.colour).toHaveLength(12)
    const dims = (f: unknown): number[] => [(f as { width: number }).width, (f as { height: number }).height]
    expect(dims(base?.night)).toEqual([4096, 2048])
    expect(dims(base?.water)).toEqual([4096, 2048])
    expect(dims(base?.clouds)).toEqual([2048, 1024])
    expect(dims((index as EnvIndex).moon.colour)).toEqual([2048, 1024])
    expect(dims((index as EnvIndex).moon.normal)).toEqual([1024, 512])
  })

  it.skipIf(!haveIndex)('уровень high (если собран локально): 8192×4096, не входит в git', () => {
    const high = (index as EnvIndex).earth.tiers.high
    if (!high) return
    expect(high.width).toBe(8192)
    expect(high.height).toBe(4096)
    for (const f of [...high.colour, high.night, high.clouds]) expect((f as unknown as { width: number }).width).toBe(8192)
    for (const f of collectFiles(index as EnvIndex).filter((x) => x.tier === 'high')) expect(f.path.startsWith('high/'), f.path).toBe(true)
  })

  it.skipIf(!haveIndex)('свет от Земли: заголовок ESH1, размер файла по формуле, средняя яркость в разумных пределах', () => {
    const e = (index as EnvIndex).earth.earthshine as unknown as { path: string; bytes: number; width: number; height: number; months: number; channels: number; meanLuminance: number }
    const bytes = fs.readFileSync(path.join(ENV_DIR, e.path))
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('ESH1')
    expect(bytes.readUInt16LE(4)).toBe(e.width)
    expect(bytes.readUInt16LE(6)).toBe(e.height)
    expect(bytes[8]).toBe(12)
    expect(bytes[9]).toBe(3)
    expect(bytes.length).toBe(12 + e.width * e.height * 3 * 12)
    // Земля отражает около трети света (средняя яркость альбедо с облаками 0,2…0,5).
    expect(e.meanLuminance).toBeGreaterThan(0.2)
    expect(e.meanLuminance).toBeLessThan(0.5)
  })
})
