/**
 * Стенд материалов, чистая часть: разбор адреса, выбор материалов, раскладка клеток и кадрирование.
 *
 * Не зависит от рендерера, поэтому проверяется тестом (tests/bench-layout.test.ts). Сама страница —
 * src/checks/materials.ts.
 *
 * Адрес страницы `?test=materials`:
 *   light   sun | earth | interior — какой свет горит в кадре (по умолчанию sun);
 *   dist    расстояние от камеры до плоскости образцов, м (0,15 — крупно, 0,5, 2, 8, 30 — издали);
 *   set     приставки идентификаторов через запятую (`paint.,metal.aluminium`); пусто — весь каталог;
 *   part    swatch | sphere | strip | panel — какой образец в центре, когда клетка в кадр не влезает;
 *   page    номер страницы (с 0), когда материалов больше, чем влезает в кадр на этом расстоянии;
 *   labels  1 — подписи всегда, 0 — никогда; по умолчанию они есть, пока клетка читаема;
 *   items   0 — только кадр, без числовых пунктов (быстрее: не строятся образцы для измерений);
 *   ev      экспозиция EV100 (общий параметр адреса); по умолчанию своя у каждого света;
 *   sun     направление на Солнце (общий параметр адреса, x,y,z в осях стенда);
 *   earth   направление на центр Земли, x,y,z в осях стенда.
 *
 * Клетка — один материал, четыре образца 0,30 м: вверху плоский образец (лицом к камере) и шар,
 * внизу полоса со складками (стёганый мат ЭВТИ) и панель из четырёх плит с зазорами. Над клеткой
 * узкая полоса под подпись. Метры — настоящие: «0,15» значит камера в 15 см от образца.
 */

/** Какой свет горит в кадре. */
export type BenchLight = 'sun' | 'earth' | 'interior'
export const BENCH_LIGHTS: readonly BenchLight[] = ['sun', 'earth', 'interior']

/** Образцы клетки. */
export type BenchPart = 'swatch' | 'sphere' | 'strip' | 'panel'
export const BENCH_PARTS: readonly BenchPart[] = ['swatch', 'sphere', 'strip', 'panel']

/** Размер образца, м. */
export const PART = 0.3
/** Шаг образцов внутри клетки, м. */
export const PART_PITCH = 0.34
/** Шаг клеток по горизонтали и вертикали, м. */
export const CELL_W = 0.76
export const CELL_H = 0.84
/** Полоса под подпись сверху клетки, м. */
export const LABEL_BAND = 0.08
/** Поле зрения камеры, градусы по вертикали. */
export const BENCH_FOV = 40
/** Наибольшее число клеток в кадре по строке и по столбцу: больше подписи уже не прочесть. */
const MAX_COLS = 12
const MAX_ROWS = 8

export interface BenchParams {
  light: BenchLight
  dist: number
  set: string[]
  part: BenchPart
  page: number
  /** null — по масштабу. */
  labels: boolean | null
  /** Считать ли числовые пункты. */
  items: boolean
  ev: number | null
  sun: [number, number, number] | null
  earth: [number, number, number] | null
}

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

function finite(value: string | null, fallback: number, min: number, max: number): number {
  if (value === null || value.trim() === '') return fallback
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

function vector(value: string | null): [number, number, number] | null {
  if (value === null) return null
  const parts = value.split(',').map((s) => Number(s))
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p)) || Math.hypot(...parts) < 1e-9) return null
  return [parts[0]!, parts[1]!, parts[2]!]
}

/** Разбор параметров стенда из строки адреса (`location.search`). Неизвестное и неверное — умолчания. */
export function parseBenchParams(search: string): BenchParams {
  const q = new URLSearchParams(search)
  const ev = q.get('ev')
  return {
    light: oneOf(q.get('light'), BENCH_LIGHTS, 'sun'),
    dist: finite(q.get('dist'), 2, 0.03, 200),
    set: (q.get('set') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s !== ''),
    part: oneOf(q.get('part'), BENCH_PARTS, 'swatch'),
    page: Math.floor(finite(q.get('page'), 0, 0, 1e6)),
    labels: q.get('labels') === '1' ? true : q.get('labels') === '0' ? false : null,
    items: q.get('items') !== '0',
    ev: ev !== null && ev !== 'auto' && Number.isFinite(Number(ev)) && ev.trim() !== '' ? Number(ev) : null,
    sun: vector(q.get('sun')),
    earth: vector(q.get('earth')),
  }
}

