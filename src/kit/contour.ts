/**
 * Плоские контуры: построение (прямоугольник, окружность, паз, многоугольник, кольцевой сектор),
 * скругление, сдвиг, поворот, эквидистанта, площадь и точки под крепёж. Их принимают plate(),
 * flange(), ribbedPanel() из plate.ts и bentPlate() из shell.ts.
 *
 * Контур — массив точек [x, y] в метрах без повтора первой точки в конце; все построители дают обход
 * против часовой стрелки с центром в начале координат (ставится на место translateContour). Генераторы
 * принимают контуры в любом обходе и сами приводят наружный контур и отверстия к нужному. Углы — в
 * радианах, от +X к +Y. Число точек на дугах — из допуска прогиба уровня детализации (tess.ts).
 */
import { positive } from './check'
import { dedupe, loopArea, offsetLoopLeft, toLoop } from './loop'
import { type Lod, arcSegments, circleSegments } from './tess'

const HALF_PI = Math.PI / 2
const TWO_PI = Math.PI * 2

/** Точка контура [x, y], м. */
export type ContourPoint = [number, number]
/** Замкнутый контур: точки без повтора первой в конце. */
export type Contour = ContourPoint[]
/** Контур только для чтения — так его принимают все генераторы. */
export type ContourLike = readonly (readonly [number, number])[]

/** Прямоугольник с центром в начале координат (обход против часовой стрелки). */
export function rectContour(width: number, height: number): Contour {
  positive(width, 'Ширина прямоугольника')
  positive(height, 'Высота прямоугольника')
  const w = width / 2
  const h = height / 2
  return [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ]
}

/** Прямоугольник со скруглёнными углами; радиус уменьшается до половины меньшей стороны. */
export function roundedRectContour(width: number, height: number, radius: number, lod: Lod = 0): Contour {
  positive(width, 'Ширина прямоугольника')
  positive(height, 'Высота прямоугольника')
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  if (r <= 0) return rectContour(width, height)
  const k = arcSegments(r, HALF_PI, lod, 1)
  const hw = width / 2 - r
  const hh = height / 2 - r
  const centers: ContourPoint[] = [
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
    [-hw, -hh],
  ]
  const out: Contour = []
  for (let c = 0; c < 4; c++) {
    const [cx, cy] = centers[c]!
    const a0 = -HALF_PI + c * HALF_PI
    for (let j = 0; j <= k; j++) {
      const a = a0 + (HALF_PI * j) / k
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
    }
  }
  return dedupe(out)
}

/** Окружность с центром в начале координат; число отрезков — из допуска прогиба, если не задано. */
export function circleContour(radius: number, lod: Lod = 0, segments?: number): Contour {
  positive(radius, 'Радиус окружности')
  const n = Math.max(3, Math.round(segments ?? circleSegments(radius, lod)))
  const out: Contour = []
  for (let i = 0; i < n; i++) {
    const a = (TWO_PI * i) / n
    out.push([radius * Math.cos(a), radius * Math.sin(a)])
  }
  return out
}

/** Паз (продолговатое отверстие) вдоль X: полная длина length, ширина width, концы — полуокружности. */
export function slotContour(length: number, width: number, lod: Lod = 0): Contour {
  positive(width, 'Ширина паза')
  if (!(length >= width)) throw new Error('Длина паза не может быть меньше его ширины')
  const r = width / 2
  const c = (length - width) / 2
  const k = Math.max(2, Math.ceil(circleSegments(r, lod) / 2))
  const out: Contour = []
  for (let j = 0; j <= k; j++) {
    const a = -HALF_PI + (Math.PI * j) / k
    out.push([c + r * Math.cos(a), r * Math.sin(a)])
  }
  for (let j = 0; j <= k; j++) {
    const a = HALF_PI + (Math.PI * j) / k
    out.push([-c + r * Math.cos(a), r * Math.sin(a)])
  }
  return dedupe(out)
}

