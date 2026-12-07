/**
 * Оболочки и всё, что лежит на телах вращения: усечённые конусы, баки, днища, рефлекторы, сопла,
 * панели по поверхности вращения, гнутые листы с вырезами, маты экранно-вакуумной теплоизоляции.
 *
 * Корпус станции — ступенчатое тело вращения вокруг оси X. Соглашения те же, что в lathe.ts и place.ts:
 *   - азимут φ отсчитывается от +Y к +Z: точка на азимуте φ и радиусе r — (x, r·cos φ, r·sin φ); углы в радианах;
 *   - образующая задаётся в плоскости (x, r) и проходится так, что наружная сторона поверхности
 *     слева по ходу (как у контура outline(): «материал справа»); образующая, идущая в сторону +x
 *     при r > 0, даёт поверхность с нормалью от оси;
 *   - местная система на поверхности: +X — вдоль образующей (по оси станции на цилиндре),
 *     +Y — наружу по нормали, +Z — в сторону роста азимута.
 *
 * Развёртка (uv) везде в метрах.
 */
import { Matrix4, ShapeUtils, Vector2, Vector3 } from 'three'
import type { Rng } from '../core/random'
import { splitTriangle } from './deform'
import { lathe } from './lathe'
import type { MeshBuilder } from './mesh'
import { fbm2, gradientNoise2, hash2Unit } from './noise'
import { type OutlineVertex, type Profile, outline } from './profile'
import { type Lod, arcSegments, chordTolerance, circleSegments } from './tess'

const TAU = Math.PI * 2

// =============================================================================================
// Кривые.

export interface CurveOptions {
  /** Уровень детализации: допуск стрелки прогиба по умолчанию. */
  lod?: Lod
  /** Допустимое отклонение хорды от кривой, м (по умолчанию — допуск уровня детализации). */
  tolerance?: number
  /** Фиксированное число равных шагов по параметру; отменяет подбор по допуску. */
  segments?: number
  /** Пометить гладкой первую вершину (кривая продолжает предыдущий отрезок без излома). */
  smoothStart?: boolean
  /** Пометить гладкой последнюю вершину (следующий отрезок продолжает кривую без излома). */
  smoothEnd?: boolean
}

function pointSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  return Math.hypot(px - ax - dx * t, py - ay - dy * t)
}

/**
 * Значения параметра, при которых ломаная по точкам fn(t) отходит от кривой не больше `tol`.
 * Отрезок делится пополам, пока точка на ¼, ½ или ¾ отрезка параметра отстоит от хорды больше допуска.
 */
function adaptiveParams(fn: (t: number) => readonly [number, number], t0: number, t1: number, tol: number, minSegments = 4, maxDepth = 18): number[] {
  const out: number[] = [t0]
  const check = (t: number) => {
    const p = fn(t)
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error(`Кривая вернула не число при t = ${t}`)
    return p
  }
  const refine = (ta: number, pa: readonly [number, number], tb: number, pb: readonly [number, number], depth: number): void => {
    if (depth < maxDepth) {
      let deviates = false
      for (const f of [0.5, 0.25, 0.75]) {
        const q = check(ta + (tb - ta) * f)
        if (pointSegmentDistance(q[0], q[1], pa[0], pa[1], pb[0], pb[1]) > tol) {
          deviates = true
          break
        }
      }
      if (deviates) {
        const tm = (ta + tb) / 2
        const pm = check(tm)
        refine(ta, pa, tm, pm, depth + 1)
        refine(tm, pm, tb, pb, depth + 1)
        return
      }
    }
    out.push(tb)
  }
  let ta = t0
  let pa = check(t0)
  for (let k = 1; k <= minSegments; k++) {
    const tb = k === minSegments ? t1 : t0 + ((t1 - t0) * k) / minSegments
    const pb = check(tb)
    refine(ta, pa, tb, pb, 0)
    ta = tb
    pa = pb
  }
  return out
}

/**
 * Точки плоской кривой fn(t), t ∈ [t0, t1], как вершины для outline() и далее lathe():
 * оживальные носки, сферические днища, профили сопел.
 *
 * Внутренние вершины помечены гладкими (нормали усредняются, излома нет). Концевые — нет, если
 * не заданы smoothStart/smoothEnd: стык кривой с соседним отрезком по умолчанию считается изломом.
 * Число точек подбирается так, чтобы хорда отходила от кривой не больше допуска (или задаётся segments).
 */
export function curveVertices(fn: (t: number) => readonly [number, number], t0: number, t1: number, options: CurveOptions = {}): OutlineVertex[] {
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t0 === t1) throw new Error('Кривая: нужен непустой конечный отрезок параметра')
  let params: number[]
  if (options.segments !== undefined) {
    const n = options.segments
    if (!Number.isInteger(n) || n < 1) throw new Error('Кривая: число отрезков должно быть целым положительным')
    params = []
    for (let i = 0; i <= n; i++) params.push(i === n ? t1 : t0 + ((t1 - t0) * i) / n)
  } else {
    const tol = options.tolerance ?? chordTolerance(options.lod ?? 0)
    if (!(tol > 0)) throw new Error('Кривая: допуск должен быть положительным')
    params = adaptiveParams(fn, t0, t1, tol)
  }
  const out: OutlineVertex[] = []
  for (let i = 0; i < params.length; i++) {
    const p = fn(params[i]!)
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error(`Кривая вернула не число при t = ${params[i]}`)
    const last = out[out.length - 1]
    if (last && Math.hypot(last.x - p[0], last.y - p[1]) < 1e-12) continue
    const end = i === 0 ? options.smoothStart === true : i === params.length - 1 ? options.smoothEnd === true : true
    out.push(end ? { x: p[0], y: p[1], smooth: true } : { x: p[0], y: p[1] })
  }
  if (out.length < 2) throw new Error('Кривая вырождена в точку')
  return out
}

/**
 * Уменьшить скругления вершин так, чтобы они помещались в соседние отрезки: каждое скругление
 * занимает на отрезке не больше половины его длины, если на другом конце тоже скругление, иначе 0,9.
 */
function fitFillets(vertices: OutlineVertex[], closed: boolean): void {
  const n = vertices.length
  for (let i = 0; i < n; i++) {
    const v = vertices[i]!
    if (!v.fillet || v.fillet <= 0) continue
    const hasPrev = closed || i > 0
    const hasNext = closed || i < n - 1
    if (!hasPrev || !hasNext) continue
    const prev = vertices[(i - 1 + n) % n]!
    const next = vertices[(i + 1) % n]!
    const l1 = Math.hypot(v.x - prev.x, v.y - prev.y)
    const l2 = Math.hypot(next.x - v.x, next.y - v.y)
    if (l1 < 1e-12 || l2 < 1e-12) {
      v.fillet = undefined
      continue
    }
    const d1x = (v.x - prev.x) / l1
    const d1y = (v.y - prev.y) / l1
    const d2x = (next.x - v.x) / l2
    const d2y = (next.y - v.y) / l2
    const turn = Math.abs(Math.atan2(d1x * d2y - d1y * d2x, d1x * d2x + d1y * d2y))
    if (turn < 1e-6) {
      v.fillet = undefined
      continue
    }
    const share1 = prev.fillet && prev.fillet > 0 && (closed || i - 1 > 0) ? 0.48 : 0.9
    const share2 = next.fillet && next.fillet > 0 && (closed || i + 1 < n - 1) ? 0.48 : 0.9
    const maxTangent = Math.min(l1 * share1, l2 * share2)
    const maxFillet = maxTangent / Math.tan(turn / 2)
    if (v.fillet > maxFillet) v.fillet = maxFillet
  }
}

// =============================================================================================
// Простые оболочки на lathe.

export interface FrustumOptions {
  /** Радиус в начале (x = 0), м; ноль — вершина конуса. */
  radiusStart: number
  /** Радиус в конце (x = length), м; ноль — вершина конуса. */
  radiusEnd: number
  /** Длина вдоль оси X, м; тело занимает x от 0 до length. */
  length: number
  /** Закрыть торец в начале (по умолчанию да). Открытый торец оставляет незамкнутую оболочку. */
  capStart?: boolean
  /** Закрыть торец в конце (по умолчанию да). */
  capEnd?: boolean
  /** Радиус скругления кромок закрытых торцов, м (по умолчанию 0); уменьшается, если не помещается. */
  bevel?: number
  lod?: Lod
  /** Число сегментов по окружности; по умолчанию из допуска стрелки. */
  segments?: number
}

/** Усечённый конус (или конус, или цилиндр) вдоль оси X. С закрытыми торцами — замкнутое тело. */
export function frustum(builder: MeshBuilder, o: FrustumOptions): void {
  const lod = o.lod ?? 0
  const r0 = o.radiusStart
  const r1 = o.radiusEnd
  if (!(r0 >= 0) || !(r1 >= 0)) throw new Error('Усечённый конус: радиусы не могут быть отрицательными')
  if (r0 === 0 && r1 === 0) throw new Error('Усечённый конус: хотя бы один радиус должен быть положительным')
  if (!(o.length > 0)) throw new Error('Усечённый конус: длина должна быть положительной')
  const bevel = o.bevel ?? 0
  if (!(bevel >= 0)) throw new Error('Усечённый конус: скругление не может быть отрицательным')
  const capStart = (o.capStart ?? true) && r0 > 0
  const capEnd = (o.capEnd ?? true) && r1 > 0
  const f = bevel > 0 ? bevel : undefined
  const v: OutlineVertex[] = []
  if (capStart || r0 === 0) v.push({ x: 0, y: 0 })
  if (r0 > 0) v.push({ x: 0, y: r0, fillet: capStart ? f : undefined })
  if (r1 > 0) v.push({ x: o.length, y: r1, fillet: capEnd ? f : undefined })
  if (capEnd || r1 === 0) v.push({ x: o.length, y: 0 })
  fitFillets(v, false)
  lathe(builder, outline(v, { lod }), { lod, segments: o.segments })
}

export interface CapsuleOptions {
  /** Радиус, м. */
  radius: number
  /** Полная длина вдоль оси X вместе с полусферами, м (не меньше двух радиусов); тело занимает x от 0 до length. */
  length: number
  lod?: Lod
  /** Число сегментов по окружности. */
  segments?: number
}

/** Цилиндр с полусферическими днищами вдоль оси X — баллон, бак. Замкнутое тело. */
export function capsule(builder: MeshBuilder, o: CapsuleOptions): void {
  const lod = o.lod ?? 0
  const r = o.radius
  if (!(r > 0)) throw new Error('Баллон: радиус должен быть положительным')
  if (!(o.length >= 2 * r - 1e-12)) throw new Error(`Баллон: длина ${o.length} м меньше двух радиусов`)
  const L = Math.max(o.length, 2 * r)
  const quarter = -Math.tan(Math.PI / 8) // четверть окружности, поворот вправо
  const profile = outline(
    [
      { x: 0, y: 0, bulge: quarter },
      { x: r, y: r, smooth: true },
      { x: L - r, y: r, bulge: quarter, smooth: true },
      { x: L, y: 0 },
    ],
    { lod },
  )
  lathe(builder, profile, { lod, segments: o.segments })
}

export interface DishOptions {
  /** Диаметр раскрыва, м. */
  diameter: number
  /** Глубина чаши от вершины до плоскости раскрыва, м. Задаётся она или фокусное расстояние. */
  depth?: number
  /** Фокусное расстояние параболоида, м. */
  focalLength?: number
  /** Толщина оболочки по нормали, м. */
  thickness: number
  /** Радиус скругления кромки раскрыва, м (по умолчанию min(1 мм, 0,4·толщины)). */
  rimBevel?: number
  lod?: Lod
  /** Число сегментов по окружности. */
  segments?: number
}

/**
 * Параболический рефлектор — замкнутое тело: вогнутая рабочая поверхность x = r²/(4f) смотрит в +X,
 * вершина в начале координат; тыльная поверхность смещена от рабочей на толщину по нормали (в сторону −X);
 * кромка раскрыва перпендикулярна поверхности и скруглена.
 */
export function dish(builder: MeshBuilder, o: DishOptions): void {
  const lod = o.lod ?? 0
  const R = o.diameter / 2
  if (!(R > 0)) throw new Error('Рефлектор: диаметр должен быть положительным')
  if ((o.depth === undefined) === (o.focalLength === undefined)) throw new Error('Рефлектор: задайте либо глубину, либо фокусное расстояние')
  const f = o.focalLength ?? (R * R) / (4 * o.depth!)
  if (!(f > 0) || !Number.isFinite(f)) throw new Error('Рефлектор: глубина и фокусное расстояние должны быть положительными')
  const t = o.thickness
  if (!(t > 0)) throw new Error('Рефлектор: толщина должна быть положительной')
  if (t > R * 0.5) throw new Error('Рефлектор: толщина больше половины радиуса раскрыва')
  const tol = chordTolerance(lod)
  const front = (r: number): readonly [number, number] => [(r * r) / (4 * f), r]
  const back = (r: number): readonly [number, number] => {
    const k = r / (2 * f)
    const len = Math.sqrt(1 + k * k)
    return [(r * r) / (4 * f) - t / len, r + (t * k) / len]
  }
  const backParams = adaptiveParams(back, 0, R, tol)
  const frontParams = adaptiveParams(front, 0, R, tol)
  const v: OutlineVertex[] = []
  for (let i = 0; i < backParams.length; i++) {
    const p = back(backParams[i]!)
    v.push(i === 0 || i === backParams.length - 1 ? { x: p[0], y: p[1] } : { x: p[0], y: p[1], smooth: true })
  }
  for (let i = frontParams.length - 1; i >= 0; i--) {
    const p = front(frontParams[i]!)
    v.push(i === 0 || i === frontParams.length - 1 ? { x: p[0], y: p[1] } : { x: p[0], y: p[1], smooth: true })
  }
  const bevel = Math.min(o.rimBevel ?? Math.min(0.001, 0.4 * t), 0.45 * t)
  if (!(bevel >= 0)) throw new Error('Рефлектор: скругление кромки не может быть отрицательным')
  if (bevel > 0) {
    v[backParams.length - 1]!.fillet = bevel
    v[backParams.length]!.fillet = bevel
    fitFillets(v, false)
  }
  lathe(builder, outline(v, { lod }), { lod, segments: o.segments })
}

