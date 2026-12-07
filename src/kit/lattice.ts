/**
 * Решётчатые конструкции из стержней: балочные фермы (пояса, раскосы и стойки с узловыми шарами),
 * решётчатые мачты и ножничный (пантографный) механизм из плоских рычагов на осях.
 *
 * Все стержни — замкнутые круглые тела (strut из path.ts); раскосы входят в узловые шары или в пояса
 * и там заканчиваются, поэтому сетка состоит из замкнутых пересекающихся тел без открытых рёбер.
 */
import { Matrix4, Vector3 } from 'three'
import { MeshBuilder } from './mesh'
import { strut } from './path'
import { circleContour, slotContour, translateContour } from './contour'
import { plate } from './plate'
import { sphere } from './primitives'
import type { Lod } from './tess'

/**
 * Схема решётки граней фермы:
 *  - 'warren' — раскосы зигзагом без промежуточных стоек (узлы пояса через панель), стойки только по торцам;
 *  - 'pratt' — стойки в каждом узле, раскосы спускаются к середине пролёта;
 *  - 'x' — стойки в каждом узле и перекрёстные раскосы в каждой панели.
 */
export type TrussPattern = 'warren' | 'pratt' | 'x'
/** Сечение фермы: три пояса (треугольник) или четыре (прямоугольник). */
export type TrussSection = 'triangle' | 'square'

/** Параметры trussBeam(): балочная ферма из труб вдоль +X. */
export interface TrussBeamOptions {
  /** Длина фермы вдоль +X (от x = 0), м. */
  length: number
  /** Ширина — расстояние между осями нижних поясов (вдоль Z, симметрично относительно z = 0), м. */
  width: number
  /** Высота — от осей нижних поясов (y = 0) до осей верхних (y = height), м. */
  height: number
  /** Число панелей (шагов решётки) по длине. */
  bays: number
  /** Радиус поясов, м. */
  chordRadius: number
  /** Радиус раскосов и стоек, м; не больше радиуса поясов. */
  braceRadius: number
  /** Схема решётки (по умолчанию 'warren'). */
  pattern?: TrussPattern
  /**
   * Сечение (по умолчанию 'triangle'): у треугольного верхний пояс один — над серединой (z = 0);
   * у прямоугольного два — над нижними.
   */
  section?: TrussSection
  /** Радиус узловых шаров, м (по умолчанию 1,5 радиуса пояса; 0 — без шаров). Не меньше радиуса пояса. */
  nodeRadius?: number
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
}

/** Результат trussBeam() и latticeMast(): узлы, пояса и раскосы — для крепления соседних деталей. */
export interface TrussResult {
  /** Центры узлов — точки на осях поясов, к которым сходятся раскосы и стойки. */
  nodes: Vector3[]
  /** Оси поясов: [начало, конец]. */
  chords: [Vector3, Vector3][]
  /** Оси раскосов и стоек между центрами узлов: [начало, конец]. */
  members: [Vector3, Vector3][]
}

interface LatticeSpec {
  length: number
  bays: number
  /** Положения осей поясов в сечении: (y, z). */
  section: readonly (readonly [number, number])[]
  /** Грани: пары поясов, между которыми идёт решётка; первый — нижний в схеме грани. */
  faces: readonly (readonly [number, number])[]
  /** Чётность узлов поясов для схемы 'warren': 0 — узлы в чётных точках, 1 — в нечётных. */
  parity: readonly number[]
  chordRadius: number
  braceRadius: number
  pattern: TrussPattern
  nodeRadius: number
  lod: Lod
}

