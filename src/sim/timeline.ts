/**
 * Лента времени комплекса 1982–1986: какие корабли стоят на каких узлах, выходы в открытый космос,
 * что и когда появлялось снаружи станции. Источник — досье 03 (разделы 1.1, 1.2, 2.1–2.6, 3, 7) после
 * независимой проверки (раздел 11), время UTC. Это слой по расписанию: состояние на любой момент
 * вычисляется напрямую.
 *
 * Достоверность по досье: стоянки и выходы — [A]; стороны дополнительных панелей — [B]+[C], спорно;
 * то, что помечено [D] в комментарии, — оценка, а не сообщённое значение. Выбор в спорных местах —
 * в `docs/accuracy.md`.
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
 * Кратковременная расстыковка и повторная стыковка «Космоса-1669» 28 августа 1985 г. (проверка
 * стыковочной системы, [B]) не показана: её времени в источниках нет.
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

/**
 * Выход в открытый космос (досье 03, раздел 2.1): от открытия до закрытия выходного люка [A], UTC.
 * Конец — начало плюс официальная длительность (таблица ЦПК, всего 48 ч 33 мин) [A]; варианты на
 * минуту короче или длиннее — одна линия источников (досье 03, раздел 11, № 3).
 */
export interface Eva {
  n: number
  open: string
  close: string
  /** Экипаж в порядке выхода: первым вышел первый названный (досье 03, раздел 2.1). */
  crew: Bilingual
}

function eva(n: number, open: string, close: string, ru: string, en: string): Eva {
  return { n, open: `${open}Z`, close: `${close}Z`, crew: { ru, en } }
}