/** Идентификаторы для стенда: без макетов (`mock.`), по приставкам `set`, в порядке каталога. */
export function selectIds<T extends string>(all: readonly T[], set: readonly string[]): T[] {
  return all.filter((id) => !id.startsWith('mock.') && (set.length === 0 || set.some((prefix) => id.startsWith(prefix))))
}

/** Размер видимой плоскости на расстоянии `dist`: высота и ширина, м. */
export function viewSize(dist: number, aspect: number, fov = BENCH_FOV): { h: number; w: number } {
  const h = 2 * dist * Math.tan((fov * Math.PI) / 360)
  return { h, w: h * aspect }
}

/** Что в кадре: клетки с несколькими материалами либо один образец крупно. */
export interface BenchFrame {
  /** `cells` — клетки целиком, `part` — клетка в кадр не влезает, камера на одном образце. */
  mode: 'cells' | 'part'
  /** Клеток в строке и строк, влезающих в кадр. */
  cols: number
  rows: number
  /** Материалов на странице, число страниц, выбранная страница (после ограничения). */
  perPage: number
  pages: number
  page: number
  /** Номер первого материала страницы и их число. */
  first: number
  count: number
  /** Занятые столбцы и строки раскладки страницы. */
  usedCols: number
  usedRows: number
}

/**
 * Раскладка страницы. Пока клетка помещается в кадр по высоте, на странице столько клеток, сколько
 * влезает по ширине и высоте; ближе камера стоит на одном образце, и страница — один материал.
 */
export function benchFrame(total: number, dist: number, aspect: number, page: number, fov = BENCH_FOV): BenchFrame {
  if (!(total > 0)) throw new Error('Стенд материалов: нет ни одного материала (проверьте set=)')
  const { h, w } = viewSize(dist, aspect, fov)
  if (h < CELL_H) {
    const p = Math.min(Math.max(0, page), total - 1)
    return { mode: 'part', cols: 1, rows: 1, perPage: 1, pages: total, page: p, first: p, count: 1, usedCols: 1, usedRows: 1 }
  }
  const cols = Math.min(MAX_COLS, Math.max(1, Math.floor(w / CELL_W)))
  const rows = Math.min(MAX_ROWS, Math.max(1, Math.floor(h / CELL_H)))
  const perPage = cols * rows
  const pages = Math.ceil(total / perPage)
  const p = Math.min(Math.max(0, page), pages - 1)
  const first = p * perPage
  const count = Math.min(perPage, total - first)
  return { mode: 'cells', cols, rows, perPage, pages, page: p, first, count, usedCols: Math.min(cols, count), usedRows: Math.ceil(count / cols) }
}

/** Центр клетки с номером `slot` на странице (оси стенда: X вправо, Y вверх), м. Сетка по центру кадра. */
export function cellCenter(frame: BenchFrame, slot: number): [number, number] {
  const col = slot % frame.cols
  const row = Math.floor(slot / frame.cols)
  return [(col - (frame.usedCols - 1) / 2) * CELL_W, ((frame.usedRows - 1) / 2 - row) * CELL_H]
}

/** Центр образца в клетке относительно её центра, м. */
export function partOffset(part: BenchPart): [number, number] {
  const half = PART_PITCH / 2
  const dy = -LABEL_BAND / 2
  switch (part) {
    case 'swatch':
      return [-half, half + dy]
    case 'sphere':
      return [half, half + dy]
    case 'strip':
      return [-half, -half + dy]
    case 'panel':
      return [half, -half + dy]
  }
}

/** Куда смотрит камера: центр сетки клеток либо центр выбранного образца единственной клетки. */
export function cameraTarget(frame: BenchFrame, part: BenchPart): [number, number] {
  if (frame.mode === 'cells') return [0, 0]
  const [x, y] = partOffset(part)
  return [x, y]
}

/** Подписи в кадре: по умолчанию пока клетка не уже `minPx` пикселей. */
export function labelsVisible(labels: boolean | null, cellPx: number, minPx = 70): boolean {
  return labels ?? cellPx >= minPx
}

/** Подпись страницы: что в кадре. */
export function pageCaption(params: BenchParams, frame: BenchFrame, total: number, ev: number): string {
  const set = params.set.length > 0 ? ` set=${params.set.join(',')}` : ''
  const where = frame.mode === 'part' ? ` образец ${params.part}` : ''
  return `light=${params.light} dist=${params.dist} м EV100 ${ev}${set} · страница ${frame.page + 1}/${frame.pages} (${total} мат.)${where}`
}