function checkLattice(o: { length: number; bays: number; chordRadius: number; braceRadius: number; nodeRadius?: number; pattern?: string }): void {
  if (!(o.length > 0) || !Number.isFinite(o.length)) throw new Error('Длина фермы должна быть положительной')
  if (!Number.isInteger(o.bays) || o.bays < 1) throw new Error('Число панелей фермы должно быть целым положительным')
  if (!(o.chordRadius > 0)) throw new Error('Радиус поясов должен быть положительным')
  if (!(o.braceRadius > 0)) throw new Error('Радиус раскосов должен быть положительным')
  if (o.braceRadius > o.chordRadius) throw new Error('Раскосы не могут быть толще поясов')
  const nr = o.nodeRadius
  if (nr !== undefined && !(nr === 0 || nr >= o.chordRadius)) throw new Error('Радиус узловых шаров должен быть нулём или не меньше радиуса поясов')
  if (o.pattern !== undefined && o.pattern !== 'warren' && o.pattern !== 'pratt' && o.pattern !== 'x') throw new Error(`Неизвестная схема решётки: ${o.pattern}`)
}

/** Золотой угол, рад: последовательные повороты на него не повторяются. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/** Общая решётка: пояса вдоль X, грани с раскосами по схеме, узловые шары. */
function lattice(builder: MeshBuilder, s: LatticeSpec): TrussResult {
  const { bays } = s
  const step = s.length / bays
  const stations = bays + 1
  const used = new Uint8Array(s.section.length * stations)
  const links: number[] = []
  const link = (ca: number, ia: number, cb: number, ib: number) => {
    links.push(ca, ia, cb, ib)
    used[ca * stations + ia] = 1
    used[cb * stations + ib] = 1
  }
  for (const [a, b] of s.faces) {
    if (s.pattern === 'warren') {
      link(a, 0, b, 0)
      link(a, bays, b, bays)
      if (s.parity[a] !== s.parity[b]) {
        // Зигзаг: у «чётного» пояса узлы в чётных точках, у другого — в нечётных.
        const e = s.parity[a] === 0 ? a : b
        const odd = e === a ? b : a
        for (let i = 0; i < bays; i++) {
          if (i % 2 === 0) link(e, i, odd, i + 1)
          else link(odd, i, e, i + 1)
        }
      } else {
        // Оба пояса грани с узлами одной чётности: стойки в общих узлах и раскосы через две панели.
        const p = s.parity[a]!
        const st: number[] = []
        for (let i = 0; i <= bays; i++) if (i % 2 === p || i === 0 || i === bays) st.push(i)
        for (let k = 1; k < st.length - 1; k++) link(a, st[k]!, b, st[k]!)
        for (let k = 0; k < st.length - 1; k++) {
          if (k % 2 === 0) link(a, st[k]!, b, st[k + 1]!)
          else link(b, st[k]!, a, st[k + 1]!)
        }
      }
    } else {
      for (let i = 0; i <= bays; i++) link(a, i, b, i)
      for (let i = 0; i < bays; i++) {
        if (s.pattern === 'x') {
          link(a, i, b, i + 1)
          link(b, i, a, i + 1)
        } else if (i + 0.5 < bays / 2) {
          link(b, i, a, i + 1)
        } else {
          link(a, i, b, i + 1)
        }
      }
    }
  }

  const point = (c: number, i: number) => new Vector3(i * step, s.section[c]![0], s.section[c]![1])
  const lod = s.lod
  const rc = s.chordRadius
  const rb = s.braceRadius
  const rn = s.nodeRadius
  const result: TrussResult = { nodes: [], chords: [], members: [] }

  // Пояса: с узловыми шарами торцы прячутся в шарах, без них — скруглённые торцы.
  for (let c = 0; c < s.section.length; c++) {
    const a = point(c, 0)
    const b = point(c, bays)
    strut(builder, a, b, rc, { lod, bevel: rn > 0 ? 0 : 0.3 * rc })
    result.chords.push([a, b])
  }
  // Раскосы и стойки: концы — внутри узловых шаров (или на оси пояса, если шаров нет).
  const trim = rn > 0 ? Math.sqrt(Math.max(0, 0.9 * rn * rn - rb * rb)) : 0
  const dir = new Vector3()
  const seam = new Vector3()
  const helper = new Vector3()
  const seen = new Set<string>()
  let count = 0
  for (let k = 0; k < links.length; k += 4) {
    const ca = links[k]!
    const ia = links[k + 1]!
    const cb = links[k + 2]!
    const ib = links[k + 3]!
    // Защита от повторов: одна пара узлов — один стержень.
    const key = ca * stations + ia < cb * stations + ib ? `${ca}:${ia}-${cb}:${ib}` : `${cb}:${ib}-${ca}:${ia}`
    if (seen.has(key)) continue
    seen.add(key)
    const a = point(ca, ia)
    const b = point(cb, ib)
    result.members.push([a.clone(), b.clone()])
    const len = a.distanceTo(b)
    if (len <= 2 * trim + 1e-6) continue
    dir.subVectors(b, a).divideScalar(len)
    if (trim > 0) {
      a.addScaledVector(dir, trim)
      b.addScaledVector(dir, -trim)
      strut(builder, a, b, rb, { lod })
    } else {
      // Без шаров торцы стержней сходятся в одной точке на оси пояса. Швы сечений поворачиваются
      // на «золотой» угол от стержня к стержню, чтобы вершины торцов разных стержней не совпадали
      // (иначе у общих рёбер торцов оказалось бы по четыре треугольника).
      helper.set(Math.abs(dir.x) < 0.9 ? 1 : 0, Math.abs(dir.x) < 0.9 ? 0 : 1, 0)
      seam.crossVectors(dir, helper).normalize()
      seam.applyAxisAngle(dir, GOLDEN_ANGLE * count++)
      strut(builder, a, b, rb, { lod, up: seam })
    }
  }
  // Узлы.
  const m = new Matrix4()
  for (let c = 0; c < s.section.length; c++) {
    for (let i = 0; i <= bays; i++) {
      if (!used[c * stations + i]) continue
      const p = point(c, i)
      result.nodes.push(p)
      if (rn > 0) builder.withTransform(m.makeTranslation(p.x, p.y, p.z), () => sphere(builder, rn, lod))
    }
  }
  return result
}