export interface NozzleOptions {
  /** Радиус горла, м. Горло лежит в плоскости x = 0. */
  throatRadius: number
  /** Радиус выходного среза по внутренней поверхности, м. */
  exitRadius: number
  /** Длина расширяющейся части от горла до среза, м; срез — в плоскости x = length. */
  length: number
  /** Толщина стенки по нормали, м (меньше 0,3 радиуса горла). */
  wall: number
  /**
   * Угол сужающейся части перед горлом, рад (по умолчанию 30°, не больше 60°): дуга радиусом 1,5 радиуса
   * горла продолжается вверх по потоку до этого угла; плоский торец входа — в плоскости
   * x = −1,5·throatRadius·sin(inletAngle). Ноль — сопло начинается прямо в горле (x = 0).
   */
  inletAngle?: number
  /** Угол раструба сразу за горлом, рад; по умолчанию подбирается по средней конусности. */
  entranceAngle?: number
  /** Угол раструба на срезе, рад; по умолчанию подбирается по средней конусности. */
  exitAngle?: number
  /** Радиус скругления кромок среза и входа, м (по умолчанию min(0,5 мм, 0,3 стенки)). */
  bevel?: number
  lod?: Lod
  /** Число сегментов по окружности. */
  segments?: number
}

/**
 * Колоколообразное сопло (приближение Рао): за горлом — дуга радиусом 0,382 радиуса горла до угла
 * раскрытия, затем квадратичная кривая Безье к срезу с заданным углом выхода. Тонкостенное замкнутое
 * тело: внутренняя поверхность, наружная (смещённая на толщину стенки), кромка среза и торец входа.
 */
export function nozzle(builder: MeshBuilder, o: NozzleOptions): void {
  const lod = o.lod ?? 0
  const Rt = o.throatRadius
  const Re = o.exitRadius
  const L = o.length
  const w = o.wall
  if (!(Rt > 0)) throw new Error('Сопло: радиус горла должен быть положительным')
  if (!(Re > Rt)) throw new Error('Сопло: радиус среза должен быть больше радиуса горла')
  if (!(L > 0)) throw new Error('Сопло: длина должна быть положительной')
  const Rd = 0.382 * Rt
  if (!(w > 0) || w > 0.8 * Rd) throw new Error(`Сопло: толщина стенки должна быть от 0 до ${(0.8 * Rd).toFixed(5)} м (0,3 радиуса горла)`)
  const inlet = o.inletAngle ?? Math.PI / 6
  if (!(inlet >= 0) || inlet > Math.PI / 3) throw new Error('Сопло: угол сужающейся части должен быть от 0 до 60°')
  const mean = Math.atan((Re - Rt) / L)
  const thetaN = o.entranceAngle ?? Math.min((50 * Math.PI) / 180, Math.max(1.6 * mean, mean + 0.1))
  const thetaE = o.exitAngle ?? Math.max((2 * Math.PI) / 180, 0.35 * mean)
  if (!(thetaN > 0 && thetaN < Math.PI / 2) || !(thetaE >= 0 && thetaE < thetaN)) throw new Error('Сопло: углы раструба должны удовлетворять 0 ≤ выход < вход < 90°')
  const Ru = 1.5 * Rt
  // Точка конца дуги горла и контрольная точка кривой Безье — пересечение касательных.
  const nx = Rd * Math.sin(thetaN)
  const nr = Rt + Rd * (1 - Math.cos(thetaN))
  const tn = Math.tan(thetaN)
  const te = Math.tan(thetaE)
  const qx = nx + (Re - nr - (L - nx) * te) / (tn - te)
  const qr = nr + (qx - nx) * tn
  if (!(qx > nx + 1e-9 && qx < L - 1e-9)) {
    throw new Error('Сопло: при таких углах раструб не строится — увеличьте угол на входе или уменьшите угол на срезе')
  }

  // Внутренняя кривая из трёх кусков: точка и нормаль внутрь стенки (влево по ходу +x).
  type Piece = (t: number) => readonly [number, number, number, number]
  const pieces: { fn: Piece; t0: number; t1: number }[] = []
  if (inlet > 0) {
    pieces.push({
      fn: (b) => [-Ru * Math.sin(b), Rt + Ru * (1 - Math.cos(b)), Math.sin(b), Math.cos(b)],
      t0: inlet,
      t1: 0,
    })
  }
  pieces.push({
    fn: (g) => [Rd * Math.sin(g), Rt + Rd * (1 - Math.cos(g)), -Math.sin(g), Math.cos(g)],
    t0: 0,
    t1: thetaN,
  })
  pieces.push({
    fn: (u) => {
      const a = (1 - u) * (1 - u)
      const b = 2 * u * (1 - u)
      const c = u * u
      const dx = 2 * (1 - u) * (qx - nx) + 2 * u * (L - qx)
      const dr = 2 * (1 - u) * (qr - nr) + 2 * u * (Re - qr)
      const len = Math.hypot(dx, dr)
      return [a * nx + b * qx + c * L, a * nr + b * qr + c * Re, -dr / len, dx / len]
    },
    t0: 0,
    t1: 1,
  })
  const tol = chordTolerance(lod)
  const inner: [number, number][] = []
  const outer: [number, number][] = []
  for (const piece of pieces) {
    const params = adaptiveParams((t) => {
      const p = piece.fn(t)
      return [p[0], p[1]]
    }, piece.t0, piece.t1, tol)
    for (let i = inner.length === 0 ? 0 : 1; i < params.length; i++) {
      const p = piece.fn(params[i]!)
      inner.push([p[0], p[1]])
      outer.push([p[0] + w * p[2], p[1] + w * p[3]])
    }
  }
  const n = inner.length
  // Кромка среза — в плоскости x = length: наружная поверхность продолжена по касательной до неё.
  outer[n - 1] = [L, Re + w / Math.cos(thetaE)]
  // Торец входа — в плоскости x = −1,5·Rt·sin(inlet): наружная дуга (концентрическая, радиус Ru − w) продолжена до неё.
  if (inlet > 0) {
    const b = Math.asin(Math.min(1, (Ru * Math.sin(inlet)) / (Ru - w)))
    outer[0] = [-Ru * Math.sin(inlet), Rt + Ru - (Ru - w) * Math.cos(b)]
  }
  // Замкнутый контур по часовой стрелке: наружная поверхность к срезу, кромка, внутренняя назад, торец входа.
  const v: OutlineVertex[] = []
  for (let i = 0; i < n; i++) {
    const p = outer[i]!
    v.push(i === 0 || i === n - 1 ? { x: p[0], y: p[1] } : { x: p[0], y: p[1], smooth: true })
  }
  for (let i = n - 1; i >= 0; i--) {
    const p = inner[i]!
    v.push(i === 0 || i === n - 1 ? { x: p[0], y: p[1] } : { x: p[0], y: p[1], smooth: true })
  }
  const bevel = Math.min(o.bevel ?? Math.min(0.0005, 0.3 * w), 0.45 * w)
  if (!(bevel >= 0)) throw new Error('Сопло: скругление не может быть отрицательным')
  if (bevel > 0) {
    v[0]!.fillet = bevel
    v[n - 1]!.fillet = bevel
    v[n]!.fillet = bevel
    v[2 * n - 1]!.fillet = bevel
    fitFillets(v, true)
  }
  lathe(builder, outline(v, { closed: true, lod }), { lod, segments: o.segments })
}

// =============================================================================================
// Образующая поверхности вращения.

/** Образующая, заданная функцией радиуса от продольной координаты. */
export interface GeneratrixFunction {
  /** Радиус поверхности как функция x, м; должна быть гладкой и неотрицательной на [xStart, xEnd]. */
  r: (x: number) => number
  /** Начало образующей по оси X, м. */
  xStart: number
  /** Конец образующей по оси X, м (больше начала). */
  xEnd: number
}

/**
 * Образующая поверхности вращения вокруг оси X, на которой лежит деталь:
 *   - ломаная из точек [x, r]: прямые отрезки, в каждой вершине — излом (жёсткое ребро);
 *   - функция r(x) на отрезке [xStart, xEnd] — гладкая кривая;
 *   - контур outline() в координатах (x, r) — с его скруглениями, дугами и пометками гладкости.
 * Наружная сторона — слева по ходу (у образующей, идущей в +x, — от оси). Длина дуги образующей s
 * отсчитывается от её первой точки.
 */
export type Generatrix = readonly (readonly [number, number])[] | GeneratrixFunction | Profile

/** Образующая, приведённая к ломаной с нормалями. */
interface Meridian {
  n: number
  x: Float64Array
  r: Float64Array
  /** Длина дуги от начала, м. */
  s: Float64Array
  /** Нормаль отрезка i → i+1 (влево по ходу). */
  segNx: Float64Array
  segNr: Float64Array
  /** Нормали для затенения в вершине: со стороны входящего и исходящего отрезка (различны на изломе). */
  inNx: Float64Array
  inNr: Float64Array
  outNx: Float64Array
  outNr: Float64Array
  /** Направление смещения в вершине: смещённые отрезки сходятся в точке p + h·m (усиленная биссектриса). */
  mx: Float64Array
  mr: Float64Array
  hard: Uint8Array
  length: number
  /** x первой точки: развёрнутая продольная координата равна xStart + s. */
  xStart: number
}

interface MeridianPoint {
  /** Точка образующей на поверхности. */
  x: number
  r: number
  /** Направление смещения над поверхностью (умножается на высоту). */
  mx: number
  mr: number
  /** Единичная нормаль для затенения. */
  nx: number
  nr: number
}

function newMeridianPoint(): MeridianPoint {
  return { x: 0, r: 0, mx: 0, mr: 0, nx: 0, nr: 0 }
}

/**
 * Собрать ломаную образующую. hardAt(i) — излом в вершине i; normals — заданные нормали вершин
 * (для контура outline), иначе нормали вычисляются по отрезкам.
 */
function makeMeridian(
  xs: readonly number[],
  rs: readonly number[],
  hardAt: (i: number) => boolean,
  given?: { inX: number[]; inR: number[]; outX: number[]; outR: number[] },
): Meridian {
  const n = xs.length
  if (n < 2) throw new Error('Образующая должна содержать не меньше двух различных точек')
  const m: Meridian = {
    n,
    x: Float64Array.from(xs),
    r: Float64Array.from(rs),
    s: new Float64Array(n),
    segNx: new Float64Array(n - 1),
    segNr: new Float64Array(n - 1),
    inNx: new Float64Array(n),
    inNr: new Float64Array(n),
    outNx: new Float64Array(n),
    outNr: new Float64Array(n),
    mx: new Float64Array(n),
    mr: new Float64Array(n),
    hard: new Uint8Array(n),
    length: 0,
    xStart: xs[0]!,
  }
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(xs[i]!) || !Number.isFinite(rs[i]!)) throw new Error('Образующая содержит не число')
    if (rs[i]! < 0) throw new Error(`Образующая: отрицательный радиус ${rs[i]} в точке ${i}`)
  }
  for (let i = 0; i < n - 1; i++) {
    const dx = m.x[i + 1]! - m.x[i]!
    const dr = m.r[i + 1]! - m.r[i]!
    const len = Math.hypot(dx, dr)
    if (len < 1e-12) throw new Error('Образующая: совпадающие соседние точки')
    m.s[i + 1] = m.s[i]! + len
    m.segNx[i] = -dr / len
    m.segNr[i] = dx / len
  }
  m.length = m.s[n - 1]!
  for (let i = 0; i < n; i++) {
    const a = i > 0 ? i - 1 : 0
    const b = i < n - 1 ? i : n - 2
    const ax = m.segNx[a]!
    const ar = m.segNr[a]!
    const bx = m.segNx[b]!
    const br = m.segNr[b]!
    const dot = ax * bx + ar * br
    if (1 + dot < 1e-3) throw new Error(`Образующая поворачивает назад в точке ${i}`)
    m.mx[i] = (ax + bx) / (1 + dot)
    m.mr[i] = (ar + br) / (1 + dot)
    const hard = i > 0 && i < n - 1 && hardAt(i)
    m.hard[i] = hard ? 1 : 0
    if (given) {
      m.inNx[i] = given.inX[i]!
      m.inNr[i] = given.inR[i]!
      m.outNx[i] = given.outX[i]!
      m.outNr[i] = given.outR[i]!
    } else if (hard) {
      m.inNx[i] = ax
      m.inNr[i] = ar
      m.outNx[i] = bx
      m.outNr[i] = br
    } else {
      const sx = ax + bx
      const sr = ar + br
      const len = Math.hypot(sx, sr)
      m.inNx[i] = m.outNx[i] = sx / len
      m.inNr[i] = m.outNr[i] = sr / len
    }
  }
  return m
}

