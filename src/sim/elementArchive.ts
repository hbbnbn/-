/**
 * Орбита станции по историческим орбитальным элементам.
 *
 * Архив — несколько тысяч наборов двухстрочных элементов объекта 13138 за 1982–1991 гг.
 * (см. tools/data/build-elements.mjs). Положение на произвольный момент получается моделью SGP4,
 * для которой эти элементы и предназначены. Так место станции над Землёй, восходы и заходы Солнца
 * в моменты исторических событий получаются настоящими.
 *
 * Между соседними наборами движение должно быть непрерывным: скачок положения даже на несколько
 * километров выглядел бы как рывок Земли под станцией. Поэтому на каждом промежутке два набора
 * сшиваются:
 *   - если их прогнозы расходятся мало, положение плавно переходит от одного к другому на всём промежутке;
 *   - если расходятся сильно (между наборами был манёвр), переход делается коротким и ставится в тот
 *     момент, когда прогнозы ближе всего друг к другу, — это и есть приблизительное время манёвра.
 *
 * Система координат результата — TEME (истинный экватор, средняя точка равноденствия даты);
 * от принятой в проекте ECI она отличается на нутацию, не более 0,005°.
 */

import { json2satrec, sgp4, type SatRec } from 'satellite.js'
import { Vector3 } from 'three'
import { SECONDS_PER_DAY } from '../core/constants'
import { isoFromJd } from '../core/time'
import type { OrbitSource, OrbitState } from './orbit'

export interface ElementSet {
  /** Эпоха, юлианская дата (UTC). */
  epochJd: number
  /** Среднее движение, оборотов в сутки. */
  meanMotion: number
  eccentricity: number
  /** Углы в градусах. */
  inclination: number
  raan: number
  argp: number
  meanAnomaly: number
  /** Половина первой производной среднего движения, об/сут² (как в двухстрочных элементах). */
  meanMotionDotHalf: number
  bstar: number
}

/** Как сшиты два соседних набора. */
interface Seam {
  /** Начало и конец перехода, юлианские даты. */
  start: number
  end: number
  /** Наибольшее расхождение прогнозов двух наборов на промежутке, м. */
  maxSeparation: number
  /** Расхождение в середине перехода, м. */
  seamSeparation: number
}

const FIELDS = 9
/** Если прогнозы соседних наборов расходятся меньше, переход растягивается на весь промежуток, м. */
const SMOOTH_SEPARATION = 30e3
/** Полуширина короткого перехода у манёвра, сутки (15 минут). */
const SHORT_BLEND = 15 / 1440
/** Шаг поиска момента наибольшего сближения прогнозов, сутки (4 минуты). */
const SEARCH_STEP = 4 / 1440

const _a: OrbitState = { position: new Vector3(), velocity: new Vector3() }
const _b: OrbitState = { position: new Vector3(), velocity: new Vector3() }

export class ElementArchive implements OrbitSource {
  readonly count: number
  private readonly records = new Map<number, SatRec>()
  private readonly seams = new Map<number, Seam>()

  /** `data` — массив из tools/data/build-elements.mjs: по девять чисел на набор, по возрастанию эпохи. */
  constructor(private readonly data: Float64Array) {
    if (data.length === 0 || data.length % FIELDS !== 0) throw new Error('Архив элементов пуст или повреждён')
    this.count = data.length / FIELDS
    for (let i = 1; i < this.count; i++) {
      if (!(this.epoch(i) > this.epoch(i - 1))) throw new Error(`Архив элементов не упорядочен по эпохе (набор ${i})`)
    }
  }

  static fromBuffer(buffer: ArrayBuffer): ElementArchive {
    return new ElementArchive(new Float64Array(buffer))
  }

  /** Эпоха набора с номером `index`, юлианская дата. */
  epoch(index: number): number {
    return this.data[index * FIELDS]!
  }

  get firstEpoch(): number {
    return this.epoch(0)
  }

  get lastEpoch(): number {
    return this.epoch(this.count - 1)
  }

  set(index: number): ElementSet {
    const d = this.data
    const o = index * FIELDS
    if (index < 0 || index >= this.count) throw new RangeError(`Нет набора ${index}`)
    return {
      epochJd: d[o]!,
      meanMotion: d[o + 1]!,
      eccentricity: d[o + 2]!,
      inclination: d[o + 3]!,
      raan: d[o + 4]!,
      argp: d[o + 5]!,
      meanAnomaly: d[o + 6]!,
      meanMotionDotHalf: d[o + 7]!,
      bstar: d[o + 8]!,
    }
  }

