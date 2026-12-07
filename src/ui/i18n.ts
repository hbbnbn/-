/**
 * Строки интерфейса на двух языках. Русский — основной; каждая строка обязана существовать в обоих.
 * Подстановки записываются как {имя}.
 */

import type { Lang } from '../app/urlState'

const RU = {
  'app.title': '«Салют-7»',
  'hud.time': 'Время (UTC)',
  'hud.altitude': 'Высота',
  'hud.position': 'Под станцией',
  'hud.light': 'Освещение',
  'hud.light.sun': 'Солнце',
  'hud.light.penumbra': 'полутень',
  'hud.light.shadow': 'тень Земли',
  'hud.backend': 'Рендер',
  'hud.frame': 'Кадр',
  'hud.exposure': 'Экспозиция',
  'hud.rate': 'Ускорение времени',
  'hud.complex': 'Состав',
  'hud.complex.value': 'впереди {front} · сзади {aft}',
  'hud.complex.dead': 'станция без питания',
  'hud.port.free': 'свободно',
  'hud.eva': 'Выход в космос',
  'hud.eva.value': '№{n}: {crew}',
  'hud.rate.paused': 'пауза',
  'hud.rate.seek': 'к восходу или заходу',
  'hud.rate.of': 'из',
  'rate.limit.budget': 'процессор не успевает',
  'event.sunrise': 'восход',
  'event.sunset': 'заход',
  'help.title': 'Управление',
  'help.orbit': 'Левая кнопка мыши — облёт',
  'help.look': 'Правая кнопка — осмотреться',
  'help.pan': 'Средняя кнопка или Shift — сдвиг',
  'help.zoom': 'Колесо — ближе и дальше',
  'help.fly': 'W A S D R F — полёт, Q E — крен',
  'help.time': '[ и ] — замедлить и ускорить время, P — пауза, N — к ближайшему восходу или заходу',
  'help.hide': 'H — скрыть интерфейс',
  'help.inspect': 'Щелчок по детали — её паспорт, L — подсказки, Esc — закрыть',
  'inspect.close': 'Закрыть',
  'inspect.fidelity': 'Точность модели',
  'inspect.fidelity.exact': 'этот экземпляр',
  'inspect.fidelity.typical': 'типовое изделие',
  'inspect.fidelity.texture': 'общий вид',
  'inspect.confidence': 'Достоверность сведений',
  'inspect.confidence.A': 'A — два независимых источника',
  'inspect.confidence.B': 'B — один надёжный источник',
  'inspect.confidence.C': 'C — измерено по снимку или чертежу',
  'inspect.confidence.D': 'D — оценка, реконструкция',
  'inspect.sources': 'Источники',
  'inspect.sources.none': 'Не указаны',
  'inspect.source': 'Досье {dossier}',
  'inspect.source.section': 'Досье {dossier}, раздел {section}',
  'unit.km': 'км',
  'unit.ms': 'мс',
  'lat.n': 'с. ш.',
  'lat.s': 'ю. ш.',
  'lon.e': 'в. д.',
  'lon.w': 'з. д.',
  'error.title': 'Не удалось запустить графику',
  'error.hint': 'Нужен браузер с поддержкой WebGPU или WebGL2 (Chrome или Edge последних версий).',
  'error.lost.title': 'Видеокарта перестала отвечать',
  'error.lost.hint': 'Браузер сбросил графическое устройство (перегрузка, обновление драйвера или нехватка памяти). Вид и момент времени сохранены в адресе страницы.',
  'error.lost.reload': 'Перезапустить с того же места',
  'loading': 'Загрузка…',
} as const

export type StringKey = keyof typeof RU

const EN: Record<StringKey, string> = {
  'app.title': 'Salyut 7',
  'hud.time': 'Time (UTC)',
  'hud.altitude': 'Altitude',
  'hud.position': 'Ground point',
  'hud.light': 'Lighting',
  'hud.light.sun': 'sunlight',
  'hud.light.penumbra': 'penumbra',
  'hud.light.shadow': 'Earth shadow',
  'hud.backend': 'Renderer',
  'hud.frame': 'Frame',
  'hud.exposure': 'Exposure',
  'hud.rate': 'Time warp',
  'hud.complex': 'Complex',
  'hud.complex.value': 'front {front} · aft {aft}',
  'hud.complex.dead': 'station without power',
  'hud.port.free': 'free',
  'hud.eva': 'Spacewalk',
  'hud.eva.value': 'No. {n}: {crew}',
  'hud.rate.paused': 'paused',
  'hud.rate.seek': 'to sunrise or sunset',
  'hud.rate.of': 'of',
  'rate.limit.budget': 'the CPU cannot keep up',
  'event.sunrise': 'sunrise',
  'event.sunset': 'sunset',
  'help.title': 'Controls',
  'help.orbit': 'Left mouse button — orbit',
  'help.look': 'Right button — look around',
  'help.pan': 'Middle button or Shift — pan',
  'help.zoom': 'Wheel — closer and farther',
  'help.fly': 'W A S D R F — fly, Q E — roll',
  'help.time': '[ and ] — slow down and speed up time, P — pause, N — to the next sunrise or sunset',
  'help.hide': 'H — hide interface',
  'help.inspect': 'Click a part — its data sheet, L — tooltips, Esc — close',
  'inspect.close': 'Close',
  'inspect.fidelity': 'Model fidelity',
  'inspect.fidelity.exact': 'this very article',
  'inspect.fidelity.typical': 'typical item',
  'inspect.fidelity.texture': 'general appearance',
  'inspect.confidence': 'Reliability of data',
  'inspect.confidence.A': 'A — two independent sources',
  'inspect.confidence.B': 'B — one reliable source',
  'inspect.confidence.C': 'C — measured on a photo or drawing',
  'inspect.confidence.D': 'D — estimate, reconstruction',
  'inspect.sources': 'Sources',
  'inspect.sources.none': 'Not listed',
  'inspect.source': 'Dossier {dossier}',
  'inspect.source.section': 'Dossier {dossier}, section {section}',
  'unit.km': 'km',
  'unit.ms': 'ms',
  'lat.n': 'N',
  'lat.s': 'S',
  'lon.e': 'E',
  'lon.w': 'W',
  'error.title': 'Could not start graphics',
  'error.hint': 'A browser with WebGPU or WebGL2 support is required (recent Chrome or Edge).',
  'error.lost.title': 'The graphics device stopped responding',
  'error.lost.hint': 'The browser reset the graphics device (overload, driver update or out of memory). The view and the moment in time are kept in the page address.',
  'error.lost.reload': 'Restart from the same place',
  'loading': 'Loading…',
}

const TABLES: Record<Lang, Record<StringKey, string>> = { ru: RU, en: EN }

let current: Lang = 'ru'

export function setLang(lang: Lang): void {
  current = lang
}

export function getLang(): Lang {
  return current
}

/** Строка на текущем языке с подстановкой значений вместо {имя}. */
export function t(key: StringKey, vars?: Record<string, string | number>): string {
  let s: string = TABLES[current][key]
  if (vars) for (const [name, value] of Object.entries(vars)) s = s.replaceAll(`{${name}}`, String(value))
  return s
}

/** Все ключи — для теста на полноту переводов. */
export function allKeys(): StringKey[] {
  return Object.keys(RU) as StringKey[]
}

export function tableFor(lang: Lang): Record<StringKey, string> {
  return TABLES[lang]
}