/** Цилиндр радиуса R: прямая образующая вдоль +X, продолжается в обе стороны; s = x. */
function cylinderMeridian(radius: number): Meridian {
  if (!(radius > 0) || !Number.isFinite(radius)) throw new Error('Радиус цилиндра должен быть положительным')
  return makeMeridian([0, 1], [radius, radius], () => false)
}

/**
 * Привести образующую к ломаной. Функцию r(x) дробим по допуску `tol` (для панелей — допуск уровня
 * детализации; для отображения развёрток — мелкий постоянный, чтобы точки не зависели от уровня).
 */
function resolveMeridian(g: Generatrix, tol: number): Meridian {
  if (Array.isArray(g)) {
    const pts = g as readonly (readonly [number, number])[]
    const xs: number[] = []
    const rs: number[] = []
    for (const p of pts) {
      if (xs.length > 0 && Math.hypot(p[0] - xs[xs.length - 1]!, p[1] - rs[rs.length - 1]!) < 1e-9) continue
      xs.push(p[0])
      rs.push(p[1])
    }
    // Изломы — во всех вершинах, где направление действительно меняется.
    return makeMeridian(xs, rs, (i) => {
      const ax = xs[i]! - xs[i - 1]!
      const ar = rs[i]! - rs[i - 1]!
      const bx = xs[i + 1]! - xs[i]!
      const br = rs[i + 1]! - rs[i]!
      return Math.abs(ax * br - ar * bx) > 1e-9 * Math.hypot(ax, ar) * Math.hypot(bx, br)
    })
  }
  if ('strips' in g) {
    if (g.closed) throw new Error('Образующая должна быть незамкнутым контуром')
    const xs: number[] = []
    const rs: number[] = []
    const inX: number[] = []
    const inR: number[] = []
    const outX: number[] = []
    const outR: number[] = []
    const hard: boolean[] = []
    for (const strip of g.strips) {
      for (let j = 0; j < strip.length; j++) {
        const p = strip[j]!
        const k = xs.length - 1
        if (k >= 0 && Math.hypot(p.x - xs[k]!, p.y - rs[k]!) < 1e-9) {
          // Стык полос: та же точка, другая нормаль — излом.
          outX[k] = p.nx
          outR[k] = p.ny
          if (j === 0) hard[k] = true
          continue
        }
        xs.push(p.x)
        rs.push(p.y)
        inX.push(p.nx)
        inR.push(p.ny)
        outX.push(p.nx)
        outR.push(p.ny)
        hard.push(false)
      }
    }
    return makeMeridian(xs, rs, (i) => hard[i] === true, { inX, inR, outX, outR })
  }
  const fn = g as GeneratrixFunction
  if (!(fn.xEnd > fn.xStart)) throw new Error('Образующая-функция: xEnd должен быть больше xStart')
  const params = adaptiveParams((x) => [x, fn.r(x)], fn.xStart, fn.xEnd, tol, 8)
  const rs = params.map((x) => fn.r(x))
  return makeMeridian(params, rs, () => false)
}

/** Мелкий постоянный допуск для образующих, по которым отображаются развёртки и маты. */
const FINE_TOLERANCE = 2e-5

/** Поверхность из пары «радиус или образующая». */
function surfaceMeridian(radius: number | undefined, generatrix: Generatrix | undefined, tol: number): Meridian {
  if ((radius === undefined) === (generatrix === undefined)) throw new Error('Задайте либо радиус цилиндра, либо образующую')
  return radius !== undefined ? cylinderMeridian(radius) : resolveMeridian(generatrix!, tol)
}

/**
 * Точка образующей на длине дуги s (вне [0, length] — продолжение крайних отрезков).
 * side = −1 в вершине-изломе берёт нормаль входящего отрезка, +1 — исходящего.
 */
function meridianAt(m: Meridian, s: number, side: number, out: MeridianPoint): MeridianPoint {
  const n = m.n
  const S = m.s
  let i: number
  if (s <= S[0]!) i = 0
  else if (s >= S[n - 1]!) i = n - 2
  else {
    let lo = 0
    let hi = n - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (S[mid]! <= s) lo = mid
      else hi = mid
    }
    i = lo
  }
  if (side < 0 && i > 0 && s === S[i]) i -= 1
  const s0 = S[i]!
  const s1 = S[i + 1]!
  const t = (s - s0) / (s1 - s0)
  out.x = m.x[i]! + (m.x[i + 1]! - m.x[i]!) * t
  out.r = m.r[i]! + (m.r[i + 1]! - m.r[i]!) * t
  if (s === s0) {
    out.mx = m.mx[i]!
    out.mr = m.mr[i]!
  } else if (s === s1) {
    out.mx = m.mx[i + 1]!
    out.mr = m.mr[i + 1]!
  } else {
    out.mx = m.segNx[i]!
    out.mr = m.segNr[i]!
  }
  const tc = t < 0 ? 0 : t > 1 ? 1 : t
  const nx = m.outNx[i]! + (m.inNx[i + 1]! - m.outNx[i]!) * tc
  const nr = m.outNr[i]! + (m.inNr[i + 1]! - m.outNr[i]!) * tc
  const len = Math.hypot(nx, nr) || 1
  out.nx = nx / len
  out.nr = nr / len
  return out
}

/** Длина дуги образующей до первой точки с продольной координатой x (образующая монотонна по x на этом участке). */
function arcLengthAtX(m: Meridian, x: number): number {
  const n = m.n
  for (let i = 0; i < n - 1; i++) {
    const x0 = m.x[i]!
    const x1 = m.x[i + 1]!
    const lo = Math.min(x0, x1)
    const hi = Math.max(x0, x1)
    if (x >= lo - 1e-12 && x <= hi + 1e-12 && hi - lo > 1e-12) {
      return m.s[i]! + ((x - x0) / (x1 - x0)) * (m.s[i + 1]! - m.s[i]!)
    }
  }
  // Продолжение крайних отрезков (у цилиндра — всюду).
  const firstDx = m.x[1]! - m.x[0]!
  const lastDx = m.x[n - 1]! - m.x[n - 2]!
  if (Math.abs(firstDx) > 1e-12 && (x - m.x[0]!) / firstDx < 0) return ((x - m.x[0]!) / firstDx) * m.s[1]!
  if (Math.abs(lastDx) > 1e-12 && (x - m.x[n - 1]!) / lastDx > 0) {
    return m.s[n - 1]! + ((x - m.x[n - 1]!) / lastDx) * (m.s[n - 1]! - m.s[n - 2]!)
  }
  throw new Error(`Продольная координата ${x} м не лежит на образующей`)
}

// =============================================================================================
// Панель по поверхности вращения.

export interface RevolvedPanelOptions {
  /** Образующая поверхности, на которой лежит панель; панель занимает её целиком. */
  generatrix: Generatrix
  /** Начальный азимут, рад (от +Y к +Z). */
  azimuthStart: number
  /** Конечный азимут, рад; больше начального не более чем на 2π (полный оборот не допускается). */
  azimuthEnd: number
  /** Толщина панели по нормали, м. */
  thickness: number
  /** Зазор между поверхностью и нижней гранью панели по нормали, м (по умолчанию 0). */
  offset?: number
  /**
   * Радиус скругления всех рёбер, м (по умолчанию min(1 мм, 0,3 толщины)); ограничивается 0,45 толщины
   * и размеров панели; меньше половины допуска стрелки — рёбра острые.
   */
  bevel?: number
  lod?: Lod
  /** Радиус, по которому считается окружная координата развёртки v; по умолчанию местный. */
  uvRadius?: number
  /** Число сегментов по окружности; по умолчанию из допуска стрелки по наружному радиусу. */
  segments?: number
}

interface AxisNode {
  /** Тангенс наклона нормали к оси на скруглении (0 на плоской части). */
  tan: number
  /** −1 — скругление у начала оси, +1 — у конца, 0 — внутренний узел. */
  side: number
  /** Для внутреннего узла: длина дуги s (ось образующей) или доля внутреннего диапазона (ось азимута). */
  value: number
  /** Сторона нормали в вершине-изломе образующей. */
  nside: number
  /** После этого узла сетка грани разрывается (излом образующей). */
  breakAfter: boolean
}

function bevelNodes(k: number, interior: AxisNode[]): AxisNode[] {
  const nodes: AxisNode[] = []
  if (k === 0) {
    nodes.push({ tan: 0, side: -1, value: 0, nside: 1, breakAfter: false })
    nodes.push(...interior)
    nodes.push({ tan: 0, side: 1, value: 0, nside: -1, breakAfter: false })
    return nodes
  }
  for (let i = 0; i <= k; i++) nodes.push({ tan: Math.tan((-Math.PI / 4) * (1 - i / k)), side: -1, value: 0, nside: 1, breakAfter: false })
  nodes.push(...interior)
  for (let i = 0; i <= k; i++) nodes.push({ tan: Math.tan((Math.PI / 4) * (i / k)), side: 1, value: 0, nside: -1, breakAfter: false })
  return nodes
}

/**
 * Панель-плита, повторяющая поверхность вращения между двумя азимутами: радиатор, крышка, сегмент
 * обтекателя. Замкнутое тело: наружная и внутренняя грани (смещения поверхности по нормали на offset
 * и offset + thickness), боковые стенки по азимутам (в плоскостях через ось) и торцы по концам
 * образующей. Все рёбра скруглены радиусом bevel (сетка граней — как у скруглённой коробки, но в
 * криволинейных координатах «длина дуги образующей — азимут — высота»). На изломах образующей
 * нормали разделены.
 *
 * Развёртка: u — длина дуги образующей, v — окружная длина дуги (азимут × местный радиус или uvRadius);
 * на боковых стенках и торцах координата продолжается через кромку на высоту.
 */
