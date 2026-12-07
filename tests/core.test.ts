import { describe, expect, it } from 'vitest'
import { DEG, RAD } from '../src/core/constants'
import { Rng, hashString, rngFor } from '../src/core/random'
import { SimClock, gmst, isoFromJd, jdFromIso, julianDate, wrapPi, wrapTau } from '../src/core/time'

describe('время', () => {
  it('юлианская дата совпадает с эталонами Meeus', () => {
    expect(julianDate(2000, 1, 1, 12)).toBe(2451545.0)
    expect(julianDate(1987, 4, 10)).toBe(2446895.5)
    expect(julianDate(1957, 10, 4, 19, 26, 24)).toBeCloseTo(2436116.31, 6)
    expect(julianDate(1984, 7, 25, 14, 55)).toBeCloseTo(jdFromIso('1984-07-25T14:55:00Z'), 8)
  })

  it('преобразование ISO туда и обратно', () => {
    const jd = jdFromIso('1985-06-08T08:50:00Z')
    expect(isoFromJd(jd)).toBe('1985-06-08T08:50:00.000Z')
  })

  it('звёздное время: Meeus, примеры 12.a и 12.b', () => {
    // 1987-04-10 0h UT: 13h10m46.3668s
    const expected0 = (13 + 10 / 60 + 46.3668 / 3600) * 15
    expect(gmst(julianDate(1987, 4, 10)) * RAD).toBeCloseTo(expected0, 4)
    // 1987-04-10 19:21:00 UT: 8h34m57.0896s
    const expected1 = (8 + 34 / 60 + 57.0896 / 3600) * 15
    expect(gmst(julianDate(1987, 4, 10, 19, 21, 0)) * RAD).toBeCloseTo(expected1, 4)
  })

  it('часы модели: ускорение и перенос эпохи', () => {
    const clock = new SimClock(julianDate(1984, 7, 25))
    clock.rate = 100
    const steps = clock.advance(0.5)
    expect(steps).toBe(6000)
    expect(clock.t).toBe(50)
    const jd = clock.jd
    clock.rebase()
    expect(clock.t).toBe(0)
    expect(clock.jd).toBe(jd)
  })

  it('приведение углов', () => {
    expect(wrapTau(-0.1)).toBeCloseTo(2 * Math.PI - 0.1, 12)
    expect(wrapPi(190 * DEG) * RAD).toBeCloseTo(-170, 9)
    expect(wrapPi(-190 * DEG) * RAD).toBeCloseTo(170, 9)
  })
})

describe('случайность', () => {
  it('одно зерно даёт одну последовательность', () => {
    const a = rngFor('salyut7.pho.evaHatch')
    const b = rngFor('salyut7.pho.evaHatch')
    for (let i = 0; i < 100; i++) expect(a.uint32()).toBe(b.uint32())
  })

  it('разные идентификаторы дают разные последовательности', () => {
    const a = rngFor('salyut7.ro.handrail.01')
    const b = rngFor('salyut7.ro.handrail.02')
    let same = 0
    for (let i = 0; i < 100; i++) if (a.uint32() === b.uint32()) same++
    expect(same).toBe(0)
    expect(hashString('a')).not.toBe(hashString('b'))
  })

  it('равномерность и границы', () => {
    const rng = new Rng(12345)
    let sum = 0
    const n = 20000
    for (let i = 0; i < n; i++) {
      const x = rng.float()
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
      sum += x
    }
    expect(sum / n).toBeGreaterThan(0.49)
    expect(sum / n).toBeLessThan(0.51)
  })

  it('нормальное распределение имеет заданные параметры', () => {
    const rng = new Rng('normal')
    const n = 20000
    let sum = 0
    let sq = 0
    for (let i = 0; i < n; i++) {
      const x = rng.normal(2, 0.5)
      sum += x
      sq += x * x
    }
    const mean = sum / n
    const sigma = Math.sqrt(sq / n - mean * mean)
    expect(mean).toBeCloseTo(2, 1)
    expect(sigma).toBeCloseTo(0.5, 1)
  })

  it('дочерние генераторы независимы и воспроизводимы', () => {
    const a = new Rng('root').fork('child')
    const b = new Rng('root').fork('child')
    const c = new Rng('root').fork('other')
    const va = a.float()
    expect(va).toBe(b.float())
    expect(va).not.toBe(c.float())
  })
})