/**
 * Балочная ферма из труб: пояса вдоль +X от x = 0 до length, нижние пояса — на y = 0, z = ±width/2,
 * верхние — на y = height. Грани (все стороны сечения) заполнены решёткой по выбранной схеме,
 * в узлах — шары-фитинги. Возвращает оси поясов, раскосов и центры узлов (для креплений).
 */
export function trussBeam(builder: MeshBuilder, o: TrussBeamOptions): TrussResult {
  checkLattice(o)
  if (!(o.width > 0) || !(o.height > 0)) throw new Error('Ширина и высота фермы должны быть положительными')
  const section = o.section ?? 'triangle'
  if (section !== 'triangle' && section !== 'square') throw new Error(`Неизвестное сечение фермы: ${String(section)}`)
  const w = o.width / 2
  const h = o.height
  const common = {
    length: o.length,
    bays: o.bays,
    chordRadius: o.chordRadius,
    braceRadius: o.braceRadius,
    pattern: o.pattern ?? 'warren',
    nodeRadius: o.nodeRadius ?? 1.5 * o.chordRadius,
    lod: o.lod ?? 0,
  }
  if (section === 'triangle') {
    return lattice(builder, {
      ...common,
      section: [
        [0, -w],
        [0, w],
        [h, 0],
      ],
      faces: [
        [0, 1],
        [0, 2],
        [1, 2],
      ],
      parity: [0, 0, 1],
    })
  }
  return lattice(builder, {
    ...common,
    section: [
      [0, -w],
      [0, w],
      [h, -w],
      [h, w],
    ],
    faces: [
      [0, 1],
      [1, 3],
      [2, 3],
      [0, 2],
    ],
    parity: [0, 1, 1, 0],
  })
}