export function revolvedPanel(builder: MeshBuilder, o: RevolvedPanelOptions): void {
  const lod = o.lod ?? 0
  const tol = chordTolerance(lod)
  const m = resolveMeridian(o.generatrix, tol)
  const phi0 = o.azimuthStart
  const phi1 = o.azimuthEnd
  const span = phi1 - phi0
  if (!Number.isFinite(span) || !(span > 0)) throw new Error('Панель: конечный азимут должен быть больше начального')
  if (span >= TAU - 1e-9) throw new Error('Панель: полный оборот не допускается — для кольца используйте lathe()')
  const thickness = o.thickness
  if (!(thickness > 0)) throw new Error('Панель: толщина должна быть положительной')
  const offset = o.offset ?? 0
  if (!Number.isFinite(offset)) throw new Error('Панель: зазор должен быть числом')
  const hLo = offset
  const hHi = offset + thickness
  const L = m.length

  // Радиусы граней: панель не должна заходить за ось.
  let rMin = Infinity
  let rMax = 0
  for (let i = 0; i < m.n; i++) {
    for (const h of [hLo, hHi]) {
      const r = m.r[i]! + h * m.mr[i]!
      rMin = Math.min(rMin, r)
      rMax = Math.max(rMax, r)
    }
  }
  if (!(rMin > 0)) throw new Error('Панель заходит за ось вращения')

  let bevel = o.bevel ?? Math.min(0.001, 0.3 * thickness)
  if (!(bevel >= 0)) throw new Error('Панель: скругление не может быть отрицательным')
  bevel = Math.min(bevel, 0.45 * thickness, 0.45 * L, 0.45 * span * rMin)
  if (bevel < 0.5 * tol) bevel = 0
  const k = bevel > 0 ? Math.max(1, arcSegments(bevel, Math.PI / 4, lod, 1)) : 0

  // Внутренние узлы по образующей: её вершины вне зон скругления; на изломе — два узла и разрыв.
  const sInterior: AxisNode[] = []
  for (let i = 1; i < m.n - 1; i++) {
    const s = m.s[i]!
    if (s <= bevel + 1e-9 || s >= L - bevel - 1e-9) continue
    if (m.hard[i]) {
      sInterior.push({ tan: 0, side: 0, value: s, nside: -1, breakAfter: true })
      sInterior.push({ tan: 0, side: 0, value: s, nside: 1, breakAfter: false })
    } else {
      sInterior.push({ tan: 0, side: 0, value: s, nside: 1, breakAfter: false })
    }
  }
  const nPhi = o.segments ?? Math.max(1, Math.ceil((circleSegments(rMax, lod) * span) / TAU))
  if (!Number.isInteger(nPhi) || nPhi < 1) throw new Error('Панель: число сегментов должно быть целым положительным')
  const phiInterior: AxisNode[] = []
  for (let j = 1; j < nPhi; j++) phiInterior.push({ tan: 0, side: 0, value: j / nPhi, nside: 1, breakAfter: false })

  // Оси в правой тройке: 0 — азимут (E), 1 — образующая (T), 2 — высота (N); E × T = N.
  const axes: AxisNode[][] = [bevelNodes(k, phiInterior), bevelNodes(k, sInterior), bevelNodes(k, [])]
  const lo = [phi0, 0, hLo]
  const hi = [phi1, L, hHi]

  const mp = newMeridianPoint()
  const d = [0, 0, 0]
  const side = [0, 0, 0]
  const vertex = (faceN: number, faceSign: number, a: number, na: AxisNode, b: number, nb: AxisNode): number => {
    d[faceN] = faceSign
    d[a] = na.tan
    d[b] = nb.tan
    const len = Math.hypot(d[0]!, d[1]!, d[2]!)
    d[0]! /= len
    d[1]! /= len
    d[2]! /= len
    side[faceN] = faceSign
    side[a] = na.side
    side[b] = nb.side
    const coord = (axis: number, node: AxisNode | null): number => {
      const sd = side[axis]!
      if (sd < 0) return lo[axis]! + bevel * (1 + d[axis]!)
      if (sd > 0) return hi[axis]! - bevel * (1 - d[axis]!)
      return node!.value
    }
    const nodeOf = (axis: number) => (axis === a ? na : axis === b ? nb : null)
    const s = coord(1, nodeOf(1))
    const h = coord(2, nodeOf(2))
    const sNode = nodeOf(1)
    meridianAt(m, s, sNode ? sNode.nside : 1, mp)
    const X = mp.x + h * mp.mx
    const R = mp.r + h * mp.mr
    let phi: number
    const sp = side[0]!
    if (sp < 0) phi = phi0 + (bevel * (1 + d[0]!)) / R
    else if (sp > 0) phi = phi1 - (bevel * (1 - d[0]!)) / R
    else phi = phi0 + bevel / R + nodeOf(0)!.value * (span - (2 * bevel) / R)
    const c = Math.cos(phi)
    const sn = Math.sin(phi)
    // Нормаль: d_φ·E + d_s·T + d_h·N; T = (n_r, −n_x) в плоскости меридиана.
    const tx = mp.nr
    const tr = -mp.nx
    const nx = d[1]! * tx + d[2]! * mp.nx
    const nr = d[1]! * tr + d[2]! * mp.nr
    const ny = nr * c - d[0]! * sn
    const nz = nr * sn + d[0]! * c
    const nlen = Math.hypot(nx, ny, nz)
    const ruv = o.uvRadius ?? R
    let u: number
    let v: number
    if (faceN === 2) {
      u = s
      v = phi * ruv
    } else if (faceN === 0) {
      u = s
      v = faceSign > 0 ? phi1 * ruv + (hHi - h) : phi0 * ruv - (hHi - h)
    } else {
      u = faceSign > 0 ? L + (hHi - h) : -(hHi - h)
      v = phi * ruv
    }
    return builder.vertex(X, R * c, R * sn, nx / nlen, ny / nlen, nz / nlen, u, v)
  }

  const faces = [
    { n: 0, a: 1, b: 2, sign: 1 },
    { n: 0, a: 2, b: 1, sign: -1 },
    { n: 1, a: 2, b: 0, sign: 1 },
    { n: 1, a: 0, b: 2, sign: -1 },
    { n: 2, a: 0, b: 1, sign: 1 },
    { n: 2, a: 1, b: 0, sign: -1 },
  ] as const

  // Разбить список узлов на участки по разрывам (изломам образующей).
  const runs = (nodes: AxisNode[]): AxisNode[][] => {
    const out: AxisNode[][] = []
    let cur: AxisNode[] = []
    for (const node of nodes) {
      cur.push(node)
      if (node.breakAfter) {
        out.push(cur)
        cur = []
      }
    }
    out.push(cur)
    return out
  }

  for (const face of faces) {
    const runsA = runs(axes[face.a]!)
    const runsB = runs(axes[face.b]!)
    for (const listB of runsB) {
      for (const listA of runsA) {
        const ma = listA.length
        const base = builder.vertexCount
        for (const nb of listB) for (const na of listA) vertex(face.n, face.sign, face.a, na, face.b, nb)
        for (let j = 0; j < listB.length - 1; j++) {
          for (let i = 0; i < ma - 1; i++) {
            const v00 = base + j * ma + i
            builder.quad(v00, v00 + 1, v00 + ma + 1, v00 + ma)
          }
        }
      }
    }
  }
}

// =============================================================================================
// Развёртка: плоский лист, согнутый по поверхности вращения.

/**
 * Поверхность для гнутого листа и согласованных с ним точек.
 *
 * Развёрнутые координаты (x, y), м: на цилиндре x — продольная координата станции, y — длина дуги
 * по окружности от азимута 0 (y = R·φ). Отображение изометрично: длины и углы листа сохраняются.
 * На конусе лист сворачивается по точной развёртке конуса (тоже изометрия), касаясь поверхности
 * в опорной точке origin; на произвольной образующей используется развёртка касательного конуса
 * в опорной точке (вдоль образующей длины точны, по окружности растяжение r(s)/r_кон(s)).
 * Продольная координата x всюду равна xStart + длина дуги образующей (xStart — x её первой точки,
 * для цилиндра 0): на конусе она совпадает с X станции только на опорной параллели.
 */
export interface UnrolledSurface {
  /** Радиус цилиндра, м. Задаётся либо радиус, либо образующая. */
  radius?: number
  /** Образующая поверхности (если не задан радиус). */
  generatrix?: Generatrix
  /**
   * Опорная точка развёртки (x, y), м: здесь лист касается поверхности без искажения. На цилиндре
   * ни на что не влияет. Для конуса и произвольной образующей обязательна в unrolledToWorld —
   * передайте объект, который вернул bentPlate.
   */
  origin?: readonly [number, number]
}

interface Development {
  m: Meridian
  ox: number
  oy: number
  s0: number
  r0: number
  phi0: number
  /** Кривизна развёртки опорной параллели: sin α / r0 (0 у цилиндра). */
  k: number
}

interface DevPoint {
  s: number
  phi: number
  /** Поворот плоских направлений листа относительно (образующая, окружность) в этой точке. */
  cos: number
  sin: number
}

function isCylinder(m: Meridian): boolean {
  for (let i = 0; i < m.n; i++) if (Math.abs(m.r[i]! - m.r[0]!) > 1e-12) return false
  return m.x[m.n - 1]! > m.x[0]!
}

function makeDevelopment(surface: number | UnrolledSurface, requireOrigin: boolean): Development {
  const sf: UnrolledSurface = typeof surface === 'number' ? { radius: surface } : surface
  const m = surfaceMeridian(sf.radius, sf.generatrix, FINE_TOLERANCE)
  const cylinder = sf.radius !== undefined || isCylinder(m)
  if (!sf.origin && requireOrigin && !cylinder) {
    throw new Error('Для конуса и произвольной образующей нужна опорная точка развёртки origin: передайте объект, который вернул bentPlate')
  }
  const ox = sf.origin ? sf.origin[0] : m.xStart
  const oy = sf.origin ? sf.origin[1] : 0
  if (!Number.isFinite(ox) || !Number.isFinite(oy)) throw new Error('Опорная точка развёртки должна быть конечной')
  const s0 = ox - m.xStart
  const mp = meridianAt(m, s0, 1, newMeridianPoint())
  const r0 = mp.r
  if (!(r0 > 1e-9)) throw new Error('Опорная точка развёртки лежит на оси вращения')
  // sin α — составляющая касательной по радиусу; T = (n_r, −n_x), значит sin α = −n_x.
  const sinA = cylinder ? 0 : -mp.nx
  return { m, ox, oy, s0, r0, phi0: oy / r0, k: Math.abs(sinA) < 1e-14 ? 0 : sinA / r0 }
}

/** Развёрнутые координаты → (длина дуги образующей, азимут) и поворот плоских направлений. */
function develop(dev: Development, x: number, y: number, out: DevPoint): DevPoint {
  const u = x - dev.ox
  const v = y - dev.oy
  const k = dev.k
  if (k === 0) {
    out.s = dev.s0 + u
    out.phi = dev.phi0 + v / dev.r0
    out.cos = 1
    out.sin = 0
    return out
  }
  const a = 1 + k * u
  const b = k * v
  if (a < 0.02) throw new Error('Лист заходит за вершину конуса развёртки — сдвиньте опорную точку origin или уменьшите лист')
  const rho = Math.hypot(a, b)
  out.s = dev.s0 + (2 * u + k * (u * u + v * v)) / (rho + 1)
  out.phi = dev.phi0 + Math.atan2(b, a) / (k * dev.r0)
  out.cos = a / rho
  out.sin = b / rho
  return out
}

/** Точка поверхности и её репер. Значения пишутся в frame: [p(3), n(3), xdir(3), ydir(3)]. */
function placeOnSurface(dev: Development, dp: DevPoint, h: number, mp: MeridianPoint, frame: Float64Array): void {
  meridianAt(dev.m, dp.s, 1, mp)
  const R = mp.r + h * mp.mr
  if (!(R > 0)) throw new Error('Лист заходит за ось вращения')
  const c = Math.cos(dp.phi)
  const s = Math.sin(dp.phi)
  frame[0] = mp.x + h * mp.mx
  frame[1] = R * c
  frame[2] = R * s
  frame[3] = mp.nx
  frame[4] = mp.nr * c
  frame[5] = mp.nr * s
  // T = (n_r, −n_x·cos φ, −n_x·sin φ), E = (0, −sin φ, cos φ); X листа = cos·T − sin·E, Y листа = sin·T + cos·E.
  const tx = mp.nr
  const ty = -mp.nx * c
  const tz = -mp.nx * s
  frame[6] = dp.cos * tx
  frame[7] = dp.cos * ty + dp.sin * s
  frame[8] = dp.cos * tz - dp.sin * c
  frame[9] = dp.sin * tx
  frame[10] = dp.sin * ty - dp.cos * s
  frame[11] = dp.sin * tz + dp.cos * c
}

const _frame = new Float64Array(12)
const _dp: DevPoint = { s: 0, phi: 0, cos: 1, sin: 0 }
const _mp = newMeridianPoint()

/**
 * Положение и репер точки развёртки на высоте `height` над поверхностью (по нормали): матрица,
 * у которой +Y — наружу по нормали, +X — направление оси x листа (на цилиндре — вдоль оси станции),
 * +Z — направление оси y листа (на цилиндре — в сторону роста азимута), начало — в самой точке.
 * Тем же отображением пользуется bentPlate, поэтому болт, поставленный этой матрицей в центр
 * отверстия, попадает в отверстие.
 */
export function unrolledToWorld(x: number, y: number, surface: number | UnrolledSurface, height = 0, out = new Matrix4()): Matrix4 {
  const dev = makeDevelopment(surface, true)
  develop(dev, x, y, _dp)
  placeOnSurface(dev, _dp, height, _mp, _frame)
  const f = _frame
  // Z = X × Y.
  const zx = f[7]! * f[5]! - f[8]! * f[4]!
  const zy = f[8]! * f[3]! - f[6]! * f[5]!
  const zz = f[6]! * f[4]! - f[7]! * f[3]!
  return out.set(f[6]!, f[3]!, zx, f[0]!, f[7]!, f[4]!, zy, f[1]!, f[8]!, f[5]!, zz, f[2]!, 0, 0, 0, 1)
}

/** Только положение точки развёртки на высоте `height` над поверхностью. */
export function unrolledPoint(x: number, y: number, surface: number | UnrolledSurface, height = 0, out = new Vector3()): Vector3 {
  const dev = makeDevelopment(surface, true)
  develop(dev, x, y, _dp)
  placeOnSurface(dev, _dp, height, _mp, _frame)
  return out.set(_frame[0]!, _frame[1]!, _frame[2]!)
}

/**
 * Обратное отображение: точка поверхности (продольная координата станции x, азимут, рад) →
 * развёрнутые координаты [x, y]. На цилиндре [x, R·азимут]. Азимут приводится к ближайшему
 * обороту относительно опорной точки.
 */
export function surfaceToUnrolled(x: number, azimuth: number, surface: number | UnrolledSurface): [number, number] {
  const dev = makeDevelopment(surface, true)
  const s = arcLengthAtX(dev.m, x)
  const ds = s - dev.s0
  let dphi = azimuth - dev.phi0
  dphi -= TAU * Math.round(dphi / TAU)
  const k = dev.k
  if (k === 0) return [dev.ox + ds, dev.oy + dev.r0 * dphi]
  const theta = k * dev.r0 * dphi
  const half = Math.sin(theta / 2)
  const u = ds * Math.cos(theta) - (2 * half * half) / k
  const v = ((1 + k * ds) * Math.sin(theta)) / k
  return [dev.ox + u, dev.oy + v]
}

/** Окружность как контур отверстия или выреза (против часовой стрелки), число точек — по допуску. */
export function circleContour(cx: number, cy: number, radius: number, lod: Lod = 0, segments?: number): [number, number][] {
  if (!(radius > 0)) throw new Error('Окружность: радиус должен быть положительным')
  const n = segments ?? circleSegments(radius, lod)
  if (!Number.isInteger(n) || n < 3) throw new Error('Окружность: нужно не меньше трёх точек')
  const out: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU
    out.push([cx + radius * Math.cos(a), cy + radius * Math.sin(a)])
  }
  return out
}

