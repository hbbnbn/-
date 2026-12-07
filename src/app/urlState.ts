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
 *   q        пресет качества: low | medium | high | ultra
 *   lang     ru | en
 *   shot     1 — режим съёмки: время заморожено, интерфейс скрыт, после готовности кадра
 *            выставляется window.__done
 *   w, h     фиксированный размер холста в пикселях (для съёмки)
 *   ui       0 — скрыть интерфейс
 */

import type { FrameId } from '../sim/world'

export type BackendChoice = 'auto' | 'webgpu' | 'webgl2'
export type QualityName = 'low' | 'medium' | 'high' | 'ultra'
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
  q: QualityName
  lang: Lang
  shot: boolean
  w: number | null
  h: number | null
  ui: boolean
}

export const DEFAULT_STATE: UrlState = {
  t: '1984-07-25T15:10:00Z',
  rate: 1,
  frame: 'station',
  pos: [-14, 9, 22],
  tgt: [7.5, 0, 0],
  up: [0, 1, 0],
  fov: 45,
  ev: 'auto',
  backend: 'auto',
  q: 'high',
  lang: 'ru',
  shot: false,
  w: null,
  h: null,
  ui: true,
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
    q: oneOf(p.get('q'), ['low', 'medium', 'high', 'ultra'] as const, defaults.q),
    lang: oneOf(p.get('lang'), ['ru', 'en'] as const, defaults.lang),
    shot: p.has('shot') ? p.get('shot') !== '0' : defaults.shot,
    w: wRaw === null ? defaults.w : Math.round(num(wRaw, 1280, 16, 16384)),
    h: hRaw === null ? defaults.h : Math.round(num(hRaw, 720, 16, 16384)),
    ui: p.has('ui') ? p.get('ui') !== '0' : defaults.ui,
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
  if (state.q !== defaults.q) add('q', state.q)
  if (state.lang !== defaults.lang) add('lang', state.lang)
  if (state.shot !== defaults.shot) add('shot', state.shot ? '1' : '0')
  if (state.w !== defaults.w && state.w !== null) add('w', String(state.w))
  if (state.h !== defaults.h && state.h !== null) add('h', String(state.h))
  if (state.ui !== defaults.ui) add('ui', state.ui ? '1' : '0')
  return p.length > 0 ? `?${p.join('&')}` : ''
}
