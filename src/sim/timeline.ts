/**
 * Лента времени комплекса 1982–1986: какие корабли стоят на каких узлах, выходы в открытый космос,
 * что и когда появлялось снаружи станции. Источник — досье 03 (разделы 1.1, 1.2, 2.1, 2.2, 2.6, 3),
 * время UTC. Это слой по расписанию: состояние на любой момент вычисляется напрямую.
 *
 * Достоверность по досье: стоянки и выходы — [A]; стороны дополнительных панелей — [B]+[C];
 * то, что помечено [D] в комментарии, — оценка, а не сообщённое значение.
 */

import type { Bilingual } from '../craft/part'
import { jdFromIso } from '../core/time'

export type VisitorKind = 'soyuzT' | 'progress' | 'tks'
export type Port = 'front' | 'aft'

/** Стоянка корабля на одном узле, UTC. */
export interface Stay {
  port: Port
  from: string
  to: string
}

/** Корабль, побывавший у станции. */
export interface Visitor {
  id: string
  kind: VisitorKind
  name: Bilingual
  /** Стоянки по порядку; две — если корабль перестыковывали с заднего узла на передний. */
  stays: readonly Stay[]
}

function visitor(id: string, kind: VisitorKind, ru: string, en: string, ...stays: [Port, string, string][]): Visitor {
  return { id, kind, name: { ru, en }, stays: stays.map(([port, from, to]) => ({ port, from: `${from}Z`, to: `${to}Z` })) }
}

/**
 * Корабли и их стоянки (досье 03, разделы 1.1 и 1.2). Секунды — там, где они известны; иначе минуты.
 * «Космос-1686» оставался на переднем узле до входа комплекса в атмосферу 7 февраля 1991 г.
 */
export const VISITORS: readonly Visitor[] = [
  visitor('soyuz-t5', 'soyuzT', 'Союз Т-5', 'Soyuz T-5', ['front', '1982-05-14T11:35:59', '1982-08-27T11:43']),
  visitor('progress-13', 'progress', 'Прогресс-13', 'Progress 13', ['aft', '1982-05-25T07:56:36', '1982-06-04T06:31']),
  visitor('soyuz-t6', 'soyuzT', 'Союз Т-6', 'Soyuz T-6', ['aft', '1982-06-25T17:46:22', '1982-07-02T11:03:48']),
  visitor('progress-14', 'progress', 'Прогресс-14', 'Progress 14', ['aft', '1982-07-12T11:41', '1982-08-10T22:11']),
  visitor('soyuz-t7', 'soyuzT', 'Союз Т-7', 'Soyuz T-7', ['aft', '1982-08-20T18:32', '1982-08-29T14:47'], ['front', '1982-08-29T15:07', '1982-12-10T15:45']),
  visitor('progress-15', 'progress', 'Прогресс-15', 'Progress 15', ['aft', '1982-09-20T06:12', '1982-10-14T13:46']),
  visitor('progress-16', 'progress', 'Прогресс-16', 'Progress 16', ['aft', '1982-11-02T13:22', '1982-12-13T15:32']),
  visitor('kosmos-1443', 'tks', 'Космос-1443', 'Kosmos-1443', ['front', '1983-03-10T09:20', '1983-08-14T14:04']),
  visitor('soyuz-t9', 'soyuzT', 'Союз Т-9', 'Soyuz T-9', ['aft', '1983-06-28T10:46', '1983-08-16T14:25'], ['front', '1983-08-16T14:45', '1983-11-23T16:40']),
  visitor('progress-17', 'progress', 'Прогресс-17', 'Progress 17', ['aft', '1983-08-19T13:47', '1983-09-17T11:44']),
  visitor('progress-18', 'progress', 'Прогресс-18', 'Progress 18', ['aft', '1983-10-22T11:34', '1983-11-13T03:08']),
  visitor('soyuz-t10', 'soyuzT', 'Союз Т-10', 'Soyuz T-10', ['front', '1984-02-09T14:43:30', '1984-04-11T07:33']),
  visitor('progress-19', 'progress', 'Прогресс-19', 'Progress 19', ['aft', '1984-02-23T08:21', '1984-03-31T09:40']),
  visitor('soyuz-t11', 'soyuzT', 'Союз Т-11', 'Soyuz T-11', ['aft', '1984-04-04T14:31:11', '1984-04-13T10:27'], ['front', '1984-04-13T10:47', '1984-10-02T07:38']),
  visitor('progress-20', 'progress', 'Прогресс-20', 'Progress 20', ['aft', '1984-04-17T09:22', '1984-05-06T17:46']),
  visitor('progress-21', 'progress', 'Прогресс-21', 'Progress 21', ['aft', '1984-05-10T00:10', '1984-05-26T09:41']),
  visitor('progress-22', 'progress', 'Прогресс-22', 'Progress 22', ['aft', '1984-05-30T15:47', '1984-07-15T13:36']),
  visitor('soyuz-t12', 'soyuzT', 'Союз Т-12', 'Soyuz T-12', ['aft', '1984-07-18T19:16:35', '1984-07-29T09:38']),
  visitor('progress-23', 'progress', 'Прогресс-23', 'Progress 23', ['aft', '1984-08-16T08:11', '1984-08-26T16:13']),
  visitor('soyuz-t13', 'soyuzT', 'Союз Т-13', 'Soyuz T-13', ['front', '1985-06-08T08:50', '1985-09-25T03:58']),
  visitor('progress-24', 'progress', 'Прогресс-24', 'Progress 24', ['aft', '1985-06-23T02:54', '1985-07-15T12:28']),
  visitor('kosmos-1669', 'progress', 'Космос-1669', 'Kosmos-1669', ['aft', '1985-07-21T15:05', '1985-08-28T21:50']),
  visitor('soyuz-t14', 'soyuzT', 'Союз Т-14', 'Soyuz T-14', ['aft', '1985-09-18T14:15', '1985-11-21T07:16']),
  visitor('kosmos-1686', 'tks', 'Космос-1686', 'Kosmos-1686', ['front', '1985-10-02T10:16', '1991-02-07T00:00']),
  visitor('soyuz-t15', 'soyuzT', 'Союз Т-15', 'Soyuz T-15', ['aft', '1986-05-06T16:57:52', '1986-06-25T14:58']),
]