/** Прямоугольник [x0, x1] × [y0, y1] со скруглёнными углами радиуса cornerRadius (против часовой стрелки). */
export function roundedRectContour(x0: number, y0: number, x1: number, y1: number, cornerRadius = 0, lod: Lod = 0): [number, number][] {
  const w = x1 - x0
  const h = y1 - y0
  if (!(w > 0) || !(h > 0)) throw new Error('Прямоугольник: нужны x1 > x0 и y1 > y0')
  const r = Math.min(Math.max(0, cornerRadius), w / 2 - 1e-9, h / 2 - 1e-9)
  if (r <= 1e-9) {
    return [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ]
  }
  const n = Math.max(1, arcSegments(r, Math.PI / 2, lod, 1))
  const out: [number, number][] = []
  const corners = [
    [x1 - r, y0 + r, -Math.PI / 2],
    [x1 - r, y1 - r, 0],
    [x0 + r, y1 - r, Math.PI / 2],
    [x0 + r, y0 + r, Math.PI],
  ] as const
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((Math.PI / 2) * i) / n
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
    }
  }
  return out
}

/** Центры отверстий, равномерно расставленных по окружности (кольцо болтов). */
export function boltCircle(cx: number, cy: number, radius: number, count: number, startAngle = 0): [number, number][] {
  if (!Number.isInteger(count) || count < 1) throw new Error('Кольцо отверстий: число должно быть целым положительным')
  const out: [number, number][] = []
  for (let i = 0; i < count; i++) {
    const a = startAngle + (i / count) * TAU
    out.push([cx + radius * Math.cos(a), cy + radius * Math.sin(a)])
  }
  return out
}

export interface BentPlateOptions extends UnrolledSurface {
  /** Наружный контур листа в развёрнутых координатах (x, y), м; любой обход, без самопересечений. */
  contour: readonly (readonly [number, number])[]
  /** Отверстия и вырезы (любой обход); должны лежать внутри контура и не касаться друг друга. */
  holes?: readonly (readonly (readonly [number, number])[])[]
  /** Толщина листа по нормали, м. */
  thickness: number
  /** Зазор между поверхностью и нижней гранью листа, м (по умолчанию 0). */
  offset?: number
  /**
   * Радиус скругления кромок (по контуру и отверстиям, сверху и снизу), м; по умолчанию
   * min(1 мм, 0,3 толщины). Уменьшается, если не помещается в острый угол или между отверстиями.
   */
  bevel?: number
  lod?: Lod
  /** Угол поворота контура в вершине, с которого она считается острым углом (по умолчанию 40°), рад. */
  creaseAngle?: number
  /** Наибольшая длина ребра в развёртке, м (по умолчанию не ограничена — только допуск стрелки). */
  maxEdge?: number
}

interface Loop {
  x: number[]
  y: number[]
}

function loopArea(l: Loop): number {
  let a = 0
  const n = l.x.length
  for (let i = 0, j = n - 1; i < n; j = i++) a += l.x[j]! * l.y[i]! - l.x[i]! * l.y[j]!
  return a / 2
}

/** Убрать повторы и точки на прямой (их всё равно выбросила бы триангуляция). */
function cleanLoop(points: readonly (readonly [number, number])[], what: string): Loop {
  let xs: number[] = []
  let ys: number[] = []
  for (const p of points) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error(`${what}: точка не число`)
    const n = xs.length
    if (n > 0 && Math.hypot(p[0] - xs[n - 1]!, p[1] - ys[n - 1]!) < 1e-9) continue
    xs.push(p[0])
    ys.push(p[1])
  }
  while (xs.length > 1 && Math.hypot(xs[0]! - xs[xs.length - 1]!, ys[0]! - ys[ys.length - 1]!) < 1e-9) {
    xs.pop()
    ys.pop()
  }
  let changed = true
  while (changed && xs.length >= 3) {
    changed = false
    const n = xs.length
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n
      const b = (i + 1) % n
      const ax = xs[i]! - xs[a]!
      const ay = ys[i]! - ys[a]!
      const bx = xs[b]! - xs[i]!
      const by = ys[b]! - ys[i]!
      const cross = ax * by - ay * bx
      if (Math.abs(cross) <= 1e-12 * Math.hypot(ax, ay) * Math.hypot(bx, by) && ax * bx + ay * by > 0) {
        xs = xs.filter((_, j) => j !== i)
        ys = ys.filter((_, j) => j !== i)
        changed = true
        break
      }
    }
  }
  if (xs.length < 3) throw new Error(`${what}: нужно не меньше трёх точек`)
  const loop = { x: xs, y: ys }
  if (Math.abs(loopArea(loop)) < 1e-12) throw new Error(`${what}: нулевая площадь`)
  return loop
}

function reverseLoop(l: Loop): Loop {
  return { x: [...l.x].reverse(), y: [...l.y].reverse() }
}

function pointInLoop(px: number, py: number, l: Loop): boolean {
  let inside = false
  const n = l.x.length
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = l.x[i]!
    const yi = l.y[i]!
    const xj = l.x[j]!
    const yj = l.y[j]!
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Расстояние между отрезками (0 — пересекаются). */
function segmentDistance(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx)
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx)
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0
  return Math.min(
    pointSegmentDistance(ax, ay, cx, cy, dx, dy),
    pointSegmentDistance(bx, by, cx, cy, dx, dy),
    pointSegmentDistance(cx, cy, ax, ay, bx, by),
    pointSegmentDistance(dx, dy, ax, ay, bx, by),
  )
}

/**
 * Перекладка рёбер (алгоритм Лоусона) до ограниченной триангуляции Делоне: ребро, общее для двух
 * треугольников, заменяется второй диагональю, если сумма противолежащих ему углов больше π, а
 * четырёхугольник выпуклый. Граничные рёбра (с одним треугольником) не трогаются. Треугольники —
 * тройки номеров вершин против часовой стрелки; массив меняется на месте.
 */
function delaunayFlips(tris: number[], vx: readonly number[], vy: readonly number[]): void {
  const n = vx.length
  // Направленное ребро a→b → позиция его начала в tris (3t + k).
  const edges = new Map<number, number>()
  const next = (s: number): number => (s % 3 === 2 ? s - 2 : s + 1)
  for (let s = 0; s < tris.length; s++) edges.set(tris[s]! * n + tris[next(s)]!, s)
  const angle = (o: number, a: number, b: number): number => {
    const ax = vx[a]! - vx[o]!
    const ay = vy[a]! - vy[o]!
    const bx = vx[b]! - vx[o]!
    const by = vy[b]! - vy[o]!
    return Math.atan2(Math.abs(ax * by - ay * bx), ax * bx + ay * by)
  }
  const orient = (a: number, b: number, c: number): number =>
    (vx[b]! - vx[a]!) * (vy[c]! - vy[a]!) - (vy[b]! - vy[a]!) * (vx[c]! - vx[a]!)
  const stack: number[] = []
  for (let s = tris.length - 1; s >= 0; s--) stack.push(s)
  let budget = 64 * tris.length + 1000
  while (stack.length > 0 && budget-- > 0) {
    const s1 = stack.pop()!
    const p = tris[s1]!
    const q = tris[next(s1)]!
    const r = tris[next(next(s1))]!
    const s2 = edges.get(q * n + p)
    if (s2 === undefined) continue
    const w = tris[next(next(s2))]!
    if (angle(r, p, q) + angle(w, q, p) <= Math.PI + 1e-9) continue
    const d2 = Math.max((vx[q]! - vx[p]!) ** 2 + (vy[q]! - vy[p]!) ** 2, (vx[w]! - vx[r]!) ** 2 + (vy[w]! - vy[r]!) ** 2)
    if (!(orient(p, w, r) > 1e-12 * d2 && orient(w, q, r) > 1e-12 * d2)) continue
    const t1 = s1 - (s1 % 3)
    const t2 = s2 - (s2 % 3)
    for (let k = 0; k < 3; k++) {
      edges.delete(tris[t1 + k]! * n + tris[next(t1 + k)]!)
      edges.delete(tris[t2 + k]! * n + tris[next(t2 + k)]!)
    }
    tris[t1] = p
    tris[t1 + 1] = w
    tris[t1 + 2] = r
    tris[t2] = w
    tris[t2 + 1] = q
    tris[t2 + 2] = r
    for (let k = 0; k < 3; k++) {
      edges.set(tris[t1 + k]! * n + tris[next(t1 + k)]!, t1 + k)
      edges.set(tris[t2 + k]! * n + tris[next(t2 + k)]!, t2 + k)
    }
    // Внешние рёбра четырёхугольника: p→w, r→p (в t1), w→q, q→r (в t2).
    stack.push(t1, t1 + 2, t2, t2 + 1)
  }
}

/**
 * Гнутый лист: плоская плита произвольного контура с отверстиями, заданная в развёрнутых координатах
 * (см. UnrolledSurface) и согнутая по цилиндру, конусу или поверхности вращения, с толщиной и
 * замкнутыми боковыми стенками по контуру и по отверстиям. Главный инструмент для обшивки:
 * панель с проёмом иллюминатора и кольцом отверстий под болты, панель обтекателя с вырезом.
 *
 * Построение: контур триангулируется в плоскости (ShapeUtils.triangulateShape) и перекладкой рёбер
 * приводится к ограниченной триангуляции Делоне (без игл и треугольников нулевой площади, которые
 * earcut даёт на точках разных петель, лежащих на одной прямой); затем рёбра делятся пополам
 * (splitTriangle из deform.ts, общий кэш середин — без Т-образных стыков), пока середина ребра после
 * изгиба отходит от хорды больше допуска стрелки; затем точки переносятся на поверхность.
 * Верхняя грань — на высоте offset + thickness, нижняя — offset. Кромки скруглены радиусом bevel.
 * Нормали граней — гладкие нормали поверхности; в острых углах контура нормали стенок разделены.
 *
 * Деление пополам почти изотропно: длинная узкая полоса вокруг малого радиуса получает лишние
 * треугольники (лента 1,18 × 0,03 м на радиусе 0,2 м — около 11 тыс. на уровне 0, на радиусе
 * 1,45 м лента 1,2 м — около 2 тыс.). Хомуты и ленты без отверстий дешевле строить bendMesh или
 * revolvedPanel.
 *
 * Развёртка граней: (u, v) = развёрнутые координаты (x, y); стенок — длина по контуру и по сечению кромки.
 * Возвращает поверхность с заполненной опорной точкой — её нужно передавать в unrolledToWorld.
 */