export const EVAS: readonly Eva[] = [
  eva(1, '1982-07-30T02:39', '1982-07-30T05:12', 'Лебедев (Березовой в люке)', 'Lebedev (Berezovoy in the hatch)'),
  // Первым вышел Александров (Киджер, Spaceflight, март 1989 г.).
  eva(2, '1983-11-01T04:47', '1983-11-01T07:37', 'Александров, Ляхов', 'Aleksandrov, Lyakhov'),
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

/** Открытие и закрытие люка в выходе n (UTC): границы признаков берутся из таблицы выходов. */
const open = (n: number): string => EVAS[n - 1]!.open
const close = (n: number): string => EVAS[n - 1]!.close

/**
 * Признаки внешнего состава станции и интервалы, когда они верны (досье 03, разделы 2.1–2.6, 3, 7;
 * досье 01, разделы 4.2, 8, 13). Детали читают их из `ComplexConfig.flags`.
 *
 * Установка и снятие отнесены к закрытию люка в том выходе, где это сделали: время внутри выхода
 * в источниках не сообщается. Исключения: в выходе 12 кассеты и уловитель сняты в первые 15 мин, а
 * стенд с контейнером УРС поставлен до раскрытия фермы, поэтому эти границы — открытие люка; ферма УРС
 * и площадка выхода 10 показаны на весь выход (верхняя граница); заплата ОДУ — конец выхода 7,
 * последнего в серии ремонта. Границы, не связанные с выходами: площадка «Прогресса-20» (стоянка
 * корабля) и «мёртвая станция» (даты 1985 г.). Признак может быть верен на нескольких интервалах
 * (ферма УРС). Дополнительные панели: `.1` — у передней кромки основной панели, `.2` — у задней
 * (`S7_ADDON`).
 * Мелкие кассеты и образцы у люка («Эталон», «Медуза», «Экспозиция», «Исток-2», «Память», «Компласт»),
 * крепления кинокамеры и светильника с выхода 1 и то, что выносили только на время выхода (камеры,
 * светильники, УРИ), здесь не ведутся: они придут с деталями этапов M2 и M5.
 */
export const FLAG_INTERVALS: readonly { flag: string; from: string; to?: string; note: string }[] = [
  // Стороны: 1983 г. — верхняя [A]; 1984 г. — азимут 270°, 1985 г. — азимут 90° [B]+[C], спорно (досье 03, K1).
  {
    flag: 'addon.dorsal.1',
    from: close(2),
    note: 'выход 2: первая дополнительная панель на верхней батарее (азимут 0°); какую кромку закрыли первой, не сообщается, принята передняя [D]',
  },
  { flag: 'addon.dorsal.2', from: close(3), note: 'выход 3: вторая панель на верхней батарее' },
  { flag: 'addon.starboard.1', from: close(8), note: 'выход 8: две панели из арсенида галлия на батарее азимута 270°' },
  { flag: 'addon.starboard.2', from: close(8), note: 'выход 8' },
  {
    flag: 'addon.port.1',
    from: close(11),
    note: 'выход 11: две панели на батарее азимута 90°; у передней кромки — короткая, 3,6 м (по WtO — опытной конструкции, спорно: K31)',
  },
  { flag: 'addon.port.2', from: close(11), note: 'выход 11' },
  { flag: 'istok', from: close(1), to: open(12), note: 'блоки «Исток», «Спираль», «Ресурс» с выхода 1; сняты в начале выхода 12' },
  {
    flag: 'tvcamera.1983',
    from: close(2),
    to: close(3),
    note: 'телекамера на поворотном кронштейне у места работ на верхней батарее между выходами 2 и 3; место и снятие в выходе 3 — оценка [D]',
  },
  {
    flag: 'ladder.aft',
    from: close(4),
    to: close(10),
    note: 'складной трап 5 м и контейнеры с инструментом на АО: поставлены в выходе 4, трап снят в выходе 10 [B], контейнеры вместе с ним [D]',
  },
  {
    flag: 'repair.odu',
    from: close(7),
    note: 'ремонт ОДУ, выходы 4–7: ниша с заправочными горловинами в обтекателе АО вскрыта в выходе 4, после каждого выхода маты возвращали на место, в выходе 7 проём закрыт теплоизоляцией; заплата — «с мая 1984 г.» (досье 01, P4); место на АО — оценка [D]',
  },
  { flag: 'progress20.platform', from: '1984-04-17T09:22Z', to: '1984-05-06T17:46Z', note: 'площадка на «Прогрессе-20», пока он стоял у станции [A]' },
  { flag: 'platform.eva10', from: open(10), to: close(10), note: 'переносная площадка на зоне Ø4,15 только во время выхода 10 (Киджер; спорно, K29)' },
  { flag: 'array.cut', from: close(10), note: 'выход 10: вырезаны четыре элемента одной из основных батарей (какой — не сообщается)' },
  {
    flag: 'collector.dust',
    from: close(11),
    to: open(12),
    note: 'советско-французский уловитель пыли COMET («Исток-ЭМ»: четыре пары коробок на общей балке) у люка; снят в начале выхода 12',
  },
  {
    flag: 'sample.solarcell',
    from: close(11),
    to: close(13),
    note: 'опытный образец солнечного элемента на одной из основных батарей (какой — не сообщается), не у люка; снят в выходе 13',
  },
  {
    flag: 'urs',
    from: open(12),
    note: 'стенд на ПхО у люка с контейнером УРС (Ø0,7 × 1,0 [D], K35) и телекамерой, с выхода 12; после 31 мая — закрытый контейнер на стенде без фермы [D], конец спорен (K30)',
  },
  { flag: 'urs.truss', from: open(12), to: close(12), note: 'ферма раскрыта из контейнера УРС на 15 м [A]; только во время выхода, точное время неизвестно [D]' },
  { flag: 'urs.truss', from: open(13), to: close(13), note: 'ферма раскрыта на 12 м [A], на вершине приборы «Фон» и маяк' },
  { flag: 'boss', from: close(12), note: 'выход 12: оптическая линия БОСС на иллюминаторе рабочего отсека' },
  { flag: 'microdeformator', from: close(13), note: '«Микродеформатор» оставлен снаружи в выходе 13' },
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

/** Имена признаков в порядке первого появления в `FLAG_INTERVALS`; номер в списке — номер бита. */
export const FLAG_NAMES: readonly string[] = [...new Set(FLAG_INTERVALS.map((f) => f.flag))]

if (FLAG_NAMES.length > 30) throw new Error('Признаков состава больше, чем помещается в битовую маску')

/** Номер бита признака в маске (`flagMaskAt`). */
export const FLAG_BIT: Readonly<Record<string, number>> = Object.fromEntries(FLAG_NAMES.map((f, i) => [f, i]))

/** Интервалы признаков в юлианских датах; значение — бит признака. */
const FLAG_JD: Interval<number>[] = FLAG_INTERVALS.map((f) => ({
  from: jdFromIso(f.from),
  to: f.to ? jdFromIso(f.to) : Infinity,
  value: 1 << FLAG_BIT[f.flag]!,
}))

/**
 * Признаки внешнего состава на момент в виде битовой маски: бит i — признак `FLAG_NAMES[i]`.
 * Считается каждый кадр без выделения памяти; набор строк для деталей — `flagsFromMask`, только при смене.
 */
export function flagMaskAt(jd: number): number {
  let mask = 0
  for (let i = 0; i < FLAG_JD.length; i++) {
    const f = FLAG_JD[i]!
    if (jd >= f.from && jd < f.to) mask |= f.value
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
  FLAG_NAMES.forEach((f, i) => {
    if (mask & (1 << i)) flags.add(f)
  })
  return flags
}

export function flagsAt(jd: number): Set<string> {
  return flagsFromMask(flagMaskAt(jd))
}