/** Правильный многоугольник: радиус описанной окружности, первая вершина на угле phase (рад). */
export function ngonContour(sides: number, radius: number, phase = 0): Contour {
  if (!Number.isInteger(sides) || sides < 3) throw new Error('У многоугольника должно быть целое число сторон, не меньше трёх')
  positive(radius, 'Радиус многоугольника')
  const out: Contour = []
  for (let i = 0; i < sides; i++) {
    const a = phase + (TWO_PI * i) / sides
    out.push([radius * Math.cos(a), radius * Math.sin(a)])
  }
  return out
}

/** Параметры arcContour(): кольцевой сектор или дуговой паз с центром в начале координат. */
export interface ArcContourOptions {
  /** Внутренний радиус, м (0 — сектор круга). */
  innerRadius: number
  /** Наружный радиус, м. */
  outerRadius: number
  /** Начальный угол, рад (от +X к +Y). */
  startAngle: number
  /** Конечный угол, рад; больше начального не более чем на 2π. */
  endAngle: number
  /** Скруглить концы полуокружностями (дуговой паз); иначе концы — по радиусам (кольцевой сектор). */
  roundEnds?: boolean
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
}

/** Кольцевой сектор или дуговой паз: облегчающие вырезы шпангоутов, регулировочные пазы. */
export function arcContour(o: ArcContourOptions): Contour {
  const lod = o.lod ?? 0
  positive(o.outerRadius, 'Наружный радиус дуги')
  if (!(o.innerRadius >= 0) || o.innerRadius >= o.outerRadius) throw new Error('Внутренний радиус дуги должен быть неотрицательным и меньше наружного')
  const span = o.endAngle - o.startAngle
  if (!(span > 0) || span >= TWO_PI) throw new Error('Конечный угол дуги должен быть больше начального менее чем на 2π')
  const round = o.roundEnds ?? false
  if (round && o.innerRadius <= 0) throw new Error('Дуговой паз со скруглёнными концами требует ненулевого внутреннего радиуса')
  const out: Contour = []
  const ko = arcSegments(o.outerRadius, span, lod, 1)
  for (let j = 0; j <= ko; j++) {
    const a = o.startAngle + (span * j) / ko
    out.push([o.outerRadius * Math.cos(a), o.outerRadius * Math.sin(a)])
  }
  const rm = (o.outerRadius + o.innerRadius) / 2
  const rr = (o.outerRadius - o.innerRadius) / 2
  const cap = (theta: number, from: number) => {
    const k = Math.max(2, Math.ceil(circleSegments(rr, lod) / 2))
    const mx = rm * Math.cos(theta)
    const my = rm * Math.sin(theta)
    for (let j = 1; j < k; j++) {
      const b = from + (Math.PI * j) / k
      out.push([mx + rr * Math.cos(b), my + rr * Math.sin(b)])
    }
  }
  if (round) cap(o.endAngle, o.endAngle)
  if (o.innerRadius > 0) {
    const ki = arcSegments(o.innerRadius, span, lod, 1)
    for (let j = 0; j <= ki; j++) {
      const a = o.endAngle - (span * j) / ki
      out.push([o.innerRadius * Math.cos(a), o.innerRadius * Math.sin(a)])
    }
  } else {
    out.push([0, 0])
  }
  if (round) cap(o.startAngle, o.startAngle + Math.PI)
  return dedupe(out)
}

/**
 * Скруглить все углы многоугольника радиусом radius (и выпуклые, и вогнутые). Радиус у каждого угла
 * уменьшается, если касательные не помещаются в половины соседних сторон.
 */