export function bentPlate(builder: MeshBuilder, o: BentPlateOptions): UnrolledSurface {
  const lod = o.lod ?? 0
  const tol = chordTolerance(lod)
  const thickness = o.thickness
  if (!(thickness > 0)) throw new Error('Гнутый лист: толщина должна быть положительной')
  const offset = o.offset ?? 0
  if (!Number.isFinite(offset)) throw new Error('Гнутый лист: зазор должен быть числом')
  const crease = o.creaseAngle ?? (40 * Math.PI) / 180
  const h0 = offset
  const h1 = offset + thickness

  let outer = cleanLoop(o.contour, 'Контур листа')
  if (loopArea(outer) < 0) outer = reverseLoop(outer)
  const holes = (o.holes ?? []).map((h, i) => {
    const l = cleanLoop(h, `Отверстие ${i}`)
    return loopArea(l) > 0 ? reverseLoop(l) : l
  })
  const loops = [outer, ...holes]
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i]!
    if (!pointInLoop(h.x[0]!, h.y[0]!, outer)) throw new Error(`Отверстие ${i} лежит вне контура листа`)
    for (let j = 0; j < holes.length; j++) {
      if (j !== i && pointInLoop(h.x[0]!, h.y[0]!, holes[j]!)) throw new Error(`Отверстие ${i} лежит внутри отверстия ${j}`)
    }
  }

  // Наименьшее расстояние между разными петлями (0 — пересечение) — для проверки и предела скругления.
  let minGap = Infinity
  for (let p = 0; p < loops.length; p++) {
    for (let q = p + 1; q < loops.length; q++) {
      const A = loops[p]!
      const B = loops[q]!
      for (let i = 0; i < A.x.length; i++) {
        const i2 = (i + 1) % A.x.length
        for (let j = 0; j < B.x.length; j++) {
          const j2 = (j + 1) % B.x.length
          const dist = segmentDistance(A.x[i]!, A.y[i]!, A.x[i2]!, A.y[i2]!, B.x[j]!, B.y[j]!, B.x[j2]!, B.y[j2]!)
          if (dist === 0) throw new Error(q === 0 || p === 0 ? `Отверстие ${q - 1} пересекает контур листа` : `Отверстия ${p - 1} и ${q - 1} пересекаются`)
          minGap = Math.min(minGap, dist)
        }
      }
    }
  }
  // Самопересечения петель.
  for (let p = 0; p < loops.length; p++) {
    const A = loops[p]!
    const n = A.x.length
    for (let i = 0; i < n; i++) {
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue
        const dist = segmentDistance(A.x[i]!, A.y[i]!, A.x[(i + 1) % n]!, A.y[(i + 1) % n]!, A.x[j]!, A.y[j]!, A.x[(j + 1) % n]!, A.y[(j + 1) % n]!)
        if (dist === 0) throw new Error(p === 0 ? 'Контур листа самопересекается' : `Отверстие ${p - 1} самопересекается`)
      }
    }
  }

  // Нормали рёбер наружу от материала (вправо по ходу: контур против, отверстия по часовой стрелке),
  // векторы биссектрис в вершинах и признаки острых углов.
  interface LoopInfo {
    enx: number[]
    eny: number[]
    ox: number[]
    oy: number[]
    hard: boolean[]
  }
  const infos: LoopInfo[] = loops.map((l) => {
    const n = l.x.length
    const enx: number[] = []
    const eny: number[] = []
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const dx = l.x[j]! - l.x[i]!
      const dy = l.y[j]! - l.y[i]!
      const len = Math.hypot(dx, dy)
      enx.push(dy / len)
      eny.push(-dx / len)
    }
    const ox: number[] = []
    const oy: number[] = []
    const hard: boolean[] = []
    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n
      const ax = enx[p]!
      const ay = eny[p]!
      const bx = enx[i]!
      const by = eny[i]!
      const dot = ax * bx + ay * by
      if (1 + dot < 0.02) throw new Error('Гнутый лист: слишком острый угол контура (почти разворот)')
      ox.push((ax + bx) / (1 + dot))
      oy.push((ay + by) / (1 + dot))
      hard.push(Math.acos(Math.max(-1, Math.min(1, dot))) > crease)
    }
    return { enx, eny, ox, oy, hard }
  })

  // Скругление: не толще 0,45 толщины, помещается между петлями и не выворачивает рёбра при отступе.
  let bevel = o.bevel ?? Math.min(0.001, 0.3 * thickness)
  if (!(bevel >= 0)) throw new Error('Гнутый лист: скругление не может быть отрицательным')
  bevel = Math.min(bevel, 0.45 * thickness, 0.45 * minGap)
  for (let p = 0; p < loops.length; p++) {
    const l = loops[p]!
    const info = infos[p]!
    const n = l.x.length
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const ex = l.x[j]! - l.x[i]!
      const ey = l.y[j]! - l.y[i]!
      const shrink = (info.ox[j]! - info.ox[i]!) * ex + (info.oy[j]! - info.oy[i]!) * ey
      if (shrink < 0) {
        // Отступ на b укорачивает ребро на b·(−shrink)/|e|; оставляем не меньше четверти ребра.
        bevel = Math.min(bevel, (0.75 * (ex * ex + ey * ey)) / -shrink)
      }
    }
  }
  if (bevel < 0.5 * tol) bevel = 0

  // Плоская сетка граней: отступленные на bevel петли.
  const vx: number[] = []
  const vy: number[] = []
  const loopStart: number[] = []
  for (let p = 0; p < loops.length; p++) {
    const l = loops[p]!
    const info = infos[p]!
    loopStart.push(vx.length)
    for (let i = 0; i < l.x.length; i++) {
      vx.push(l.x[i]! - bevel * info.ox[i]!)
      vy.push(l.y[i]! - bevel * info.oy[i]!)
    }
  }
  const shapeOuter = outer.x.map((_, i) => new Vector2(vx[i]!, vy[i]!))
  const shapeHoles = holes.map((h, p) => h.x.map((_, i) => new Vector2(vx[loopStart[p + 1]! + i]!, vy[loopStart[p + 1]! + i]!)))
  const triangles = ShapeUtils.triangulateShape(shapeOuter, shapeHoles)
  // Earcut выдаёт все треугольники в одном обходе; приводим к обходу против часовой стрелки целиком
  // (у вырожденных треугольников знак площади ничего не значит).
  let tris: number[] = []
  let signed = 0
  for (const t of triangles) {
    const a = t[0]!
    const b = t[1]!
    const c = t[2]!
    signed += (vx[b]! - vx[a]!) * (vy[c]! - vy[a]!) - (vy[b]! - vy[a]!) * (vx[c]! - vx[a]!)
    tris.push(a, b, c)
  }
  if (signed < 0) {
    for (let t = 0; t < tris.length; t += 3) {
      const b = tris[t + 1]!
      tris[t + 1] = tris[t + 2]!
      tris[t + 2] = b
    }
  }
  // Точки разных петель на одной прямой дают у earcut треугольники нулевой площади и иглы:
  // перекладываем рёбра до ограниченной триангуляции Делоне.
  delaunayFlips(tris, vx, vy)
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t]!
    const b = tris[t + 1]!
    const c = tris[t + 2]!
    const area = (vx[b]! - vx[a]!) * (vy[c]! - vy[a]!) - (vy[b]! - vy[a]!) * (vx[c]! - vx[a]!)
    const scale = Math.max(Math.hypot(vx[b]! - vx[a]!, vy[b]! - vy[a]!), Math.hypot(vx[c]! - vx[a]!, vy[c]! - vy[a]!)) ** 2
    if (!(area > 1e-12 * scale)) throw new Error('Гнутый лист: вырожденная триангуляция — проверьте контур и отверстия')
  }

  // Отображение и проверка стрелки на верхней грани.
  const surface: UnrolledSurface =
    o.radius !== undefined ? { radius: o.radius, origin: o.origin ?? bboxCenter(outer) } : { generatrix: o.generatrix, origin: o.origin ?? bboxCenter(outer) }
  if ((o.radius === undefined) === (o.generatrix === undefined)) throw new Error('Гнутый лист: задайте либо радиус цилиндра, либо образующую')
  const dev = makeDevelopment(surface, false)
  const dp: DevPoint = { s: 0, phi: 0, cos: 1, sin: 0 }
  const mp = newMeridianPoint()
  const frame = new Float64Array(12)
  // Положения вершин на верхней грани — для проверки стрелки и выбора диагонали при делении.
  const top: number[] = []
  for (let i = 0; i < vx.length; i++) {
    develop(dev, vx[i]!, vy[i]!, dp)
    placeOnSurface(dev, dp, h1, mp, frame)
    top.push(frame[0]!, frame[1]!, frame[2]!)
  }
  const STRIDE = 67108864
  const mid = new Map<number, number>()
  const maxEdge = o.maxEdge
  if (maxEdge !== undefined && !(maxEdge > 0)) throw new Error('Гнутый лист: наибольшая длина ребра должна быть положительной')
  // Середина ребра (−1 — ребро не делится): делится, если середина после изгиба отходит от хорды
  // верхней грани больше допуска или ребро длиннее maxEdge. Решение зависит только от концов ребра,
  // поэтому оба соседних треугольника делят его одинаково.
  const midpoint = (a: number, b: number): number => {
    const lo = a < b ? a : b
    const hi = a < b ? b : a
    const key = lo * STRIDE + hi
    const cached = mid.get(key)
    if (cached !== undefined) return cached
    const mx = (vx[a]! + vx[b]!) / 2
    const my = (vy[a]! + vy[b]!) / 2
    develop(dev, mx, my, dp)
    placeOnSurface(dev, dp, h1, mp, frame)
    const ex = frame[0]! - (top[a * 3]! + top[b * 3]!) / 2
    const ey = frame[1]! - (top[a * 3 + 1]! + top[b * 3 + 1]!) / 2
    const ez = frame[2]! - (top[a * 3 + 2]! + top[b * 3 + 2]!) / 2
    const tooLong = maxEdge !== undefined && Math.hypot(vx[a]! - vx[b]!, vy[a]! - vy[b]!) > maxEdge
    if (!tooLong && Math.sqrt(ex * ex + ey * ey + ez * ez) <= tol) {
      mid.set(key, -1)
      return -1
    }
    const m = vx.length
    if (m >= STRIDE) throw new Error('Гнутый лист: слишком много вершин')
    vx.push(mx)
    vy.push(my)
    top.push(frame[0]!, frame[1]!, frame[2]!)
    mid.set(key, m)
    return m
  }
  for (let pass = 0; pass < 24; pass++) {
    const next: number[] = []
    let changed = false
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t]!
      const b = tris[t + 1]!
      const c = tris[t + 2]!
      const ab = midpoint(a, b)
      const bc = midpoint(b, c)
      const ca = midpoint(c, a)
      if (ab < 0 && bc < 0 && ca < 0) {
        next.push(a, b, c)
        continue
      }
      changed = true
      splitTriangle(next, a, b, c, ab, bc, ca, top)
    }
    tris = next
    if (!changed) break
  }

  // Грани: верхняя (по часовой стрелке в развёртке — нормаль наружу) и нижняя.
  const vertexAt = (x: number, y: number, h: number, sign: number): number => {
    develop(dev, x, y, dp)
    placeOnSurface(dev, dp, h, mp, frame)
    return builder.vertex(frame[0]!, frame[1]!, frame[2]!, frame[3]! * sign, frame[4]! * sign, frame[5]! * sign, x, y)
  }
  const count = vx.length
  const topBase = builder.vertexCount
  for (let i = 0; i < count; i++) vertexAt(vx[i]!, vy[i]!, h1, 1)
  const bottomBase = builder.vertexCount
  for (let i = 0; i < count; i++) vertexAt(vx[i]!, vy[i]!, h0, -1)
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t]!
    const b = tris[t + 1]!
    const c = tris[t + 2]!
    builder.tri(topBase + a, topBase + c, topBase + b)
    builder.tri(bottomBase + a, bottomBase + b, bottomBase + c)
  }

  // Стенки: по каждой петле — цепочка вершин граничных рёбер с учётом делений.
  const chain = (a: number, b: number, out: number[]): void => {
    const lo = a < b ? a : b
    const hi = a < b ? b : a
    const m = mid.get(lo * STRIDE + hi)
    if (m !== undefined && m >= 0) {
      chain(a, m, out)
      chain(m, b, out)
    } else out.push(a)
  }
  // Сечение кромки: углы α от верхней грани (0) через вертикаль (π/2) к нижней (π).
  interface Row {
    alpha: number
    h: number
    exact: boolean
    v: number
  }
  const rows: Row[] = []
  if (bevel > 0) {
    const kb = Math.max(1, arcSegments(bevel, Math.PI / 2, lod, 1))
    for (let j = 0; j <= kb; j++) {
      const a = ((Math.PI / 2) * j) / kb
      rows.push({ alpha: a, h: j === 0 ? h1 : h1 - bevel + bevel * Math.cos(a), exact: j === 0, v: bevel * a })
    }
    const vMid = (bevel * Math.PI) / 2 + (thickness - 2 * bevel)
    for (let j = 0; j <= kb; j++) {
      const a = Math.PI / 2 + ((Math.PI / 2) * j) / kb
      rows.push({ alpha: a, h: j === kb ? h0 : h0 + bevel + bevel * Math.cos(a), exact: j === kb, v: vMid + bevel * (a - Math.PI / 2) })
    }
  } else {
    rows.push({ alpha: Math.PI / 2, h: h1, exact: true, v: 0 })
    rows.push({ alpha: Math.PI / 2, h: h0, exact: true, v: thickness })
  }
  const nRows = rows.length
  for (let p = 0; p < loops.length; p++) {
    const l = loops[p]!
    const info = infos[p]!
    const n = l.x.length
    const start = loopStart[p]!
    // Колонны: точка грани, вектор отступа к контуру, нормаль стенки в плоскости.
    interface Column {
      v: number
      offX: number
      offY: number
      nx: number
      ny: number
      joinPrev: boolean
    }
    const cols: Column[] = []
    for (let i = 0; i < n; i++) {
      const a = start + i
      const b = start + ((i + 1) % n)
      const ids: number[] = []
      chain(a, b, ids)
      for (let q = 0; q < ids.length; q++) {
        const id = ids[q]!
        if (q === 0) {
          const pPrev = (i - 1 + n) % n
          if (info.hard[i]) {
            cols.push({ v: id, offX: info.ox[i]!, offY: info.oy[i]!, nx: info.enx[pPrev]!, ny: info.eny[pPrev]!, joinPrev: true })
            cols.push({ v: id, offX: info.ox[i]!, offY: info.oy[i]!, nx: info.enx[i]!, ny: info.eny[i]!, joinPrev: false })
          } else {
            const len = Math.hypot(info.ox[i]!, info.oy[i]!)
            cols.push({ v: id, offX: info.ox[i]!, offY: info.oy[i]!, nx: info.ox[i]! / len, ny: info.oy[i]! / len, joinPrev: true })
          }
        } else {
          cols.push({ v: id, offX: info.enx[i]!, offY: info.eny[i]!, nx: info.enx[i]!, ny: info.eny[i]!, joinPrev: true })
        }
      }
    }
    const nc = cols.length
    const base = builder.vertexCount
    let along = 0
    for (let c = 0; c < nc; c++) {
      const col = cols[c]!
      if (c > 0) along += Math.hypot(vx[col.v]! - vx[cols[c - 1]!.v]!, vy[col.v]! - vy[cols[c - 1]!.v]!)
      for (const row of rows) {
        const sa = Math.sin(row.alpha)
        const ca = Math.cos(row.alpha)
        const px = row.exact ? vx[col.v]! : vx[col.v]! + bevel * sa * col.offX
        const py = row.exact ? vy[col.v]! : vy[col.v]! + bevel * sa * col.offY
        develop(dev, px, py, dp)
        placeOnSurface(dev, dp, row.h, mp, frame)
        // Нормаль: cos α·N + sin α·W, W — плоская нормаль стенки, перенесённая на поверхность.
        const wx = col.nx * frame[6]! + col.ny * frame[9]!
        const wy = col.nx * frame[7]! + col.ny * frame[10]!
        const wz = col.nx * frame[8]! + col.ny * frame[11]!
        let nx = ca * frame[3]! + sa * wx
        let ny = ca * frame[4]! + sa * wy
        let nz = ca * frame[5]! + sa * wz
        const len = Math.hypot(nx, ny, nz)
        nx /= len
        ny /= len
        nz /= len
        builder.vertex(frame[0]!, frame[1]!, frame[2]!, nx, ny, nz, along, row.v)
      }
    }
    for (let c = 0; c < nc; c++) {
      const c2 = (c + 1) % nc
      if (!cols[c2]!.joinPrev) continue
      for (let r = 0; r < nRows - 1; r++) {
        const a = base + c * nRows + r
        const b = base + c2 * nRows + r
        builder.quad(a, b, b + 1, a + 1)
      }
    }
  }
  return surface
}

