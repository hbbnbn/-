/**
 * Состояние приложения, закодированное в адресе страницы.
 *
 * Им пользуются три потребителя: человек (ссылкой можно поделиться), съёмка контрольных кадров
 * (`tools/shots`) и страницы просмотра деталей. Поэтому разбор не зависит от DOM и проверяется тестом.
 *
 * Параметры:
 *   t        момент модельного времени, ISO 8601 в UTC, например 1984-07-25T14:55:00Z
 *   rate     ускорение времени (по умолчанию 1)
 *   frame    система отсчёта камеры: station | lvlh | inertial
 *   pos      положение камеры в этой системе, м: x,y,z
 *   tgt      точка, на которую смотрит камера, м: x,y,z
 *   up       ориентир «верха» кадра: x,y,z
 *   fov      вертикальный угол поля зрения, градусы
 *   ev       экспозиция EV100 числом либо auto
 *   backend  auto | webgpu | webgl2
 *   depth    auto — обратная глубина, где доступна, иначе логарифмическая; log — только
 *            логарифмическая (проверка запасного пути на машине, где есть обратная)
 *   q        пресет качества: low | medium | high | ultra
 *   lang     ru | en
 *   shot     1 — режим съёмки: время заморожено, интерфейс скрыт, после готовности кадра
 *            выставляется window.__done
 *   w, h     фиксированный размер холста в пикселях (для съёмки)
 *   crop     вырезка 1:1 из большого виртуального кадра: vw,vh,x,y — размер виртуального кадра
 *            и левый верхний угол вырезки в его пикселях; размер вырезки — w×h. Так мелкие детали
 *            кадра 4K видны в полном разрешении без отрисовки всего кадра
 *   ui       0 — скрыть интерфейс
 *
 * Просмотр отдельных деталей (тем же движком и с теми же материалами, что и вся сцена):
 *   craft    какой аппарат показать: salyut7 (по умолчанию) и другие из src/craft/registry.ts
 *   only     показать только детали, идентификатор которых начинается с одной из строк (через запятую)
 *   lod      уровень детализации 0…3 либо auto
 *   fit      1 — поставить камеру так, чтобы показанное целиком попало в кадр; направление взгляда
 *            задаётся параметром dir (вектор от предмета к камере в системе аппарата)
 *   sky      space — орбита; studio — нейтральный тёмный фон без Земли, свет «из-за плеча» камеры
 *   sun      направление на источник света в системе аппарата, x,y,z (только для sky=studio)
 *
 * Проверочные страницы рендера (src/checks):
 *   test     имя проверки, например photometry; страница строит свою сцену и отдаёт отчёт
 *
 * Диагностика на машине владельца (src/diag):
 *   diag     1 — полный прогон (все пресеты, оба бэкенда, все ракурсы и стенд бюджета);
 *            quick — короткий (пресет high, три ракурса, стенд)
 *   frames   сколько кадров замерять на ракурс (по умолчанию 120; меньше — для проверки в песочнице)
 */

import type { FrameId } from '../sim/world'

export type BackendChoice = 'auto' | 'webgpu' | 'webgl2'
export type DepthChoice = 'auto' | 'log'
export type { QualityName } from '../render/quality'
import type { QualityName } from '../render/quality'
export type Lang = 'ru' | 'en'
export type Vec3Tuple = [number, number, number]

export interface UrlState {
  /** Момент модельного времени, ISO 8601 (UTC). */
  t: string
  rate: number
  frame: FrameId
  pos: Vec3Tuple
  tgt: Vec3Tuple
  up: Vec3Tuple
  fov: number
  ev: number | 'auto'
  backend: BackendChoice
  /** Схема глубины, которую запросить у рендерера (см. EngineOptions.depth). */
  depth: DepthChoice
  q: QualityName
  lang: Lang
  shot: boolean
  w: number | null
  h: number | null
  /** Вырезка из виртуального кадра: [ширина, высота, x, y] в пикселях либо null. */
  crop: [number, number, number, number] | null
  ui: boolean
  craft: string
  only: string[]
  lod: 0 | 1 | 2 | 3 | 'auto'
  fit: boolean
  dir: Vec3Tuple
  sky: 'space' | 'studio'
  sun: Vec3Tuple | null
  /** Имя численной проверки рендера или пустая строка. */
  test: string
  /** Режим диагностики: '' — выключена, '1' — полный прогон, 'quick' — короткий. */
  diag: '' | '1' | 'quick'
  /** Кадров замера на ракурс в диагностике. */
  frames: number
}

