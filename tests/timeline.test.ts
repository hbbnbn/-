import { describe, expect, it } from 'vitest'
import { isoFromJd, jdFromIso } from '../src/core/time'
import { EVAS, FLAG_INTERVALS, FLAG_NAMES, VISITORS, complexAt, flagMaskAt, flagsAt, hasFlag, type Port } from '../src/sim/timeline'

function at(iso: string) {
  return complexAt(jdFromIso(iso))
}

function addOns(iso: string): [number, number, number] {
  const flags = flagsAt(jdFromIso(iso))
  const count = (side: string) => [1, 2].filter((i) => flags.has(`addon.${side}.${i}`)).length
  return [count('dorsal'), count('starboard'), count('port')]
}

/** Верен ли признак в момент. */
function has(flag: string, iso: string): boolean {
  return flagsAt(jdFromIso(iso)).has(flag)
}

/** Интервалы признака в ленте. */
function intervalsOf(flag: string) {
  return FLAG_INTERVALS.filter((f) => f.flag === flag)
}

/** Длительность выхода от открытия до закрытия люка, мин. */
function evaMinutes(n: number): number {
  const e = EVAS[n - 1]!
  return Math.round((jdFromIso(e.close) - jdFromIso(e.open)) * 1440)
}

describe('лента времени комплекса (досье 03)', () => {
  it('стоянки корректны и на одном узле не пересекаются', () => {
    for (const port of ['front', 'aft'] as Port[]) {
      const stays = VISITORS.flatMap((v) => v.stays.filter((s) => s.port === port).map((s) => ({ v: v.id, from: jdFromIso(s.from), to: jdFromIso(s.to) })))
      stays.sort((a, b) => a.from - b.from)
      for (const s of stays) expect(s.to, s.v).toBeGreaterThan(s.from)
      for (let i = 1; i < stays.length; i++) expect(stays[i]!.from, `${stays[i - 1]!.v} → ${stays[i]!.v}`).toBeGreaterThanOrEqual(stays[i - 1]!.to)
    }
  })

  it('снимки состава из раздела 3', () => {
    // (a) 25 июля 1984 г., выход Джанибекова и Савицкой.
    const a = at('1984-07-25T15:10:00Z')
    expect([a.front?.id, a.aft?.id, a.eva?.n]).toEqual(['soyuz-t11', 'soyuz-t12', 9])
    expect(addOns('1984-07-25T15:10:00Z')).toEqual([2, 2, 0])
    expect(has('ladder.aft', '1984-07-25T15:10:00Z')).toBe(true)
    // (b) «мёртвая станция»: экипаж «Союза Т-13» на борту с 8 июня, питания ещё нет.
    const b = at('1985-06-10T00:00:00Z')
    expect([b.front?.id, b.aft]).toEqual(['soyuz-t13', null])
    expect(hasFlag(flagMaskAt(jdFromIso('1985-06-10T00:00:00Z')), 'power.off')).toBe(true)
    expect(hasFlag(flagMaskAt(jdFromIso('1985-03-01T00:00:00Z')), 'power.off')).toBe(true)
    expect(hasFlag(flagMaskAt(jdFromIso('1985-07-01T00:00:00Z')), 'power.off')).toBe(false)
    // Батареи не следят за Солнцем весь снимок (b), до 18 июня (досье 03, раздел 3), хотя питание уже вернули.
    expect(has('array.frozen', '1985-06-10T00:00:00Z')).toBe(true)
    expect(has('power.off', '1985-06-12T00:00:00Z')).toBe(false)
    expect(has('array.frozen', '1985-06-12T00:00:00Z')).toBe(true)
    expect(has('array.frozen', '1985-07-01T00:00:00Z')).toBe(false)
    expect(addOns('1985-06-10T00:00:00Z')).toEqual([2, 2, 0])
    expect(has('ladder.aft', '1985-06-10T00:00:00Z')).toBe(false)
    // (c) конец сентября 1985 г.: два «Союза Т», затем передний узел свободен до «Космоса-1686».
    const c = at('1985-09-20T00:00:00Z')
    expect([c.front?.id, c.aft?.id]).toEqual(['soyuz-t13', 'soyuz-t14'])
    expect(addOns('1985-09-20T00:00:00Z')).toEqual([2, 2, 2])
    expect(has('collector.dust', '1985-09-20T00:00:00Z')).toBe(true)
    expect(has('sample.solarcell', '1985-09-20T00:00:00Z')).toBe(true)
    expect(has('ladder.aft', '1985-09-20T00:00:00Z')).toBe(false)
    const c2 = at('1985-09-28T00:00:00Z')
    expect([c2.front, c2.aft?.id]).toEqual([null, 'soyuz-t14'])
    const c3 = at('1985-10-15T00:00:00Z')
    expect([c3.front?.id, c3.aft?.id]).toEqual(['kosmos-1686', 'soyuz-t14'])
    // (d) май 1986 г.: ТКС спереди, «Союз Т-15» сзади, контейнер УРС на стенде между выходами 12 и 13, фермы нет.
    const d = at('1986-05-29T12:00:00Z')
    expect([d.front?.id, d.aft?.id, d.eva]).toEqual(['kosmos-1686', 'soyuz-t15', null])
    const flagsD = flagsAt(jdFromIso('1986-05-29T12:00:00Z'))
    expect(flagsD.has('urs') && flagsD.has('boss') && !flagsD.has('urs.truss')).toBe(true)
    expect(!flagsD.has('collector.dust') && !flagsD.has('istok') && flagsD.has('sample.solarcell')).toBe(true)
    // Пустая станция: зима 1982/83 г.
    const e = at('1983-01-15T00:00:00Z')
    expect([e.front, e.aft]).toEqual([null, null])
  })

  it('корабли во время каждого выхода совпадают с таблицей выходов (раздел 2.1)', () => {
    // Столбец «Docked FRONT / AFT» таблицы 2.1.
    const expected: Record<number, [string | null, string | null]> = {
      1: ['soyuz-t5', 'progress-14'],
      2: ['soyuz-t9', 'progress-18'],
      3: ['soyuz-t9', 'progress-18'],
      4: ['soyuz-t11', 'progress-20'],
      5: ['soyuz-t11', 'progress-20'],
      6: ['soyuz-t11', 'progress-20'],
      7: ['soyuz-t11', 'progress-20'],
      8: ['soyuz-t11', 'progress-21'],
      9: ['soyuz-t11', 'soyuz-t12'],
      10: ['soyuz-t11', null],
      11: ['soyuz-t13', 'kosmos-1669'],
      12: ['kosmos-1686', 'soyuz-t15'],
      13: ['kosmos-1686', 'soyuz-t15'],
    }
    expect(EVAS).toHaveLength(13)
    for (const e of EVAS) {
      const middle = (jdFromIso(e.open) + jdFromIso(e.close)) / 2
      const state = complexAt(middle)
      expect([state.front?.id ?? null, state.aft?.id ?? null], `выход ${e.n}`).toEqual(expected[e.n])
      expect(state.eva?.n).toBe(e.n)
      expect(jdFromIso(e.close)).toBeGreaterThan(jdFromIso(e.open))
    }
  })

  it('два «Союза Т» одновременно — ровно пять раз (раздел 1.3)', () => {
    const bounds = [...new Set(VISITORS.flatMap((v) => v.stays.flatMap((s) => [jdFromIso(s.from), jdFromIso(s.to)])))].sort((a, b) => a - b)
    const starts: string[] = []
    let inside = false
    for (let i = 0; i + 1 < bounds.length; i++) {
      const s = complexAt((bounds[i]! + bounds[i + 1]!) / 2)
      const both = s.front?.kind === 'soyuzT' && s.aft?.kind === 'soyuzT'
      if (both && !inside) starts.push(isoFromJd(bounds[i]!).slice(0, 16))
      inside = both
    }
    expect(starts).toEqual(['1982-06-25T17:46', '1982-08-20T18:32', '1984-04-04T14:31', '1984-07-18T19:16', '1985-09-18T14:15'])
  })

  it('правило узлов: «Прогрессы» сзади, оба ТКС спереди, три перестыковки «Союзов Т» с паузой 20 мин (резюме 1)', () => {
    expect(VISITORS).toHaveLength(25)
    expect(VISITORS.filter((v) => v.kind === 'soyuzT')).toHaveLength(10)
    expect(VISITORS.filter((v) => v.kind === 'progress')).toHaveLength(13) // «Прогрессы» 13–24 и «Космос-1669»
    for (const v of VISITORS) {
      if (v.kind === 'progress') expect(v.stays.map((s) => s.port), v.id).toEqual(['aft'])
      if (v.kind === 'tks') expect(v.stays.map((s) => s.port), v.id).toEqual(['front'])
    }
    const moved = VISITORS.filter((v) => v.stays.length === 2)
    expect(moved.map((v) => v.id)).toEqual(['soyuz-t7', 'soyuz-t9', 'soyuz-t11'])
    for (const v of moved) {
      expect(v.stays.map((s) => s.port), v.id).toEqual(['aft', 'front'])
      expect((jdFromIso(v.stays[1]!.from) - jdFromIso(v.stays[0]!.to)) * 1440, v.id).toBeCloseTo(20, 3)
    }
    // Двадцать минут перестыковки оба узла свободны (раздел 1.2).
    const gap = at('1982-08-29T14:57:00Z')
    expect([gap.front, gap.aft]).toEqual([null, null])
    expect(at('1982-08-29T14:30:00Z').aft?.id).toBe('soyuz-t7')
    expect(at('1982-08-29T15:30:00Z').front?.id).toBe('soyuz-t7')
    // «Космос-1686» остаётся на переднем узле до входа комплекса в атмосферу 7 февраля 1991 г.
    const tks = VISITORS.find((v) => v.id === 'kosmos-1686')!
    expect(tks.stays[0]!.to.startsWith('1991-02-07')).toBe(true)
    expect(tks.stays[0]!.from).toBe('1985-10-02T10:16Z')
  })
})