function bboxCenter(l: Loop): [number, number] {
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (let i = 0; i < l.x.length; i++) {
    x0 = Math.min(x0, l.x[i]!)
    x1 = Math.max(x1, l.x[i]!)
    y0 = Math.min(y0, l.y[i]!)
    y1 = Math.max(y1, l.y[i]!)
  }
  return [(x0 + x1) / 2, (y0 + y1) / 2]
}

// =============================================================================================
// Мат экранно-вакуумной теплоизоляции.

export interface BlanketOptions {
  /** Радиус цилиндра, м. Задаётся либо радиус, либо образующая. */
  radius?: number
  /** Образующая поверхности, на которой лежит мат. */
  generatrix?: Generatrix
  /**
   * Начало и конец мата по оси X станции, м. С радиусом обязательны; с образующей необязательны
   * (по умолчанию — вся образующая; на участке мата она должна быть монотонна по x).
   */
  xStart?: number
  xEnd?: number
  /** Начальный азимут, рад (от +Y к +Z). */
  azimuthStart: number
  /** Конечный азимут, рад; больше начального менее чем на 2π. */
  azimuthEnd: number
  /** Толщина пакета: высота ткани над поверхностью в швах, м (по умолчанию 12 мм). */
  offset?: number
  /** Шаг стёжки — расстояние между швами, м (по умолчанию 0,25). */
  quiltPitch?: number
  /** Высота «подушек» между швами, м (по умолчанию 6 мм). */
  puff?: number
  /** Ширина стяжки шва, м (по умолчанию 12 мм). */
  seamWidth?: number
  /**
   * Высота складок ткани, м (по умолчанию 2 мм). Складки строятся геометрией только на уровнях 0–1
   * (на уровне 1 — только широкие), сборка ткани вдоль швов — только на уровне 0.
   */
  wrinkle?: number
  /** Размах крупного провисания, м (по умолчанию половина puff). */
  sag?: number
  /** Ширина подвёрнутой к поверхности кромки, м (по умолчанию max(12 мм, 1,2·(offset + puff))). */
  edgeWidth?: number
  /** Генератор случайных чисел (берётся одно число на ответвление: мат не зависит от уровня детализации). */
  rng: Rng
  lod?: Lod
  /** Радиус окружной координаты развёртки; по умолчанию местный. */
  uvRadius?: number
  /** Высота того, что лежит под матом (баллоны, трубы), над поверхностью, м, как функция (x, азимут); мат её огибает. */
  underlay?: (x: number, azimuth: number) => number
}

interface Fold {
  s0: number
  a0: number
  dx: number
  dy: number
  len2: number
  len: number
  halfWidth: number
  amp: number
  bend: number
}

/** Узлы сетки по одной оси: значения и номер клетки стёжки. */
function gridLines(
  a: number,
  b: number,
  seams: readonly number[],
  seamOffsets: readonly number[],
  edgeOffsets: readonly number[],
  extra: readonly number[],
  spacing: number,
): { lines: Float64Array; cell: Int32Array } {
  const pts: number[] = [a, b]
  for (let k = 1; k < seams.length - 1; k++) {
    for (const off of seamOffsets) {
      const p = seams[k]! + off
      if (p > a && p < b) pts.push(p)
    }
  }
  for (const e of edgeOffsets) {
    if (a + e < b) pts.push(a + e)
    if (b - e > a) pts.push(b - e)
  }
  for (const p of extra) if (p > a && p < b) pts.push(p)
  pts.sort((p, q) => p - q)
  const merged: number[] = []
  const minGap = Math.min(spacing * 0.05, 1e-4 * (b - a)) || 1e-9
  for (const p of pts) {
    const last = merged[merged.length - 1]
    if (last === undefined || p - last > minGap) merged.push(p)
    else if (p === b) merged[merged.length - 1] = b
  }
  const lines: number[] = []
  for (let i = 0; i < merged.length; i++) {
    const p = merged[i]!
    if (i > 0) {
      const q = merged[i - 1]!
      const n = Math.ceil((p - q) / spacing - 1e-9)
      for (let j = 1; j < n; j++) lines.push(q + ((p - q) * j) / n)
    }
    lines.push(p)
  }
  const cell = new Int32Array(lines.length)
  let c = 0
  for (let i = 0; i < lines.length; i++) {
    const p = lines[i]!
    while (c < seams.length - 2 && p > seams[c + 1]! - 1e-12) c++
    cell[i] = c
  }
  return { lines: Float64Array.from(lines), cell }
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0)
  return t * t * (3 - 2 * t)
}

/**
 * Мат экранно-вакуумной теплоизоляции (ЭВТИ) на участке поверхности вращения — самая частая
 * поверхность снаружи станции. ОТКРЫТЫЙ ЛИСТ (односторонняя поверхность, нормали наружу):
 * края подвёрнуты к поверхности и уходят под неё на 0,5 мм, поэтому щели под матом не видно.
 *
 * Что моделируется геометрией:
 *   - стёжка: швы сеткой с шагом quiltPitch (с разбросом положения), ткань между швами вспучена
 *     «подушками» высотой puff (у каждой клетки своя высота и смещённая макушка), в шве — стяжка;
 *   - крупное провисание (шум с длиной волны около 0,5 м) и лёгкая неровность линий швов и кромок;
 *   - складки ткани (уровни 0–1): вытянутые гребни с неглубокими ложбинками по бокам (и реже —
 *     ложбины), расходящиеся от углов клеток и от швов, у каждой клетки свои; складки уже 3,5 шага
 *     сетки расплываются до этой ширины с уменьшением высоты, поэтому на уровне 1 видны только
 *     крупные, на 2–3 складок нет;
 *   - сборка ткани вдоль швов (уровень 0): глубина стяжки волнообразно меняется вдоль шва;
 *   - подвёрнутая кромка шириной edgeWidth (сечение — четверть окружности), углы мата скруглены.
 * Мелкую фактуру ткани добавит материал (карты нормалей).
 *
 * Сетка неравномерная: узлы сгущаются у швов и кромок; шаг на гладких местах выводится из допуска
 * стрелки уровня детализации для радиуса кривизны ткани 2,5 см (около 6 мм на уровне 0, 14 мм на
 * уровне 1). Развёртка: u — длина дуги образующей, v — окружная длина дуги (по местному радиусу или
 * uvRadius); она «приклеена» к ткани. Все случайности берутся из ответвления rng.fork('blanket'),
 * поэтому мат одинаков на всех уровнях детализации, а генератор вызывающего продвигается ровно на одно число.
 */