/** Выход в открытый космос (досье 03, раздел 2.1): люк открыт — люк закрыт, UTC. */
export interface Eva {
  n: number
  open: string
  close: string
  crew: Bilingual
}

function eva(n: number, open: string, close: string, ru: string, en: string): Eva {
  return { n, open: `${open}Z`, close: `${close}Z`, crew: { ru, en } }
}

export const EVAS: readonly Eva[] = [
  eva(1, '1982-07-30T02:39', '1982-07-30T05:12', 'Лебедев (Березовой в люке)', 'Lebedev (Berezovoy in the hatch)'),
  eva(2, '1983-11-01T04:47', '1983-11-01T07:36', 'Ляхов, Александров', 'Lyakhov, Aleksandrov'),
  eva(3, '1983-11-03T03:47', '1983-11-03T06:42', 'Ляхов, Александров', 'Lyakhov, Aleksandrov'),
  eva(4, '1984-04-23T04:31', '1984-04-23T08:46', 'Кизим, Соловьёв', 'Kizim, Solovyov'),
  eva(5, '1984-04-26T02:40', '1984-04-26T07:40', 'Кизим, Соловьёв', 'Kizim, Solovyov'),
  eva(6, '1984-04-29T01:35', '1984-04-29T04:20', 'Кизим, Соловьёв', 'Kizim, Solovyov'),
  eva(7, '1984-05-03T23:15', '1984-05-04T02:00', 'Кизим, Соловьёв', 'Kizim, Solovyov'),
  eva(8, '1984-05-18T17:52', '1984-05-18T20:57', 'Кизим, Соловьёв', 'Kizim, Solovyov'),
  eva(9, '1984-07-25T14:55', '1984-07-25T18:30', 'Джанибеков, Савицкая', 'Dzhanibekov, Savitskaya'),
  eva(10, '1984-08-08T08:46', '1984-08-08T13:46', 'Кизим, Соловьёв', 'Kizim, Solovyov'),
  eva(11, '1985-08-02T07:15', '1985-08-02T12:15', 'Джанибеков, Савиных', 'Dzhanibekov, Savinykh'),
  eva(12, '1986-05-28T05:43', '1986-05-28T09:33', 'Кизим, Соловьёв', 'Kizim, Solovyov'),
  eva(13, '1986-05-31T04:57', '1986-05-31T09:57', 'Кизим, Соловьёв', 'Kizim, Solovyov'),
]

/**
 * Признаки внешнего состава станции и интервалы, когда они верны (досье 03, разделы 2.2, 2.3, 2.5, 2.6, 3).
 * Детали читают их из `ComplexConfig.flags`. Момент установки — конец выхода, в котором деталь поставили.
 */