  /** Номер последнего набора с эпохой не позже `jd`; −1, если момент раньше первого набора. */
  indexAt(jd: number): number {
    let lo = 0
    let hi = this.count - 1
    if (jd < this.epoch(0)) return -1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.epoch(mid) <= jd) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  private record(index: number): SatRec {
    let rec = this.records.get(index)
    if (!rec) {
      const s = this.set(index)
      rec = json2satrec({
        OBJECT_NAME: 'SALYUT 7',
        OBJECT_ID: '1982-033A',
        NORAD_CAT_ID: 13138,
        EPOCH: isoFromJd(s.epochJd),
        MEAN_MOTION: s.meanMotion,
        ECCENTRICITY: s.eccentricity,
        INCLINATION: s.inclination,
        RA_OF_ASC_NODE: s.raan,
        ARG_OF_PERICENTER: s.argp,
        MEAN_ANOMALY: s.meanAnomaly,
        MEAN_MOTION_DOT: s.meanMotionDotHalf,
        MEAN_MOTION_DDOT: 0,
        BSTAR: s.bstar,
        EPHEMERIS_TYPE: 0,
        CLASSIFICATION_TYPE: 'U',
        ELEMENT_SET_NO: 999,
        REV_AT_EPOCH: 0,
      } as unknown as Parameters<typeof json2satrec>[0])
      // Небольшой кеш: при обычном течении времени нужны два соседних набора.
      if (this.records.size > 64) this.records.clear()
      this.records.set(index, rec)
    }
    return rec
  }

  /** Прогноз одного набора на момент `jd`. Возвращает false, если модель не дала решения. */
  propagateSet(index: number, jd: number, out: OrbitState): boolean {
    const minutes = (jd - this.epoch(index)) * 1440
    const result = sgp4(this.record(index), minutes)
    if (!result) return false
    const { position: p, velocity: v } = result
    out.position.set(p.x * 1e3, p.y * 1e3, p.z * 1e3)
    out.velocity.set(v.x * 1e3, v.y * 1e3, v.z * 1e3)
    return Number.isFinite(out.position.x + out.position.y + out.position.z)
  }

  private separation(index: number, jd: number): number {
    const okA = this.propagateSet(index, jd, _a)
    const okB = this.propagateSet(index + 1, jd, _b)
    return okA && okB ? _a.position.distanceTo(_b.position) : Infinity
  }

  /** Шов между наборами `index` и `index + 1`. */
  private seam(index: number): Seam {
    let seam = this.seams.get(index)
    if (seam) return seam
    const ta = this.epoch(index)
    const tb = this.epoch(index + 1)
    const steps = Math.max(2, Math.min(4000, Math.ceil((tb - ta) / SEARCH_STEP)))
    let maxSeparation = 0
    let best = Infinity
    let bestT = (ta + tb) / 2
    for (let i = 0; i <= steps; i++) {
      const t = ta + ((tb - ta) * i) / steps
      const d = this.separation(index, t)
      if (d === Infinity) continue
      if (d > maxSeparation) maxSeparation = d
      if (d < best) {
        best = d
        bestT = t
      }
    }
    if (maxSeparation <= SMOOTH_SEPARATION || best === Infinity) {
      seam = { start: ta, end: tb, maxSeparation, seamSeparation: best }
    } else {
      const half = Math.min(SHORT_BLEND, (tb - ta) / 2)
      const centre = Math.min(tb - half, Math.max(ta + half, bestT))
      seam = { start: centre - half, end: centre + half, maxSeparation, seamSeparation: best }
    }
    if (this.seams.size > 256) this.seams.clear()
    this.seams.set(index, seam)
    return seam
  }

  /** Сведения о сшивке наборов вокруг момента `jd` — для проверок и диагностики. */
  seamInfo(jd: number): { index: number; start: number; end: number; maxSeparation: number; seamSeparation: number } | null {
    const k = this.indexAt(jd)
    if (k < 0 || k >= this.count - 1) return null
    return { index: k, ...this.seam(k) }
  }

  /** Положение и скорость центра масс станции на момент `jd`, м и м/с. */
  stateAt(jd: number, out: OrbitState): OrbitState {
    const k = this.indexAt(jd)
    if (k < 0) {
      this.propagateSet(0, jd, out)
      return out
    }
    if (k >= this.count - 1) {
      this.propagateSet(this.count - 1, jd, out)
      return out
    }
    const seam = this.seam(k)
    if (jd <= seam.start) {
      if (!this.propagateSet(k, jd, out)) this.propagateSet(k + 1, jd, out)
      return out
    }
    if (jd >= seam.end) {
      if (!this.propagateSet(k + 1, jd, out)) this.propagateSet(k, jd, out)
      return out
    }
    const okA = this.propagateSet(k, jd, _a)
    const okB = this.propagateSet(k + 1, jd, _b)
    if (!okA || !okB) {
      const src = okA ? _a : _b
      out.position.copy(src.position)
      out.velocity.copy(src.velocity)
      return out
    }
    // Плавный переход: вес и его производная равны нулю на концах, поэтому скорость непрерывна.
    const span = seam.end - seam.start
    const w = (jd - seam.start) / span
    const s = w * w * (3 - 2 * w)
    const sDot = (6 * w * (1 - w)) / (span * SECONDS_PER_DAY)
    out.position.copy(_a.position).lerp(_b.position, s)
    out.velocity.copy(_a.velocity).lerp(_b.velocity, s)
    out.velocity.x += (_b.position.x - _a.position.x) * sDot
    out.velocity.y += (_b.position.y - _a.position.y) * sDot
    out.velocity.z += (_b.position.z - _a.position.z) * sDot
    return out
  }
}