export function filletContour(contour: ContourLike, radius: number, lod: Lod = 0): Contour {
  if (!(radius >= 0)) throw new Error('Радиус скругления контура не может быть отрицательным')
  const p = toLoop(contour, 'Скругляемый контур')
  const n = p.length / 2
  const out: Contour = []
  for (let i = 0; i < n; i++) {
    const i0 = (i - 1 + n) % n
    const i2 = (i + 1) % n
    const x = p[2 * i]!
    const y = p[2 * i + 1]!
    let e1x = x - p[2 * i0]!
    let e1y = y - p[2 * i0 + 1]!
    let e2x = p[2 * i2]! - x
    let e2y = p[2 * i2 + 1]! - y
    const l1 = Math.hypot(e1x, e1y)
    const l2 = Math.hypot(e2x, e2y)
    e1x /= l1
    e1y /= l1
    e2x /= l2
    e2y /= l2
    const turn = Math.atan2(e1x * e2y - e1y * e2x, e1x * e2x + e1y * e2y)
    const r = Math.min(radius, (0.5 * Math.min(l1, l2)) / Math.tan(Math.abs(turn) / 2))
    if (Math.abs(turn) < 1e-9 || !(r > 1e-12) || Math.abs(turn) > Math.PI - 1e-6) {
      out.push([x, y])
      continue
    }
    const tl = r * Math.tan(Math.abs(turn) / 2)
    const sx = x - e1x * tl
    const sy = y - e1y * tl
    const side = turn > 0 ? 1 : -1
    const cx = sx - e1y * r * side
    const cy = sy + e1x * r * side
    const a0 = Math.atan2(sy - cy, sx - cx)
    const k = arcSegments(r, Math.abs(turn), lod, 1)
    for (let j = 0; j <= k; j++) {
      const a = a0 + (turn * j) / k
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
    }
  }
  return dedupe(out)
}

/** Сдвинуть контур. */
export function translateContour(contour: ContourLike, dx: number, dy: number): Contour {
  return contour.map((p) => [p[0] + dx, p[1] + dy] as ContourPoint)
}

/** Повернуть контур вокруг начала координат на угол angle (рад, от +X к +Y). */
export function rotateContour(contour: ContourLike, angle: number): Contour {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return contour.map((p) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c] as ContourPoint)
}

/** Площадь контура со знаком: положительна при обходе против часовой стрелки, м². */
export function contourArea(contour: ContourLike): number {
  let a = 0
  const n = contour.length
  for (let i = 0; i < n; i++) {
    const p = contour[i]!
    const q = contour[(i + 1) % n]!
    a += p[0] * q[1] - q[0] * p[1]
  }
  return a / 2
}

/**
 * Эквидистанта контура: каждая сторона сдвигается на distance наружу (отрицательное — внутрь),
 * углы срезаются «на ус». Возвращает null, если контур при этом вырождается (сторона меняет
 * направление, площадь меняет знак, «шпилька» в 180°). Надёжна для выпуклых и умеренно вогнутых контуров.
 */
export function offsetContour(contour: ContourLike, distance: number): Contour | null {
  if (!Number.isFinite(distance)) throw new Error('Смещение контура должно быть числом')
  const p = toLoop(contour, 'Смещаемый контур')
  const area = loopArea(p)
  const res = offsetLoopLeft(p, area > 0 ? -distance : distance)
  if (!res) return null
  const out: Contour = []
  for (let i = 0; i < res.length; i += 2) out.push([res[i]!, res[i + 1]!])
  return out
}

/** Точки на окружности: count отверстий под крепёж, первое — на угле phase (рад). */
export function boltCircle(count: number, radius: number, phase = 0): ContourPoint[] {
  if (!Number.isInteger(count) || count < 1) throw new Error('Число отверстий на окружности должно быть целым и положительным')
  positive(radius, 'Радиус окружности отверстий')
  const out: ContourPoint[] = []
  for (let i = 0; i < count; i++) {
    const a = phase + (TWO_PI * i) / count
    out.push([radius * Math.cos(a), radius * Math.sin(a)])
  }
  return out
}

/** Прямоугольная сетка nx × ny точек с шагами dx, dy, центрированная в начале координат (x меняется быстрее). */
export function gridPoints(nx: number, ny: number, dx: number, dy: number): ContourPoint[] {
  if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 1 || ny < 1) throw new Error('Размеры сетки должны быть целыми положительными числами')
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new Error('Шаги сетки должны быть числами')
  const out: ContourPoint[] = []
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out.push([(i - (nx - 1) / 2) * dx, (j - (ny - 1) / 2) * dy])
  return out
}
