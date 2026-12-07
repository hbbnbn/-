import { describe, expect, it } from 'vitest'
import { isoFromJd, jdFromIso } from '../src/core/time'
import { EVAS, FLAG_INTERVALS, VISITORS, complexAt, flagMaskAt, flagsAt, hasFlag, type Port } from '../src/sim/timeline'

function at(iso: string) {
  return complexAt(jdFromIso(iso))
}

function addOns(iso: string): [number, number, number] {
  const flags = flagsAt(jdFromIso(iso))
  const count = (side: string) => [1, 2].filter((i) => flags.has(`addon.${side}.${i}`)).length
  return [count('dorsal'), count('starboard'), count('port')]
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
    // (b) «мёртвая станция»: экипаж «Союза Т-13» на борту с 8 июня, питания ещё нет.
    const b = at('1985-06-10T00:00:00Z')
    expect([b.front?.id, b.aft]).toEqual(['soyuz-t13', null])
    expect(hasFlag(flagMaskAt(jdFromIso('1985-06-10T00:00:00Z')), 'power.off')).toBe(true)
    expect(hasFlag(flagMaskAt(jdFromIso('1985-03-01T00:00:00Z')), 'power.off')).toBe(true)
    expect(hasFlag(flagMaskAt(jdFromIso('1985-07-01T00:00:00Z')), 'power.off')).toBe(false)
    expect(addOns('1985-06-10T00:00:00Z')).toEqual([2, 2, 0])
    // (c) конец сентября 1985 г.: два «Союза Т», затем передний узел свободен до «Космоса-1686».
    const c = at('1985-09-20T00:00:00Z')
    expect([c.front?.id, c.aft?.id]).toEqual(['soyuz-t13', 'soyuz-t14'])
    expect(addOns('1985-09-20T00:00:00Z')).toEqual([2, 2, 2])
    expect(flagsAt(jdFromIso('1985-09-20T00:00:00Z')).has('collector.dust')).toBe(true)
    const c2 = at('1985-09-28T00:00:00Z')
    expect([c2.front, c2.aft?.id]).toEqual([null, 'soyuz-t14'])
    const c3 = at('1985-10-15T00:00:00Z')
    expect([c3.front?.id, c3.aft?.id]).toEqual(['kosmos-1686', 'soyuz-t14'])
    // (d) май 1986 г.: ТКС спереди, «Союз Т-15» сзади, ферма УРС у люка между выходами 12 и 13.
    const d = at('1986-05-29T12:00:00Z')
    expect([d.front?.id, d.aft?.id, d.eva]).toEqual(['kosmos-1686', 'soyuz-t15', null])
    const flagsD = flagsAt(jdFromIso('1986-05-29T12:00:00Z'))
    expect(flagsD.has('urs') && flagsD.has('boss') && !flagsD.has('collector.dust') && !flagsD.has('istok')).toBe(true)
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

  it('маска признаков и набор строк согласованы', () => {
    const jd = jdFromIso('1986-06-10T00:00:00Z')
    const mask = flagMaskAt(jd)
    const flags = flagsAt(jd)
    for (const f of FLAG_INTERVALS) expect(hasFlag(mask, f.flag)).toBe(flags.has(f.flag))
    expect(flags.has('microdeformator') && flags.has('ladder.aft') && !flags.has('urs')).toBe(true)
    expect(flagsAt(jdFromIso('1982-05-01T00:00:00Z')).size).toBe(0)
  })
})
