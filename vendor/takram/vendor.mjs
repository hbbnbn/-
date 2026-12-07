#!/usr/bin/env node
/**
 * Пересборка vendor/takram из исходных архивов npm: проверка контрольных сумм, распаковка нужных
 * файлов, наложение заплаток из patches/ по порядку имён. Подробности — в README.md рядом.
 *
 *   npm pack @takram/three-atmosphere@0.19.1 @takram/three-geospatial@0.9.1 --pack-destination <каталог>
 *   node vendor/takram/vendor.mjs <каталог>            записать файлы в vendor/takram
 *   node vendor/takram/vendor.mjs <каталог> --check    только сравнить с тем, что лежит в vendor/takram
 *
 * Только встроенные модули Node; содержимое архивов не исполняется.
 * Код завершения: 0 — всё совпало или записано; 1 — ошибка; 2 — при --check есть расхождения.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/** Архивы npm: имя файла после `npm pack`, SHA-256 архива, файлы сборки, которые берутся. */
const PACKAGES = [
  {
    dir: 'three-atmosphere',
    tarball: 'takram-three-atmosphere-0.19.1.tgz',
    sha256: '7fc3ce70d350bb66a7ea6ef63d57ab46fa94cedf30162c4c02be467c60d79649',
    files: ['build/webgpu.js', 'build/shared2.js'],
  },
  {
    dir: 'three-geospatial',
    tarball: 'takram-three-geospatial-0.9.1.tgz',
    sha256: 'f755ca3579f76e036938d329f4eef24e95d6ac5af82cf5718a55533bac2bd53d',
    files: ['build/webgpu.js', 'build/index.js', 'build/shared.js', 'build/shared2.js', 'build/shared3.js'],
  },
]

/** Читает tar (ustar и pax-заголовки с путём) и возвращает файлы по путям. */
function untar(buffer) {
  const files = new Map()
  let offset = 0
  let paxPath = null
  const text = (start, length) => {
    const raw = buffer.subarray(start, start + length)
    const end = raw.indexOf(0)
    return raw.subarray(0, end < 0 ? raw.length : end).toString('utf8')
  }
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512)
    if (header.every((b) => b === 0)) break
    const name = text(offset, 100)
    const size = parseInt(text(offset + 124, 12).trim() || '0', 8)
    const type = String.fromCharCode(header[156] || 48)
    const prefix = text(offset + 345, 155)
    const body = buffer.subarray(offset + 512, offset + 512 + size)
    offset += 512 + Math.ceil(size / 512) * 512
    if (type === 'x') {
      // Расширенный заголовок: записи «<длина> ключ=значение\n»; берётся только path.
      for (const line of body.toString('utf8').split('\n')) {
        const m = /^\d+ path=(.*)$/.exec(line)
        if (m) paxPath = m[1]
      }
      continue
    }
    if (type === 'g') continue
    const full = paxPath ?? (prefix ? `${prefix}/${name}` : name)
    paxPath = null
    if (type === '0' || type === '\0') files.set(full, Buffer.from(body))
  }
  return files
}