export function blanketPanel(builder: MeshBuilder, o: BlanketOptions): void {
  const lod = o.lod ?? 0
  const tol = chordTolerance(lod)
  const m = surfaceMeridian(o.radius, o.generatrix, FINE_TOLERANCE)
  let sA: number
  let sB: number
  if (o.radius !== undefined) {
    if (o.xStart === undefined || o.xEnd === undefined) throw new Error('Мат на цилиндре: нужны xStart и xEnd')
    sA = o.xStart
    sB = o.xEnd
  } else {
    sA = o.xStart !== undefined ? arcLengthAtX(m, o.xStart) : 0
    sB = o.xEnd !== undefined ? arcLengthAtX(m, o.xEnd) : m.length
  }
  if (!(sB > sA)) throw new Error('Мат: конец должен быть дальше начала')
  const phi0 = o.azimuthStart
  const phi1 = o.azimuthEnd
  const span = phi1 - phi0
  if (!Number.isFinite(span) || !(span > 0) || span >= TAU - 1e-9) throw new Error('Мат: азимутальный размах должен быть от 0 до 2π')
  const offset = o.offset ?? 0.012
  const puff = o.puff ?? 0.006
  const pitch = o.quiltPitch ?? 0.25
  const sw = o.seamWidth ?? 0.012
  const wrinkle = o.wrinkle ?? 0.002
  const sag = o.sag ?? 0.5 * puff
  if (!(offset >= 0) || !(puff >= 0) || !(wrinkle >= 0) || !(sag >= 0)) throw new Error('Мат: толщина, подушки, складки и провисание не могут быть отрицательными')
  if (!(pitch > 0)) throw new Error('Мат: шаг стёжки должен быть положительным')
  if (!(sw > 0) || sw > pitch / 2) throw new Error('Мат: ширина шва должна быть положительной и не больше половины шага стёжки')
  const L = sB - sA
  const mp = newMeridianPoint()
  // Радиусы участка: средний — для метрики по окружности, наибольший — для шага узлов.
  let rMax = 0
  let rMin = Infinity
  for (const s of [sA, sB, (sA + sB) / 2]) {
    meridianAt(m, s, 1, mp)
    rMax = Math.max(rMax, mp.r)
    rMin = Math.min(rMin, mp.r)
  }
  for (let i = 0; i < m.n; i++) {
    if (m.s[i]! > sA && m.s[i]! < sB) {
      rMax = Math.max(rMax, m.r[i]!)
      rMin = Math.min(rMin, m.r[i]!)
    }
  }
  if (!(rMin > 0.01)) throw new Error('Мат: поверхность слишком близко к оси')
  meridianAt(m, (sA + sB) / 2, 1, mp)
  const rMid = mp.r
  const W = span * rMid
  const edge = o.edgeWidth ?? Math.max(0.012, 1.2 * (offset + puff))
  if (!(edge > 0) || edge > 0.45 * Math.min(L, span * rMin)) throw new Error('Мат: кромка шире половины мата — мат слишком мал')

  // Шаг узлов на гладких местах: стрелка прогиба для радиуса кривизны ткани 2,5 см
  // (на уровне 0 — около 6 мм, на 1 — 14 мм, на 2 — 32 мм, на 3 — 63 мм, но не больше трети шага стёжки).
  const spacing = Math.min(Math.sqrt(8 * tol * 0.025), pitch / 3)

  // Случайности — из ответвления: одно число из генератора вызывающего, мат одинаков на всех уровнях.
  const rng = o.rng.fork('blanket')
  const seedSag = rng.uint32()
  const seedWarpA = rng.uint32()
  const seedWarpB = rng.uint32()
  const seedCrown = rng.uint32()
  const seedMicro = rng.uint32()
  const seedSeam = rng.uint32()
  const seedPucker = rng.uint32()

  // Швы: по образующей (поперёк оси) и по окружности (вдоль образующей), с разбросом положения.
  const nS = Math.max(1, Math.round(L / pitch))
  const nW = Math.max(1, Math.round(W / pitch))
  const seamS: number[] = [sA]
  for (let k = 1; k < nS; k++) seamS.push(sA + (L * k) / nS + rng.jitter(0.08 * (L / nS)))
  seamS.push(sB)
  const seamPhi: number[] = [phi0]
  for (let k = 1; k < nW; k++) seamPhi.push(phi0 + (span * k) / nW + rng.jitter((0.08 * span) / nW))
  seamPhi.push(phi1)

  // Клетки: высота подушки, смещение макушки, складки.
  const cells = nS * nW
  const cellAmp = new Float64Array(cells)
  const cellSkewS = new Float64Array(cells)
  const cellSkewW = new Float64Array(cells)
  const cellFolds: Fold[][] = []
  for (let is = 0; is < nS; is++) {
    for (let iw = 0; iw < nW; iw++) {
      const c = is * nW + iw
      cellAmp[c] = Math.max(0.45, Math.min(1.5, 1 + 0.22 * rng.normal()))
      cellSkewS[c] = rng.jitter(0.35)
      cellSkewW[c] = rng.jitter(0.35)
      // Складки в метрических координатах клетки (s, a = φ·rMid).
      const s0 = seamS[is]!
      const s1 = seamS[is + 1]!
      const a0 = seamPhi[iw]! * rMid
      const a1 = seamPhi[iw + 1]! * rMid
      const cw = s1 - s0
      const ch = a1 - a0
      const folds: Fold[] = []
      const count = Math.round(rng.range(4, 9) * Math.sqrt((cw * ch) / (pitch * pitch)))
      for (let f = 0; f < count; f++) {
        // Начало — у угла клетки (стяжка шва тянет ткань) или у шва, конец — к середине клетки.
        const kind = rng.float()
        let ps: number
        let pa: number
        if (kind < 0.55) {
          const corner = rng.int(4)
          ps = (corner & 1 ? s1 : s0) + (corner & 1 ? -1 : 1) * rng.range(0.02, 0.18) * cw
          pa = (corner & 2 ? a1 : a0) + (corner & 2 ? -1 : 1) * rng.range(0.02, 0.18) * ch
        } else if (kind < 0.85) {
          const edgeSide = rng.int(4)
          const t = rng.range(0.15, 0.85)
          if (edgeSide === 0) {
            ps = s0 + 0.06 * cw
            pa = a0 + t * ch
          } else if (edgeSide === 1) {
            ps = s1 - 0.06 * cw
            pa = a0 + t * ch
          } else if (edgeSide === 2) {
            ps = s0 + t * cw
            pa = a0 + 0.06 * ch
          } else {
            ps = s0 + t * cw
            pa = a1 - 0.06 * ch
          }
        } else {
          ps = s0 + rng.range(0.2, 0.8) * cw
          pa = a0 + rng.range(0.2, 0.8) * ch
        }
        const ts = s0 + rng.range(0.3, 0.7) * cw
        const ta = a0 + rng.range(0.3, 0.7) * ch
        let dx = ts - ps
        let dy = ta - pa
        const toCentre = Math.hypot(dx, dy) || 1e-3
        const turn = rng.jitter(0.6)
        const c0 = Math.cos(turn)
        const c1 = Math.sin(turn)
        const len = Math.min(toCentre * rng.range(0.7, 1.4), 0.75 * Math.max(cw, ch))
        const ux = (dx * c0 - dy * c1) / toCentre
        const uy = (dx * c1 + dy * c0) / toCentre
        dx = ux * len
        dy = uy * len
        const halfWidth = rng.range(0.012, 0.04)
        const amp = wrinkle * rng.range(0.45, 1.0) * Math.sqrt(halfWidth / 0.024) * (rng.chance(0.78) ? 1 : -0.7)
        folds.push({ s0: ps, a0: pa, dx, dy, len2: len * len, len, halfWidth, amp, bend: rng.jitter(0.25) * len })
      }
      cellFolds.push(folds)
    }
  }
  // Складки — на уровнях 0–1. Узкие расширяются до 3,5 шага сетки с уменьшением высоты (площадь
  // сечения та же): иначе редкие узлы выбирают из гребня случайные точки и складка рябит.
  const minFold = 3.5 * spacing
  const activeFolds = cellFolds.map((list) =>
    lod > 1 ? [] : list.map((f) => (f.halfWidth >= minFold ? f : { ...f, halfWidth: minFold, amp: (f.amp * f.halfWidth) / minFold })),
  )

  // Узлы сетки.
  const half = sw / 2
  const seamBand =
    lod === 0
      ? [0, 0.22, 0.5, 0.85, 1.3, 2.0, 3.0]
      : lod === 1
        ? [0, 0.5, 1.1, 2.0]
        : lod === 2
          ? [0, 1.0, 2.2]
          : [0]
  const seamOffsets: number[] = []
  for (const q of seamBand) {
    seamOffsets.push(q * half)
    if (q > 0) seamOffsets.push(-q * half)
  }
  const edgeBand =
    lod === 0
      ? [0.03, 0.1, 0.2, 0.33, 0.5, 0.7, 1.0, 1.4]
      : lod === 1
        ? [0.08, 0.25, 0.5, 1.0]
        : lod === 2
          ? [0.3, 1.0]
          : [1.0]
  const edgeOffsets = edgeBand.map((q) => q * edge)
  const hardS: number[] = []
  for (let i = 1; i < m.n - 1; i++) if (m.hard[i]) hardS.push(m.s[i]!)
  const gs = gridLines(sA, sB, seamS, seamOffsets, edgeOffsets, hardS, spacing)
  const gw = gridLines(
    phi0,
    phi1,
    seamPhi,
    seamOffsets.map((x) => x / rMax),
    edgeOffsets.map((x) => x / rMax),
    [],
    spacing / rMax,
  )
  const ns = gs.lines.length
  const nw = gw.lines.length

  // Высоты и положения узлов.
  const P = new Float64Array(ns * nw * 3)
  const UV = new Float64Array(ns * nw * 2)
  const BN = new Float64Array(ns * nw * 3) // нормаль поверхности основы — для ориентации
  const eps = Math.min(0.0005, 0.1 * offset + 0.0002)
  const cornerR = 1.5 * edge
  const warpAmp = 0.3 * sw
  const sagOpts = { seed: seedSag, octaves: 2 }
  const kappa = 2.6
  const rg = 0.3 * sw
  // Сборка ткани у шва: стёжка стягивает ткань, глубина стяжки волнообразно меняется вдоль шва.
  // Длина волны 28–45 мм (своя у каждого шва — не короче четырёх шагов сетки уровня 0), фаза и
  // размах плывут вдоль шва, чтобы сборка не выглядела гребёнкой.
  const puckerAmp = 0.45 * wrinkle
  const puckerWidth = 1.3 * sw
  const pucker = (index: number, axis: number, along: number, d: number): number => {
    const wave = 0.028 + 0.017 * hash2Unit(index, axis, seedPucker)
    const phase = TAU * hash2Unit(index, axis + 2, seedPucker) + 2.5 * gradientNoise2(along / 0.18, index + 0.5 + 64 * axis, seedPucker)
    const gain = Math.max(0, 0.45 + 0.9 * gradientNoise2(along / 0.11, index + 0.5 + 64 * axis + 32, seedPucker))
    return puckerAmp * gain * Math.exp(-((d / puckerWidth) ** 2)) * Math.cos((TAU * along) / wave + phase)
  }
  for (let i = 0; i < ns; i++) {
    const s = gs.lines[i]!
    const is = gs.cell[i]!
    const S0 = seamS[is]!
    const S1 = seamS[is + 1]!
    meridianAt(m, s, 1, mp)
    const rBase = mp.r
    const xBase = mp.x
    for (let j = 0; j < nw; j++) {
      const phi = gw.lines[j]!
      const iw = gw.cell[j]!
      const P0 = seamPhi[iw]!
      const P1 = seamPhi[iw + 1]!
      const c = is * nW + iw
      const a = phi * rMid
      // Расстояния до швов клетки (метры), с подвинутой макушкой.
      let ts = (s - S0) / (S1 - S0)
      ts += cellSkewS[c]! * ts * (1 - ts)
      const ds = Math.min(ts, 1 - ts) * (S1 - S0)
      let tw = (phi - P0) / (P1 - P0)
      tw += cellSkewW[c]! * tw * (1 - tw)
      const dw = Math.min(tw, 1 - tw) * (P1 - P0) * rBase
      const dsE = Math.sqrt(ds * ds + rg * rg) - rg
      const dwE = Math.sqrt(dw * dw + rg * rg) - rg
      const qs = Math.min(1, dsE / Math.max(1e-6, 0.5 * (S1 - S0) - 0.5 * rg))
      const qw = Math.min(1, dwE / Math.max(1e-6, 0.5 * (P1 - P0) * rBase - 0.5 * rg))
      const pillow = (1 - Math.pow(1 - qs, kappa)) * (1 - Math.pow(1 - qw, kappa))
      const crown = 1 + 0.25 * gradientNoise2(s / 0.13, a / 0.13, seedCrown)
      let H = offset + puff * cellAmp[c]! * pillow * crown
      // Стяжка шва: ткань прижата к пакету вдоль линии шва; глубина чуть меняется по длине шва.
      const pinchS = Math.exp(-((ds / (0.45 * sw)) ** 2))
      const pinchW = Math.exp(-((dw / (0.45 * sw)) ** 2))
      const seamVar = 1 + 0.35 * gradientNoise2(s / 0.07, a / 0.07, seedSeam)
      H -= 0.22 * puff * seamVar * Math.max(pinchS, pinchW)
      if (lod === 0 && puckerAmp > 0) {
        const ks = (s - S0) / (S1 - S0) < 0.5 ? is : is + 1
        if (ks > 0 && ks < nS) H += pucker(ks, 0, a, ds)
        const kw = (phi - P0) / (P1 - P0) < 0.5 ? iw : iw + 1
        if (kw > 0 && kw < nW) H += pucker(kw, 1, s, dw)
      }
      // Провисание.
      H += sag * fbm2(s / 0.55, a / 0.55, sagOpts)
      // Складки.
      const folds = activeFolds[c]!
      if (folds.length > 0) {
        const mask = smoothstep(0.4 * sw, 1.6 * sw, Math.min(ds, dw))
        let sum = 0
        for (const f of folds) {
          const px = s - f.s0
          const py = a - f.a0
          const t = (px * f.dx + py * f.dy) / f.len2
          if (t < 0 || t > 1) continue
          const along = t * (1 - t) * 4
          const dist = (-px * f.dy + py * f.dx) / f.len - f.bend * along
          const x = dist / f.halfWidth
          if (x <= -1 || x >= 1) continue
          // Сечение складки: гребень и неглубокие ложбинки по бокам, как у сжатой ткани.
          const x2 = 1 - x * x
          const cross = x2 * x2 * (0.75 * Math.cos(1.5 * Math.PI * x) + 0.25)
          sum += f.amp * cross * Math.pow(Math.sin(Math.PI * t), 0.7)
        }
        H += sum * mask * (0.45 + 0.55 * pillow)
      }
      if (lod === 0 && wrinkle > 0) H += 0.18 * wrinkle * gradientNoise2(s / 0.035, a / 0.035, seedMicro)
      // То, что лежит под матом.
      if (o.underlay) {
        const u = o.underlay(xBase, phi)
        if (!Number.isFinite(u)) throw new Error('Мат: функция подложки вернула не число')
        H += u
      }
      // Мат не проваливается в поверхность.
      const floor = 0.3 * offset
      if (H < floor + 0.002) H = floor + 0.002 * Math.exp((H - floor - 0.002) / 0.002)
      // Подвёрнутая кромка: четверть окружности от поверхности (−eps) к полной высоте по расстоянию
      // до края; углы мата скруглены радиусом 1,5 кромки (за дугой ткань уходит под поверхность).
      const es = Math.min(s - sA, sB - s)
      const ew = Math.min(phi - phi0, phi1 - phi) * rBase
      const ce = cornerR - es
      const cf = cornerR - ew
      const dEdge = ce > 0 && cf > 0 ? cornerR - Math.hypot(ce, cf) : Math.min(es, ew)
      const qe = Math.max(0, Math.min(1, dEdge / edge))
      const roll = Math.sqrt(Math.max(0, 1 - (1 - qe) * (1 - qe)))
      H = -eps + (H + eps) * roll
      // Лёгкая неровность линий швов и кромок: сдвиг узла вдоль поверхности.
      const wf = warpAmp * (0.25 + 0.75 * roll)
      const dS = wf * gradientNoise2(s / 0.4, a / 0.4, seedWarpA)
      const dA = wf * gradientNoise2(s / 0.4, a / 0.4, seedWarpB)
      meridianAt(m, s + dS, 1, mp)
      const X = mp.x + H * mp.mx
      const R = mp.r + H * mp.mr
      const ph = phi + dA / Math.max(0.01, mp.r)
      const cph = Math.cos(ph)
      const sph = Math.sin(ph)
      const k3 = (i * nw + j) * 3
      P[k3] = X
      P[k3 + 1] = R * cph
      P[k3 + 2] = R * sph
      BN[k3] = mp.nx
      BN[k3 + 1] = mp.nr * cph
      BN[k3 + 2] = mp.nr * sph
      UV[(i * nw + j) * 2] = s
      UV[(i * nw + j) * 2 + 1] = phi * (o.uvRadius ?? rBase)
    }
  }

  // Нормали по разностям соседних узлов: (∂P/∂φ) × (∂P/∂s) смотрит наружу.
  const base = builder.vertexCount
  for (let i = 0; i < ns; i++) {
    const i0 = i > 0 ? i - 1 : i
    const i1 = i < ns - 1 ? i + 1 : i
    for (let j = 0; j < nw; j++) {
      const j0 = j > 0 ? j - 1 : j
      const j1 = j < nw - 1 ? j + 1 : j
      const a = (i1 * nw + j) * 3
      const b = (i0 * nw + j) * 3
      const c = (i * nw + j1) * 3
      const d = (i * nw + j0) * 3
      const tsx = P[a]! - P[b]!
      const tsy = P[a + 1]! - P[b + 1]!
      const tsz = P[a + 2]! - P[b + 2]!
      const twx = P[c]! - P[d]!
      const twy = P[c + 1]! - P[d + 1]!
      const twz = P[c + 2]! - P[d + 2]!
      let nx = twy * tsz - twz * tsy
      let ny = twz * tsx - twx * tsz
      let nz = twx * tsy - twy * tsx
      const k3 = (i * nw + j) * 3
      let len = Math.hypot(nx, ny, nz)
      if (len < 1e-14 || nx * BN[k3]! + ny * BN[k3 + 1]! + nz * BN[k3 + 2]! < -0.5 * len) {
        nx = BN[k3]!
        ny = BN[k3 + 1]!
        nz = BN[k3 + 2]!
        len = Math.hypot(nx, ny, nz)
      }
      builder.vertex(P[k3]!, P[k3 + 1]!, P[k3 + 2]!, nx / len, ny / len, nz / len, UV[(i * nw + j) * 2]!, UV[(i * nw + j) * 2 + 1]!)
    }
  }
  const dist2 = (p: number, q: number) => {
    const dx = P[p * 3]! - P[q * 3]!
    const dy = P[p * 3 + 1]! - P[q * 3 + 1]!
    const dz = P[p * 3 + 2]! - P[q * 3 + 2]!
    return dx * dx + dy * dy + dz * dz
  }
  for (let i = 0; i < ns - 1; i++) {
    for (let j = 0; j < nw - 1; j++) {
      const v00 = i * nw + j
      const v01 = v00 + 1
      const v10 = v00 + nw
      const v11 = v10 + 1
      // Обход (i, j) → (i, j+1) → (i+1, j+1): нормаль E × T = N, наружу. Диагональ — короче.
      if (dist2(v00, v11) <= dist2(v01, v10)) {
        builder.tri(base + v00, base + v01, base + v11)
        builder.tri(base + v00, base + v11, base + v10)
      } else {
        builder.tri(base + v00, base + v01, base + v10)
        builder.tri(base + v01, base + v11, base + v10)
      }
    }
  }
}