/** Параметры latticeMast(): решётчатая мачта вдоль +Y. */
export interface LatticeMastOptions {
  /** Высота мачты вдоль +Y (от y = 0), м. */
  height: number
  /** Сторона сечения (расстояние между осями соседних поясов), м. */
  width: number
  /** Число панелей по высоте. */
  bays: number
  /** Радиус поясов, м. */
  chordRadius: number
  /** Радиус раскосов, м; не больше радиуса поясов. */
  braceRadius: number
  /** Схема решётки граней (по умолчанию 'warren'). */
  pattern?: TrussPattern
  /** Сечение: равносторонний треугольник (по умолчанию) или квадрат; центр сечения — на оси Y. */
  section?: TrussSection
  /** Радиус узловых шаров, м (по умолчанию 1,5 радиуса пояса; 0 — без шаров). */
  nodeRadius?: number
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
}

/**
 * Решётчатая мачта: пояса вертикальны (вдоль +Y от y = 0 до height), сечение — равносторонний
 * треугольник или квадрат со стороной width, центрированный на оси Y. Результат — в координатах мачты.
 */
export function latticeMast(builder: MeshBuilder, o: LatticeMastOptions): TrussResult {
  checkLattice({ ...o, length: o.height })
  if (!(o.width > 0)) throw new Error('Сторона сечения мачты должна быть положительной')
  const section = o.section ?? 'triangle'
  if (section !== 'triangle' && section !== 'square') throw new Error(`Неизвестное сечение мачты: ${String(section)}`)
  const common = {
    length: o.height,
    bays: o.bays,
    chordRadius: o.chordRadius,
    braceRadius: o.braceRadius,
    pattern: o.pattern ?? 'warren',
    nodeRadius: o.nodeRadius ?? 1.5 * o.chordRadius,
    lod: o.lod ?? 0,
  }
  let spec: LatticeSpec
  if (section === 'triangle') {
    const r = o.width / Math.sqrt(3)
    const pts: [number, number][] = []
    for (let k = 0; k < 3; k++) {
      const a = Math.PI / 2 + (2 * Math.PI * k) / 3
      pts.push([r * Math.cos(a), r * Math.sin(a)])
    }
    spec = {
      ...common,
      section: pts,
      faces: [
        [0, 1],
        [1, 2],
        [2, 0],
      ],
      parity: [0, 1, 1],
    }
  } else {
    const w = o.width / 2
    spec = {
      ...common,
      section: [
        [-w, -w],
        [w, -w],
        [w, w],
        [-w, w],
      ],
      faces: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ],
      parity: [0, 1, 0, 1],
    }
  }
  // Местная ось решётки X → мировая Y, местная Y → мировая Z, местная Z → мировая X.
  const basis = new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0))
  const holder: { result?: TrussResult } = {}
  builder.withTransform(basis, () => {
    holder.result = lattice(builder, spec)
  })
  const out = holder.result!
  for (const p of out.nodes) p.applyMatrix4(basis)
  for (const pair of [...out.chords, ...out.members]) {
    pair[0].applyMatrix4(basis)
    pair[1].applyMatrix4(basis)
  }
  return out
}

/** Параметры pantograph(): ножничный механизм в плоскости XY. */
export interface PantographOptions {
  /** Число ячеек (крестов). */
  cells: number
  /** Длина рычага между осями крайних шарниров, м. */
  armLength: number
  /** Угол рычагов к продольной оси X, рад, в пределах (0, π/2): малый — механизм вытянут, большой — сложен. */
  angle: number
  /** Ширина рычага, м. */
  armWidth: number
  /** Толщина рычага, м. */
  armThickness: number
  /** Зазор между двумя слоями рычагов, м (по умолчанию 0,25 толщины). */
  gap?: number
  /** Радиус осей шарниров, м (по умолчанию 0,2 ширины рычага). */
  pinRadius?: number
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
}

/** Результат pantograph(): оси шарниров и габарит механизма. */
export interface PantographResult {
  /** Центры шарниров (на z = 0): узлы по краям и перекрестья. */
  pins: Vector3[]
  /** Длина вдоль X между осями крайних шарниров, м. */
  length: number
  /** Высота между осями нижних (y = 0) и верхних шарниров, м. */
  height: number
}