export const FLAG_INTERVALS: readonly { flag: string; from: string; to?: string; note: string }[] = [
  { flag: 'addon.dorsal.1', from: '1983-11-01T07:36Z', note: 'выход 2: первая дополнительная панель на верхней батарее (азимут 0°)' },
  { flag: 'addon.dorsal.2', from: '1983-11-03T06:42Z', note: 'выход 3: вторая панель на верхней батарее' },
  { flag: 'addon.starboard.1', from: '1984-05-18T20:57Z', note: 'выход 8: две панели на батарее азимута 270°' },
  { flag: 'addon.starboard.2', from: '1984-05-18T20:57Z', note: 'выход 8' },
  { flag: 'addon.port.1', from: '1985-08-02T12:15Z', note: 'выход 11: две панели на батарее азимута 90°, одна — опытной конструкции' },
  { flag: 'addon.port.2', from: '1985-08-02T12:15Z', note: 'выход 11' },
  { flag: 'istok', from: '1982-07-30T05:12Z', to: '1986-05-28T09:33Z', note: 'панель «Исток» с выхода 1, снята в выходе 12' },
  { flag: 'ladder.aft', from: '1984-04-23T08:46Z', note: 'выход 4: складной трап 5 м к агрегатному отсеку; о снятии не сообщалось [D]' },
  { flag: 'progress20.platform', from: '1984-04-17T09:22Z', to: '1984-05-06T17:46Z', note: 'площадка на «Прогрессе-20», пока он стоял у станции' },
  { flag: 'collector.dust', from: '1985-08-02T12:15Z', to: '1986-05-28T09:33Z', note: 'советско-французский уловитель пыли у люка' },
  { flag: 'urs', from: '1986-05-28T09:33Z', to: '1986-05-31T09:57Z', note: 'устройство раскрытия фермы УРС у люка' },
  { flag: 'boss', from: '1986-05-28T09:33Z', note: 'оптическая линия БОСС на иллюминаторе' },
  { flag: 'microdeformator', from: '1986-05-31T09:57Z', note: '«Микродеформатор» оставлен снаружи в выходе 13' },
  // Связь потеряна 11 февраля 1985 г.; питание восстанавливали 10–11 июня, связь проверили 13 июня.
  // Границы интервала по часу — оценка [D].
  { flag: 'power.off', from: '1985-02-11T00:00Z', to: '1985-06-11T00:00Z', note: '«мёртвая станция»: нет питания, батареи не следят за Солнцем [D для границ]' },
]

interface Interval<T> {
  from: number
  to: number
  value: T
}

/** Стоянки, переведённые в юлианские даты и разложенные по узлам. */
const STAYS: Record<Port, Interval<Visitor>[]> = { front: [], aft: [] }
for (const v of VISITORS) for (const s of v.stays) STAYS[s.port].push({ from: jdFromIso(s.from), to: jdFromIso(s.to), value: v })
for (const list of Object.values(STAYS)) list.sort((a, b) => a.from - b.from)

const EVA_INTERVALS: Interval<Eva>[] = EVAS.map((e) => ({ from: jdFromIso(e.open), to: jdFromIso(e.close), value: e }))
const FLAG_JD: Interval<string>[] = FLAG_INTERVALS.map((f) => ({ from: jdFromIso(f.from), to: f.to ? jdFromIso(f.to) : Infinity, value: f.flag }))

function find<T>(list: readonly Interval<T>[], jd: number): T | null {
  for (const item of list) if (jd >= item.from && jd < item.to) return item.value
  return null
}

/** Состав комплекса на момент. */
export interface ComplexState {
  front: Visitor | null
  aft: Visitor | null
  /** Идущий выход в открытый космос (люк открыт) или null. */
  eva: Eva | null
}

export function complexAt(jd: number, out: ComplexState = { front: null, aft: null, eva: null }): ComplexState {
  out.front = find(STAYS.front, jd)
  out.aft = find(STAYS.aft, jd)
  out.eva = find(EVA_INTERVALS, jd)
  return out
}

if (FLAG_JD.length > 30) throw new Error('Признаков состава больше, чем помещается в битовую маску')

/** Номер бита признака в маске (`flagMaskAt`). */
export const FLAG_BIT: Readonly<Record<string, number>> = Object.fromEntries(FLAG_INTERVALS.map((f, i) => [f.flag, i]))

/**
 * Признаки внешнего состава на момент в виде битовой маски: бит i — признак `FLAG_INTERVALS[i]`.
 * Считается каждый кадр без выделения памяти; набор строк для деталей — `flagsFromMask`, только при смене.
 */
export function flagMaskAt(jd: number): number {
  let mask = 0
  for (let i = 0; i < FLAG_JD.length; i++) {
    const f = FLAG_JD[i]!
    if (jd >= f.from && jd < f.to) mask |= 1 << i
  }
  return mask
}

export function hasFlag(mask: number, flag: string): boolean {
  const bit = FLAG_BIT[flag]
  return bit !== undefined && (mask & (1 << bit)) !== 0
}

/** Набор признаков для `ComplexConfig.flags`. */
export function flagsFromMask(mask: number): Set<string> {
  const flags = new Set<string>()
  FLAG_INTERVALS.forEach((f, i) => {
    if (mask & (1 << i)) flags.add(f.flag)
  })
  return flags
}

export function flagsAt(jd: number): Set<string> {
  return flagsFromMask(flagMaskAt(jd))
}