describe('выходы в открытый космос (досье 03, разделы 2.1 и 11)', () => {
  it('длительности — официальные от открытия до закрытия люка, всего 48 ч 33 мин', () => {
    const official = [153, 170, 175, 255, 300, 165, 165, 185, 215, 300, 300, 230, 300]
    expect(EVAS.map((e) => evaMinutes(e.n))).toEqual(official)
    expect(official.reduce((a, b) => a + b, 0)).toBe(48 * 60 + 33)
    // Выходы 4–8 и 10 — 22 ч 50 мин, как у Портри и Тревиньо для экипажа 1984 г.
    const crew1984 = [4, 5, 6, 7, 8, 10].reduce((sum, n) => sum + evaMinutes(n), 0)
    expect(crew1984).toBe(22 * 60 + 50)
    // Выход 7 переходит через полночь: 3 мая 23:15 — 4 мая 02:00.
    expect([EVAS[6]!.open, EVAS[6]!.close]).toEqual(['1984-05-03T23:15Z', '1984-05-04T02:00Z'])
  })

  it('порядок выхода: 1 ноября 1983 г. первым вышел Александров (K33), 25 июля 1984 г. — Джанибеков', () => {
    expect(EVAS[1]!.crew.en).toBe('Aleksandrov, Lyakhov')
    expect(EVAS[1]!.crew.ru).toBe('Александров, Ляхов')
    expect(EVAS[0]!.crew.en.startsWith('Lebedev')).toBe(true)
    expect(EVAS[8]!.crew.en).toBe('Dzhanibekov, Savitskaya')
    // Экипажи по таблице 2.1.
    const pairs = EVAS.map((e) => [...e.crew.en.matchAll(/[A-Z][a-z]+/g)].map((m) => m[0]).slice(0, 2).sort())
    expect(pairs.map((p) => p.join('+'))).toEqual([
      'Berezovoy+Lebedev',
      'Aleksandrov+Lyakhov',
      'Aleksandrov+Lyakhov',
      'Kizim+Solovyov',
      'Kizim+Solovyov',
      'Kizim+Solovyov',
      'Kizim+Solovyov',
      'Kizim+Solovyov',
      'Dzhanibekov+Savitskaya',
      'Kizim+Solovyov',
      'Dzhanibekov+Savinykh',
      'Kizim+Solovyov',
      'Kizim+Solovyov',
    ])
  })
})

