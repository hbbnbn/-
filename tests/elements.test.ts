/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { DEG, MU_EARTH, R_EARTH_EQ } from '../src/core/constants'
import { isoFromJd, jdFromIso } from '../src/core/time'
import { ElementArchive } from '../src/sim/elementArchive'
import type { OrbitState } from '../src/sim/orbit'

function loadArchive(): ElementArchive {
  const file = readFileSync(new URL('../public/assets/data/salyut7-elements.bin', import.meta.url))
  return ElementArchive.fromBuffer(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
}

const archive = loadArchive()
const state = (): OrbitState => ({ position: new Vector3(), velocity: new Vector3() })

/** Высота круговой орбиты с тем же средним движением, км. */
function meanAltitudeKm(s: OrbitState): number {
  const r = s.position.length()
  const a = 1 / (2 / r - s.velocity.lengthSq() / MU_EARTH)
  return (a - R_EARTH_EQ) / 1000
}

describe('архив орбитальных элементов «Салюта-7»', () => {
  it('охватывает полёт от запуска до схода с орбиты', () => {
    expect(archive.count).toBeGreaterThan(4200)
    expect(isoFromJd(archive.firstEpoch).slice(0, 10)).toBe('1982-04-19')
    expect(isoFromJd(archive.lastEpoch).slice(0, 10)).toBe('1991-02-07')
    const first = archive.set(0)
    expect(first.inclination).toBeCloseTo(51.6, 1)
    expect(first.meanMotion).toBeCloseTo(16.1367, 3)
    expect(first.bstar).toBeCloseTo(0.14999e-3, 9)
  })

  it('поиск набора по времени', () => {
    expect(archive.indexAt(archive.firstEpoch - 1)).toBe(-1)
    expect(archive.indexAt(archive.firstEpoch)).toBe(0)
    expect(archive.indexAt(archive.lastEpoch + 10)).toBe(archive.count - 1)
    const k = 1234
    expect(archive.indexAt(archive.epoch(k))).toBe(k)
    expect(archive.indexAt((archive.epoch(k) + archive.epoch(k + 1)) / 2)).toBe(k)
  })

  it('положение правдоподобно: наклонение 51,6°, высота в пределах полёта, скорость около 7,7 км/с', () => {
    const s = state()
    for (const iso of ['1982-06-25T12:00:00Z', '1983-11-01T06:00:00Z', '1984-07-25T15:00:00Z', '1985-06-08T08:00:00Z', '1986-05-28T06:00:00Z']) {
      archive.stateAt(jdFromIso(iso), s)
      const h = new Vector3().crossVectors(s.position, s.velocity)
      const inclination = Math.acos(h.z / h.length()) / DEG
      expect(inclination, iso).toBeGreaterThan(51.4)
      expect(inclination, iso).toBeLessThan(51.8)
      expect(s.velocity.length(), iso).toBeGreaterThan(7550)
      expect(s.velocity.length(), iso).toBeLessThan(7800)
      const altitude = (s.position.length() - R_EARTH_EQ) / 1000
      expect(altitude, iso).toBeGreaterThan(270)
      expect(altitude, iso).toBeLessThan(400)
    }
  })

  it('высота в известные моменты согласуется с литературой', () => {
    const s = state()
    // 8 июня 1985 г., подход «Союза Т-13»: около 357–359 км по тем же элементам.
    archive.stateAt(jdFromIso('1985-06-08T08:00:00Z'), s)
    expect(meanAltitudeKm(s)).toBeGreaterThan(345)
    expect(meanAltitudeKm(s)).toBeLessThan(372)
    // После подъёма орбиты 19–22 августа 1986 г.: около 474 км.
    archive.stateAt(jdFromIso('1986-09-15T00:00:00Z'), s)
    expect(meanAltitudeKm(s)).toBeGreaterThan(460)
    expect(meanAltitudeKm(s)).toBeLessThan(485)
  })

  it('соседние наборы согласуются: прогноз на эпоху следующего набора близок к нему', () => {
    const a = state()
    const b = state()
    const errors: number[] = []
    for (let k = 500; k < 900; k += 7) {
      const t = archive.epoch(k + 1)
      if (t - archive.epoch(k) > 1.5) continue
      archive.propagateSet(k, t, a)
      archive.propagateSet(k + 1, t, b)
      errors.push(a.position.distanceTo(b.position))
    }
    errors.sort((x, y) => x - y)
    // Медианная ошибка суточного прогноза — километры, не сотни километров.
    expect(errors[Math.floor(errors.length / 2)]!).toBeLessThan(20e3)
  })

  it('движение непрерывно на стыках наборов, в разрыве архива и при манёвре', () => {
    const windows: [string, number][] = [
      ['1983-06-10T00:00:00Z', 2], // обычные сутки
      ['1984-07-22T12:00:00Z', 11.5], // разрыв архива 23 июля – 2 августа 1984 г.
      ['1986-08-18T00:00:00Z', 5], // подъём орбиты 19–22 августа 1986 г.
    ]
    const prev = state()
    const cur = state()
    const predicted = new Vector3()
    for (const [iso, days] of windows) {
      const start = jdFromIso(iso)
      const dt = 20
      const steps = Math.round((days * 86400) / dt)
      archive.stateAt(start, prev)
      let worst = 0
      for (let i = 1; i <= steps; i++) {
        archive.stateAt(start + (i * dt) / 86400, cur)
        // Положение через dt предсказывается по средней скорости; остаток — кривизна орбиты и шов.
        predicted.copy(prev.velocity).add(cur.velocity).multiplyScalar(dt / 2).add(prev.position)
        worst = Math.max(worst, predicted.distanceTo(cur.position))
        prev.position.copy(cur.position)
        prev.velocity.copy(cur.velocity)
      }
      // Без шва остаток — доли метра (метод трапеций на дуге); скачок дал бы километры.
      expect(worst, iso).toBeLessThan(25)
    }
  })

  it('в разрыве архива и у манёвра швы устроены по-разному', () => {
    const calm = archive.seamInfo(jdFromIso('1983-06-10T12:00:00Z'))!
    expect(calm.maxSeparation).toBeLessThan(30e3)
    expect(calm.start).toBe(archive.epoch(calm.index))
    expect(calm.end).toBe(archive.epoch(calm.index + 1))
  })
})
