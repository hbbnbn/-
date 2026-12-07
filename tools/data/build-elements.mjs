#!/usr/bin/env node
/**
 * Готовит архив исторических орбитальных элементов «Салюта-7» (объект 13138) для сборки.
 *
 *   node tools/data/build-elements.mjs <исходный файл> [public/assets/data/salyut7-elements.bin]
 *
 * Исходный файл — архив двухстрочных элементов, собранный Дж. Макдауэллом:
 *   https://planet4589.org/space/elements/13100/S13138
 * (4286 наборов с 19 апреля 1982 г. по 7 февраля 1991 г.; сами элементы — данные Космического
 * командования США, общественное достояние). Исходный файл в репозиторий не кладётся.
 *
 * Результат — массив чисел двойной точности, по девять на набор, по возрастанию эпохи:
 *   юлианская дата эпохи (UTC); среднее движение, об/сут; эксцентриситет; наклонение, °;
 *   долгота восходящего узла, °; аргумент перигея, °; средняя аномалия, °;
 *   половина первой производной среднего движения, об/сут² (как записано в элементах); B*.
 *
 * Отбрасываются: наборы с наклонением, далёким от 51,6° (чужой объект), и повторы эпохи.
 */
import fs from 'node:fs'
import path from 'node:path'

const [, , input, output = 'public/assets/data/salyut7-elements.bin'] = process.argv
if (!input) {
  console.error('Укажите путь к исходному файлу элементов')
  process.exit(1)
}

/** Поле вида « 14999-3» или «-12345-4»: мантисса с подразумеваемой десятичной точкой и порядок. */
function exponentField(text) {
  const t = text.trim()
  if (t === '') return 0
  // Знак порядка иногда заменён пробелом: « 00000 0».
  const m = /^([+-]?)(\d+)\s*([+-]?)(\d)$/.exec(t)
  if (!m) throw new Error(`Не разобрано поле «${text}»`)
  return Number(`${m[1]}0.${m[2]}e${m[3]}${m[4]}`)
}

function julianDate(year, dayOfYear) {
  const y = year - 1
  const a = Math.floor(y / 100)
  const b = 2 - a + Math.floor(a / 4)
  // 0 января года: день года 1,0 соответствует 1 января 00:00.
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * 14) + 1 + b - 1524.5 + dayOfYear - 1
}

const lines = fs.readFileSync(input, 'latin1').split(/\r?\n/)
const sets = []
for (let i = 0; i + 1 < lines.length; i++) {
  const l1 = lines[i]
  const l2 = lines[i + 1]
  if (!l1.startsWith('1 13138') || !l2.startsWith('2 13138')) continue
  const yy = Number(l1.slice(18, 20))
  const year = yy >= 57 ? 1900 + yy : 2000 + yy
  const set = {
    epochJd: julianDate(year, Number(l1.slice(20, 32))),
    meanMotion: Number(l2.slice(52, 63)),
    eccentricity: Number(`0.${l2.slice(26, 33).trim()}`),
    inclination: Number(l2.slice(8, 16)),
    raan: Number(l2.slice(17, 25)),
    argp: Number(l2.slice(34, 42)),
    meanAnomaly: Number(l2.slice(43, 51)),
    meanMotionDotHalf: Number(l1.slice(33, 43)),
    bstar: exponentField(l1.slice(53, 61)),
  }
  if (Object.values(set).some((v) => !Number.isFinite(v))) throw new Error(`Нечисловое поле в наборе:\n${l1}\n${l2}`)
  sets.push(set)
  i++
}

sets.sort((a, b) => a.epochJd - b.epochJd)
const kept = []
let droppedInclination = 0
let droppedDuplicates = 0
for (const set of sets) {
  if (Math.abs(set.inclination - 51.6) > 0.3) {
    droppedInclination++
    continue
  }
  const prev = kept[kept.length - 1]
  if (prev && set.epochJd - prev.epochJd < 1e-6) {
    droppedDuplicates++
    continue
  }
  kept.push(set)
}

const data = new Float64Array(kept.length * 9)
kept.forEach((s, i) => {
  data.set([s.epochJd, s.meanMotion, s.eccentricity, s.inclination, s.raan, s.argp, s.meanAnomaly, s.meanMotionDotHalf, s.bstar], i * 9)
})
fs.mkdirSync(path.dirname(output), { recursive: true })
fs.writeFileSync(output, Buffer.from(data.buffer))
console.log(
  `Наборов в исходном файле: ${sets.length}; отброшено по наклонению: ${droppedInclination}, повторов эпохи: ${droppedDuplicates}; записано: ${kept.length} (${data.byteLength} байт) → ${output}`,
)