describe('внешний состав станции по ленте времени (досье 01, раздел 13; досье 03, разделы 2.2–2.6)', () => {
  it('«мёртвая станция»: с потери связи 11 февраля 1985 г.; питание возвращено раньше, чем батареи слушаются команд', () => {
    // 13:20:51 МСК = 10:20:51 UTC — потеря связи (досье 11, раздел 6.2) [B]; что питание пропало и батареи встали
    // тогда же, и час июньских границ — допущения [D].
    const lost = '1985-02-11T10:20:51Z'
    for (const flag of ['power.off', 'array.frozen']) {
      expect(intervalsOf(flag), flag).toHaveLength(1)
      expect(intervalsOf(flag)[0]!.from, flag).toBe(lost)
      expect(has(flag, '1985-02-11T10:20:50Z'), `${flag}: за секунду до потери связи`).toBe(false)
      expect(has(flag, lost), `${flag}: в момент потери связи`).toBe(true)
    }
    expect(has('power.off', '1985-01-01T00:00:00Z')).toBe(false)
    // 10 июня первый блок аккумуляторов поставили на зарядку, 11 июня на посту 1 включили свет (досье 04, раздел 8.1).
    expect(has('power.off', '1985-06-10T12:00:00Z')).toBe(true)
    expect(has('power.off', '1985-06-11T12:00:00Z')).toBe(false)
    // Команды с Земли заработали вечером 13 июня, ориентация — 13–14 июня, вращение 0,3°/с — 18 июня.
    for (const iso of ['1985-06-11T12:00:00Z', '1985-06-13T12:00:00Z', '1985-06-14T12:00:00Z', '1985-06-18T12:00:00Z']) {
      expect(has('array.frozen', iso), iso).toBe(true)
    }
    // С 19 июня — стадия «восстановлена» (досье 04, раздел 8.2); до прилёта «Прогресса-24» 23 июня.
    expect(has('array.frozen', '1985-06-19T12:00:00Z')).toBe(false)
    const frozen = intervalsOf('array.frozen')[0]!
    const power = intervalsOf('power.off')[0]!
    expect(jdFromIso(frozen.to!)).toBeGreaterThan(jdFromIso(power.to!))
    expect(jdFromIso(frozen.to!)).toBeLessThan(jdFromIso(VISITORS.find((v) => v.id === 'progress-24')!.stays[0]!.from))
  })

  it('дополнительные панели: 1983 г. — верхняя, май 1984 г. — азимут 270°, август 1985 г. — азимут 90° (K1)', () => {
    // [верхняя, азимут 270°, азимут 90°]
    expect(addOns('1983-01-15T00:00:00Z')).toEqual([0, 0, 0])
    expect(addOns('1983-11-01T05:00:00Z')).toEqual([0, 0, 0]) // выход 2 идёт, панель ещё ставят
    expect(addOns('1983-11-02T00:00:00Z')).toEqual([1, 0, 0])
    expect(addOns('1983-11-04T00:00:00Z')).toEqual([2, 0, 0])
    expect(addOns('1984-04-30T00:00:00Z')).toEqual([2, 0, 0])
    expect(addOns('1984-05-18T19:00:00Z')).toEqual([2, 0, 0]) // выход 8 идёт
    expect(addOns('1984-05-19T00:00:00Z')).toEqual([2, 2, 0]) // обе панели сразу, батарею повернули изнутри
    expect(addOns('1985-06-20T00:00:00Z')).toEqual([2, 2, 0]) // батарея азимута 90° ещё без панелей
    expect(addOns('1985-08-02T11:00:00Z')).toEqual([2, 2, 0]) // выход 11 идёт
    expect(addOns('1985-08-03T00:00:00Z')).toEqual([2, 2, 2])
    expect(addOns('1986-06-01T00:00:00Z')).toEqual([2, 2, 2])
    // Всего шесть панелей, у каждой батареи — две.
    expect(FLAG_INTERVALS.filter((f) => f.flag.startsWith('addon.')).map((f) => f.flag)).toEqual([
      'addon.dorsal.1',
      'addon.dorsal.2',
      'addon.starboard.1',
      'addon.starboard.2',
      'addon.port.1',
      'addon.port.2',
    ])
  })

  it('телекамера 1983 г. у верхней батареи — только между закрытием люка в выходе 2 и в выходе 3 (оценка [D])', () => {
    expect(intervalsOf('tvcamera.1983').map((f) => [f.from, f.to])).toEqual([[EVAS[1]!.close, EVAS[2]!.close]])
    expect(has('tvcamera.1983', '1983-11-01T05:00:00Z')).toBe(false)
    expect(has('tvcamera.1983', '1983-11-02T00:00:00Z')).toBe(true)
    expect(has('tvcamera.1983', '1983-11-03T05:00:00Z')).toBe(true) // выход 3 идёт
    expect(has('tvcamera.1983', '1983-11-04T00:00:00Z')).toBe(false)
  })

  it('трап у кормы стоял с 23 апреля по 8 августа 1984 г., а не до конца (K27)', () => {
    expect(has('ladder.aft', '1984-04-23T04:00:00Z')).toBe(false) // до открытия люка в выходе 4
    expect(has('ladder.aft', '1984-04-24T00:00:00Z')).toBe(true)
    expect(has('ladder.aft', '1984-05-20T00:00:00Z')).toBe(true) // «до мая» — устаревшее чтение досье 01
    expect(has('ladder.aft', '1984-07-25T15:10:00Z')).toBe(true)
    expect(has('ladder.aft', '1984-08-08T08:00:00Z')).toBe(true) // до начала выхода 10: трап ещё стоит
    expect(has('ladder.aft', '1984-08-08T14:00:00Z')).toBe(false) // «демонтаж трапа» в конце выхода 10
    expect(has('ladder.aft', '1984-09-01T00:00:00Z')).toBe(false)
    expect(has('ladder.aft', '1986-06-10T00:00:00Z')).toBe(false)
    // Начало и конец — по таблице выходов: закрытие люка в выходах 4 и 10.
    expect(intervalsOf('ladder.aft').map((f) => [f.from, f.to])).toEqual([[EVAS[3]!.close, EVAS[9]!.close]])
    expect(EVAS[9]!.close).toBe('1984-08-08T13:46Z')
  })

  it('площадка «Прогресса-20» — пока он у станции; переносная площадка — только в выходе 10', () => {
    const progress20 = VISITORS.find((v) => v.id === 'progress-20')!.stays[0]!
    expect(intervalsOf('progress20.platform').map((f) => [f.from, f.to])).toEqual([[progress20.from, progress20.to]])
    expect(has('progress20.platform', '1984-04-26T05:00:00Z')).toBe(true)
    expect(has('progress20.platform', '1984-05-18T19:00:00Z')).toBe(false)
    expect(intervalsOf('platform.eva10').map((f) => [f.from, f.to])).toEqual([[EVAS[9]!.open, EVAS[9]!.close]])
    expect(has('platform.eva10', '1984-08-08T10:00:00Z')).toBe(true)
    expect(has('platform.eva10', '1984-08-09T00:00:00Z')).toBe(false)
  })

  it('1985 г.: уловитель пыли у люка, образец солнечного элемента — на основной батарее и снят в выходе 13', () => {
    expect(has('collector.dust', '1985-08-01T00:00:00Z')).toBe(false)
    expect(has('collector.dust', '1985-08-03T00:00:00Z')).toBe(true)
    expect(has('collector.dust', '1986-05-28T07:00:00Z')).toBe(false) // снят в первые 15 мин выхода 12
    expect(intervalsOf('collector.dust').map((f) => [f.from, f.to])).toEqual([[EVAS[10]!.close, EVAS[11]!.open]])
    expect(intervalsOf('sample.solarcell').map((f) => [f.from, f.to])).toEqual([[EVAS[10]!.close, EVAS[12]!.close]])
    expect(intervalsOf('sample.solarcell')[0]!.note).toContain('не у люка')
    expect(has('sample.solarcell', '1986-05-29T12:00:00Z')).toBe(true)
    expect(has('sample.solarcell', '1986-06-01T00:00:00Z')).toBe(false)
    // Вырезка четырёх элементов батареи в выходе 10 остаётся навсегда.
    expect(has('array.cut', '1984-08-08T10:00:00Z')).toBe(false)
    expect(has('array.cut', '1985-01-01T00:00:00Z')).toBe(true)
  })

  it('ремонт ОДУ: заплата на АО с конца выхода 7 (4 мая 1984 г.)', () => {
    expect(has('repair.odu', '1984-04-30T00:00:00Z')).toBe(false)
    expect(has('repair.odu', '1984-05-04T12:00:00Z')).toBe(true)
    expect(has('repair.odu', '1985-09-20T00:00:00Z')).toBe(true)
    expect(intervalsOf('repair.odu')[0]!.from).toBe(EVAS[6]!.close)
  })

  it('ферма УРС раскрыта только в выходах 12 и 13; затем закрытый контейнер на стенде без фермы (K30)', () => {
    // Два интервала фермы — ровно открытие и закрытие люка в выходах 12 (28 мая) и 13 (31 мая).
    expect(intervalsOf('urs.truss').map((f) => [f.from, f.to])).toEqual([
      [EVAS[11]!.open, EVAS[11]!.close],
      [EVAS[12]!.open, EVAS[12]!.close],
    ])
    expect(has('urs', '1986-05-27T00:00:00Z')).toBe(false)
    expect(has('urs.truss', '1986-05-27T00:00:00Z')).toBe(false)
    expect(has('urs.truss', '1986-05-28T07:00:00Z')).toBe(true) // выход 12, 15 м
    expect(has('urs.truss', '1986-05-29T12:00:00Z')).toBe(false) // между выходами ферма в контейнере
    expect(has('urs.truss', '1986-05-31T07:00:00Z')).toBe(true) // выход 13, 12 м
    expect(has('urs.truss', '1986-05-31T12:00:00Z')).toBe(false)
    expect(has('urs.truss', '1986-06-10T00:00:00Z')).toBe(false)
    // Стенд с контейнером остаётся до конца ленты.
    expect(has('urs', '1986-05-29T12:00:00Z')).toBe(true)
    expect(has('urs', '1986-06-10T00:00:00Z')).toBe(true)
    expect(has('urs', '1987-01-01T00:00:00Z')).toBe(true)
    expect(has('urs', '1990-01-01T00:00:00Z')).toBe(true)
    // «Исток», «Спираль», «Ресурс» и уловитель сняты в первые 15 мин выхода 12; БОСС и «Микродеформатор» поставлены.
    expect(has('istok', '1986-05-27T00:00:00Z')).toBe(true)
    expect(has('istok', '1986-05-28T07:00:00Z')).toBe(false)
    expect(has('boss', '1986-05-29T12:00:00Z')).toBe(true)
    expect(has('microdeformator', '1986-05-29T12:00:00Z')).toBe(false)
    expect(has('microdeformator', '1986-06-10T00:00:00Z')).toBe(true)
  })

  it('границы признаков — открытие и закрытие люка в таблице выходов, кроме трёх признаков с другими границами', () => {
    const evaTimes = new Set(EVAS.flatMap((e) => [e.open, e.close]))
    const other = new Set(['progress20.platform', 'power.off', 'array.frozen'])
    for (const f of FLAG_INTERVALS) {
      if (f.to) expect(jdFromIso(f.to), `${f.flag}: конец после начала`).toBeGreaterThan(jdFromIso(f.from))
      expect(f.note.trim().length, `${f.flag}: пояснение`).toBeGreaterThan(5)
      if (other.has(f.flag)) continue
      expect(evaTimes.has(f.from), `${f.flag}: начало ${f.from}`).toBe(true)
      if (f.to) expect(evaTimes.has(f.to), `${f.flag}: конец ${f.to}`).toBe(true)
    }
  })

  it('маска признаков и набор строк согласованы', () => {
    const jd = jdFromIso('1986-06-10T00:00:00Z')
    const mask = flagMaskAt(jd)
    const flags = flagsAt(jd)
    for (const f of FLAG_INTERVALS) expect(hasFlag(mask, f.flag)).toBe(flags.has(f.flag))
    // Июнь 1986 г.: «Микродеформатор», стенд УРС и заплата стоят; трапа и фермы уже нет.
    expect(flags.has('microdeformator') && flags.has('urs') && flags.has('repair.odu')).toBe(true)
    expect(flags.has('ladder.aft') || flags.has('urs.truss')).toBe(false)
    expect(flagsAt(jdFromIso('1982-05-01T00:00:00Z')).size).toBe(0)
    // Признаков не больше, чем бит в маске; признак с несколькими интервалами занимает один бит.
    expect(FLAG_NAMES.length).toBeLessThanOrEqual(30)
    expect(new Set(FLAG_NAMES).size).toBe(FLAG_NAMES.length)
    expect(FLAG_NAMES).toContain('urs.truss')
    expect(FLAG_NAMES).toContain('array.frozen')
  })
})