/** Разбирает единый формат diff: файлы и их фрагменты. */
function parsePatch(textPatch) {
  const lines = textPatch.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  const files = []
  let file = null
  let hunk = null
  for (const line of lines) {
    if (line.startsWith('--- ')) {
      file = { from: line.slice(4).replace(/^a\//, '').split('\t')[0], hunks: [] }
      files.push(file)
      hunk = null
    } else if (line.startsWith('+++ ')) {
      if (!file) throw new Error('+++ без ---')
      file.to = line.slice(4).replace(/^b\//, '').split('\t')[0]
    } else if (line.startsWith('@@ ')) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
      if (!m || !file) throw new Error(`Плохой заголовок фрагмента: ${line}`)
      hunk = { oldStart: Number(m[1]), lines: [] }
      file.hunks.push(hunk)
    } else if (hunk && (line.startsWith(' ') || line.startsWith('-') || line.startsWith('+'))) {
      hunk.lines.push(line)
    } else if (line.startsWith('\\')) {
      // «\ No newline at end of file» относится к предыдущей строке
      if (hunk) hunk.lines.push(line)
    } else if (line.trim() !== '') {
      throw new Error(`Непонятная строка заплатки: ${line.slice(0, 80)}`)
    }
  }
  return files
}

/** Накладывает фрагменты на текст строго: контекст должен совпасть в указанном месте. */
function applyHunks(source, hunks, where) {
  const lines = source.split('\n')
  // Перевод строки в конце файла: после правки он есть, если пометка «\ No newline at end of file»
  // не стоит после последней строки нового текста.
  let newline = source.endsWith('\n')
  if (newline) lines.pop()
  let shift = 0
  for (const hunk of hunks) {
    const oldLines = []
    const newLines = []
    let last = ' '
    for (const l of hunk.lines) {
      if (l.startsWith('\\')) {
        if (last !== '-') newline = false
        continue
      }
      last = l[0]
      if (last === ' ' || last === '-') oldLines.push(l.slice(1))
      if (last === ' ' || last === '+') newLines.push(l.slice(1))
      if (last === '+') newline = true
    }
    // Для фрагмента без старых строк номер в заголовке — строка, после которой вставлять.
    const at = (oldLines.length === 0 ? hunk.oldStart : hunk.oldStart - 1) + shift
    for (let i = 0; i < oldLines.length; i++) {
      if (lines[at + i] !== oldLines[i]) {
        throw new Error(`${where}: фрагмент @@ -${hunk.oldStart} не совпал в строке ${at + i + 1}`)
      }
    }
    lines.splice(at, oldLines.length, ...newLines)
    shift += newLines.length - oldLines.length
  }
  return lines.join('\n') + (newline ? '\n' : '')
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

function main() {
  const args = process.argv.slice(2)
  const check = args.includes('--check')
  const source = args.find((a) => !a.startsWith('--'))
  if (!source) {
    console.error('Нужен каталог с архивами после npm pack (см. README.md).')
    process.exit(1)
  }

  // 1. Архивы: контрольные суммы и нужные файлы.
  const tree = new Map()
  for (const pkg of PACKAGES) {
    const file = path.join(source, pkg.tarball)
    const data = fs.readFileSync(file)
    const sum = sha256(data)
    if (sum !== pkg.sha256) throw new Error(`${pkg.tarball}: SHA-256 ${sum}, ожидалось ${pkg.sha256}`)
    const entries = untar(gunzipSync(data))
    for (const f of pkg.files) {
      const body = entries.get(`package/${f}`)
      if (!body) throw new Error(`${pkg.tarball}: нет файла package/${f}`)
      tree.set(`${pkg.dir}/${f}`, body.toString('utf8'))
    }
    console.log(`${pkg.tarball}: SHA-256 совпала, файлов взято: ${pkg.files.length}`)
  }

  // 2. Заплатки по порядку имён.
  const patchDir = path.join(HERE, 'patches')
  const patches = fs.readdirSync(patchDir).filter((n) => n.endsWith('.patch')).sort()
  for (const name of patches) {
    for (const f of parsePatch(fs.readFileSync(path.join(patchDir, name), 'utf8'))) {
      if (f.from !== f.to) throw new Error(`${name}: переименование файлов не поддерживается`)
      const text = tree.get(f.from)
      if (text === undefined) throw new Error(`${name}: файл ${f.from} не из списка`)
      tree.set(f.from, applyHunks(text, f.hunks, `${name}, ${f.from}`))
    }
    console.log(`наложена ${name}`)
  }

  // 3. Запись или сравнение.
  let differ = 0
  for (const [rel, text] of [...tree.entries()].sort()) {
    const target = path.join(HERE, rel)
    if (check) {
      const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null
      const same = current === text
      if (!same) differ++
      console.log(`${same ? 'совпадает ' : 'ОТЛИЧАЕТСЯ'} ${rel}  sha256 ${sha256(Buffer.from(text, 'utf8')).slice(0, 16)}`)
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, text)
      console.log(`записан ${rel}`)
    }
  }
  if (check && differ > 0) {
    console.log(`Расхождений: ${differ}`)
    process.exit(2)
  }
}

try {
  main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