export const DEFAULT_STATE: UrlState = {
  t: '1984-07-25T15:20:00Z',
  rate: 1,
  frame: 'station',
  pos: [-14, 9, 22],
  tgt: [7.5, 0, 0],
  up: [0, 1, 0],
  fov: 45,
  ev: 'auto',
  backend: 'auto',
  depth: 'auto',
  q: 'high',
  lang: 'ru',
  shot: false,
  w: null,
  h: null,
  crop: null,
  ui: true,
  craft: 'salyut7',
  only: [],
  lod: 'auto',
  fit: false,
  dir: [-0.55, 0.4, 0.73],
  sky: 'space',
  sun: null,
  test: '',
  diag: '',
  frames: 120,
}

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

function num(value: string | null, fallback: number, min = -Infinity, max = Infinity): number {
  if (value === null || value.trim() === '') return fallback
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function vec3(value: string | null, fallback: Vec3Tuple): Vec3Tuple {
  if (value === null) return [...fallback]
  const parts = value.split(',').map((s) => Number(s))
  const [x, y, z] = parts
  if (parts.length !== 3 || x === undefined || y === undefined || z === undefined) return [...fallback]
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return [...fallback]
  return [x, y, z]
}

function cropParam(value: string | null, fallback: UrlState['crop']): UrlState['crop'] {
  if (value === null) return fallback
  const parts = value.split(',').map((s) => Number(s))
  if (parts.length !== 4 || parts.some((x) => !Number.isFinite(x))) return fallback
  const [vw, vh, x, y] = parts.map((v) => Math.round(v)) as [number, number, number, number]
  if (vw < 16 || vh < 16 || vw > 65536 || vh > 65536 || x < 0 || y < 0 || x >= vw || y >= vh) return fallback
  return [vw, vh, x, y]
}

function isoTime(value: string | null, fallback: string): string {
  if (value === null) return fallback
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? value : fallback
}

/** Разбирает строку запроса (с вопросительным знаком или без). Неверные значения заменяются значениями по умолчанию. */
export function parseUrlState(search: string, defaults: UrlState = DEFAULT_STATE): UrlState {
  const p = new URLSearchParams(search)
  const evRaw = p.get('ev')
  const wRaw = p.get('w')
  const hRaw = p.get('h')
  const lodRaw = p.get('lod')
  return {
    t: isoTime(p.get('t'), defaults.t),
    rate: num(p.get('rate'), defaults.rate, 0, 100000),
    frame: oneOf(p.get('frame'), ['station', 'lvlh', 'inertial'] as const, defaults.frame),
    pos: vec3(p.get('pos'), defaults.pos),
    tgt: vec3(p.get('tgt'), defaults.tgt),
    up: vec3(p.get('up'), defaults.up),
    fov: num(p.get('fov'), defaults.fov, 1, 150),
    ev: evRaw === null ? defaults.ev : evRaw === 'auto' ? 'auto' : num(evRaw, 14, -10, 25),
    backend: oneOf(p.get('backend'), ['auto', 'webgpu', 'webgl2'] as const, defaults.backend),
    depth: oneOf(p.get('depth'), ['auto', 'log'] as const, defaults.depth),
    q: oneOf(p.get('q'), ['low', 'medium', 'high', 'ultra'] as const, defaults.q),
    lang: oneOf(p.get('lang'), ['ru', 'en'] as const, defaults.lang),
    shot: p.has('shot') ? p.get('shot') !== '0' : defaults.shot,
    w: wRaw === null ? defaults.w : Math.round(num(wRaw, 1280, 16, 16384)),
    h: hRaw === null ? defaults.h : Math.round(num(hRaw, 720, 16, 16384)),
    crop: cropParam(p.get('crop'), defaults.crop),
    ui: p.has('ui') ? p.get('ui') !== '0' : defaults.ui,
    craft: /^[A-Za-z0-9]+$/.test(p.get('craft') ?? '') ? p.get('craft')! : defaults.craft,
    only: p.has('only')
      ? p
          .get('only')!
          .split(',')
          .map((x) => x.trim())
          .filter((x) => /^[A-Za-z0-9.]+$/.test(x))
      : [...defaults.only],
    lod: lodRaw === '0' || lodRaw === '1' || lodRaw === '2' || lodRaw === '3' ? (Number(lodRaw) as 0 | 1 | 2 | 3) : lodRaw === 'auto' ? 'auto' : defaults.lod,
    fit: p.has('fit') ? p.get('fit') !== '0' : defaults.fit,
    dir: vec3(p.get('dir'), defaults.dir),
    sky: oneOf(p.get('sky'), ['space', 'studio'] as const, defaults.sky),
    sun: p.has('sun') ? vec3(p.get('sun'), defaults.sun ?? [0, 1, 0]) : defaults.sun,
    test: /^[a-z0-9-]+$/.test(p.get('test') ?? '') ? p.get('test')! : defaults.test,
    diag: oneOf(p.get('diag'), ['', '1', 'quick'] as const, defaults.diag),
    frames: Math.round(num(p.get('frames'), defaults.frames, 2, 2000)),
  }
}

function fmt(n: number): string {
  // До миллиметра для положений; лишние нули убираются.
  return String(Math.round(n * 1000) / 1000)
}

/** Собирает строку запроса. В неё попадают только значения, отличные от значений по умолчанию. */
export function formatUrlState(state: UrlState, defaults: UrlState = DEFAULT_STATE): string {
  const p: string[] = []
  const add = (key: string, value: string): void => {
    p.push(`${key}=${encodeURIComponent(value).replace(/%2C/g, ',').replace(/%3A/g, ':')}`)
  }
  const same3 = (a: Vec3Tuple, b: Vec3Tuple): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
  if (state.t !== defaults.t) add('t', state.t)
  if (state.rate !== defaults.rate) add('rate', fmt(state.rate))
  if (state.frame !== defaults.frame) add('frame', state.frame)
  if (!same3(state.pos, defaults.pos)) add('pos', state.pos.map(fmt).join(','))
  if (!same3(state.tgt, defaults.tgt)) add('tgt', state.tgt.map(fmt).join(','))
  if (!same3(state.up, defaults.up)) add('up', state.up.map(fmt).join(','))
  if (state.fov !== defaults.fov) add('fov', fmt(state.fov))
  if (state.ev !== defaults.ev) add('ev', state.ev === 'auto' ? 'auto' : fmt(state.ev))
  if (state.backend !== defaults.backend) add('backend', state.backend)
  if (state.depth !== defaults.depth) add('depth', state.depth)
  if (state.q !== defaults.q) add('q', state.q)
  if (state.lang !== defaults.lang) add('lang', state.lang)
  if (state.shot !== defaults.shot) add('shot', state.shot ? '1' : '0')
  if (state.w !== defaults.w && state.w !== null) add('w', String(state.w))
  if (state.h !== defaults.h && state.h !== null) add('h', String(state.h))
  if (state.crop !== null && (defaults.crop === null || state.crop.join(',') !== defaults.crop.join(','))) add('crop', state.crop.join(','))
  if (state.ui !== defaults.ui) add('ui', state.ui ? '1' : '0')
  if (state.craft !== defaults.craft) add('craft', state.craft)
  if (state.only.join(',') !== defaults.only.join(',')) add('only', state.only.join(','))
  if (state.lod !== defaults.lod) add('lod', String(state.lod))
  if (state.fit !== defaults.fit) add('fit', state.fit ? '1' : '0')
  if (!same3(state.dir, defaults.dir)) add('dir', state.dir.map(fmt).join(','))
  if (state.sky !== defaults.sky) add('sky', state.sky)
  if (state.sun !== null && (defaults.sun === null || !same3(state.sun, defaults.sun))) add('sun', state.sun.map(fmt).join(','))
  if (state.test !== defaults.test) add('test', state.test)
  if (state.diag !== defaults.diag) add('diag', state.diag)
  if (state.frames !== defaults.frames) add('frames', String(state.frames))
  return p.length > 0 ? `?${p.join('&')}` : ''
}