/**
 * Ножничный механизм (пантограф) в плоскости XY: ряд крестов из плоских рычагов со скруглёнными
 * концами и отверстиями под оси. Рычаги одного наклона лежат в слое z > 0, другого — в слое z < 0;
 * оси с головками проходят через оба слоя. Нижние шарниры — на y = 0, первый — на x = 0.
 */
export function pantograph(builder: MeshBuilder, o: PantographOptions): PantographResult {
  if (!Number.isInteger(o.cells) || o.cells < 1) throw new Error('Число ячеек пантографа должно быть целым положительным')
  if (!(o.armLength > 0) || !(o.armWidth > 0) || !(o.armThickness > 0)) throw new Error('Размеры рычагов пантографа должны быть положительными')
  if (!(o.angle > 0) || !(o.angle < Math.PI / 2)) throw new Error('Угол рычагов пантографа должен лежать в пределах (0, π/2)')
  const lod = o.lod ?? 0
  const t = o.armThickness
  const gap = o.gap ?? 0.25 * t
  if (!(gap >= 0)) throw new Error('Зазор между рычагами не может быть отрицательным')
  const pr = o.pinRadius ?? 0.2 * o.armWidth
  if (!(pr > 0) || pr >= 0.35 * o.armWidth) throw new Error('Радиус оси шарнира должен быть положительным и меньше 0,35 ширины рычага')
  if (o.armLength < 2 * o.armWidth) throw new Error('Рычаг пантографа слишком короток для своей ширины')
  const c = o.armLength * Math.cos(o.angle)
  const h = o.armLength * Math.sin(o.angle)

  // Рычаг: полоса со скруглёнными концами и тремя отверстиями, вдоль местной X, толщина — вдоль местной Y.
  const L = o.armLength
  const hole = circleContour(pr, lod)
  const arm = new MeshBuilder()
  plate(arm, {
    contour: slotContour(L + o.armWidth, o.armWidth, lod),
    holes: [translateContour(hole, -L / 2, 0), translateContour(hole, 0, 0), translateContour(hole, L / 2, 0)],
    thickness: t,
    lod,
  })
  const armMesh = arm.build()
  // Ось: стержень через оба слоя с головками снаружи.
  const head = 0.35 * t
  const zOut = gap / 2 + t
  const pin = new MeshBuilder()
  strut(pin, new Vector3(0, 0, -zOut - head * 0.5), new Vector3(0, 0, zOut + head * 0.5), 0.96 * pr, { lod })
  strut(pin, new Vector3(0, 0, zOut), new Vector3(0, 0, zOut + head), 1.7 * pr, { lod, bevel: 0.3 * head })
  strut(pin, new Vector3(0, 0, -zOut - head), new Vector3(0, 0, -zOut), 1.7 * pr, { lod, bevel: 0.3 * head })
  const pinMesh = pin.build()

  const z = new Vector3(0, 0, 1)
  const d = new Vector3()
  const side = new Vector3()
  const m = new Matrix4()
  for (let k = 0; k < o.cells; k++) {
    const x0 = k * c
    for (const rising of [true, false]) {
      d.set(Math.cos(o.angle), rising ? Math.sin(o.angle) : -Math.sin(o.angle), 0)
      side.crossVectors(d, z)
      m.makeBasis(d, z, side).setPosition(x0 + c / 2, h / 2, rising ? gap / 2 : -gap / 2 - t)
      builder.append(armMesh, m)
    }
  }
  const pins: Vector3[] = []
  for (let k = 0; k <= o.cells; k++) {
    pins.push(new Vector3(k * c, 0, 0), new Vector3(k * c, h, 0))
    if (k < o.cells) pins.push(new Vector3(k * c + c / 2, h / 2, 0))
  }
  for (const p of pins) builder.append(pinMesh, m.makeTranslation(p.x, p.y, p.z))
  return { pins, length: o.cells * c, height: h }
}
