/**
 * Витрина набора моделирования: группа «пути и решётки» (src/kit/path.ts, src/kit/lattice.ts).
 * Осмотр: `?craft=kitdemo&sky=studio&only=demo.paths&fit=1` или отдельный образец `only=demo.paths.bentPipe`.
 *
 * Три ряда вдоль +X: ближний к началу (z = −1) — стержни, трубопровод, конец полой трубы и кабели;
 * средний (z = 0) — поручень на участке обшивки, трап, пантограф и решётчатая мачта; дальний (z = +1) —
 * балочные фермы трёх схем. Всё стоит на плоскости y = 0 (как на обшивке: местная Y — наружу).
 */

import { Matrix4, Vector3 } from 'three'
import type { MeshBuilder } from '../../kit/mesh'
import { latticeMast, pantograph, trussBeam } from '../../kit/lattice'
import { cable, cableBundle, coiledCable, handrail, ladder, sagged, strut, tube } from '../../kit/path'
import { rectContour } from '../../kit/contour'
import { plate } from '../../kit/plate'
import type { PartDef, PartOutput } from '../part'

const MOUNT = 'demo.paths'

/** Ряды образцов по Z, м. */
const ROW = { near: -1, mid: 0, far: 1 } as const

function at(x: number, y: number, z: number): Matrix4 {
  return new Matrix4().makeTranslation(x, y, z)
}

function v(x: number, y: number, z: number): Vector3 {
  return new Vector3(x, y, z)
}

function sample(name: string, ru: string, en: string, build: PartDef['build']): PartDef {
  return {
    id: `${MOUNT}.${name}`,
    name: { ru, en },
    sources: [],
    confidence: 'D',
    fidelity: 'typical',
    mount: MOUNT,
    build,
  }
}

/** Участок обшивки под образцом: тонкий лист, верхняя грань — на y = 0. */
function skin(b: MeshBuilder, x0: number, x1: number, z0: number, z1: number): void {
  const t = 0.002
  b.withTransform(at((x0 + x1) / 2, -t, (z0 + z1) / 2), () => {
    plate(b, { contour: rectContour(x1 - x0, z1 - z0), thickness: t, bevel: 0.0005 })
  })
}

/** Отрезки поручня в систему узла: генератор отдаёт их в своих координатах, без сдвига образца. */
function grabAt(out: PartOutput, grab: readonly { a: readonly number[]; b: readonly number[]; radius: number }[], dx: number, dy: number, dz: number): void {
  for (const g of grab) {
    out.grab({ a: [g.a[0]! + dx, g.a[1]! + dy, g.a[2]! + dz], b: [g.b[0]! + dx, g.b[1]! + dy, g.b[2]! + dz], radius: g.radius })
  }
}

/** Образцы витрины труб, кабелей, жгутов, поручней, лестниц и ферм (demo.paths). */
export const parts: PartDef[] = [
  sample('struts', 'Стержни: плоский, со скруглённой кромкой, с полусферой, наклонный', 'Struts: flat, filleted, hemispherical, inclined', (out, ctx) => {
    const b = out.surface('metal.aluminium')
    const z = ROW.near
    strut(b, v(0, 0.016, z - 0.15), v(0.5, 0.016, z - 0.15), 0.015, { lod: ctx.lod })
    strut(b, v(0, 0.016, z - 0.05), v(0.5, 0.016, z - 0.05), 0.015, { lod: ctx.lod, bevel: 0.004 })
    strut(b, v(0, 0.016, z + 0.05), v(0.5, 0.016, z + 0.05), 0.015, { lod: ctx.lod, bevel: 0.015 })
    strut(b, v(0, 0.012, z + 0.15), v(0.5, 0.3, z + 0.15), 0.01, { lod: ctx.lod, bevel: 0.003 })
  }),

  sample('bentPipe', 'Трубопровод Ø24 мм с тремя гибами R60', 'Ø24 mm pipe with three R60 bends', (out, ctx) => {
    const b = out.surface('metal.steel')
    const x = 0.8
    const z = ROW.near - 0.15
    tube(b, [v(x, 0.013, z), v(x + 0.4, 0.013, z), v(x + 0.4, 0.35, z), v(x + 0.4, 0.35, z + 0.3), v(x + 0.8, 0.35, z + 0.3)], 0.012, {
      bendRadius: 0.06,
      bevel: 0.002,
      lod: ctx.lod,
    })
  }),

  sample('hollowTube', 'Полая труба Ø80×6 мм: открытый торец с каналом', 'Hollow Ø80×6 mm tube: open end with bore', (out, ctx) => {
    const b = out.surface('metal.aluminium.matte')
    const x = 1.95
    const z = ROW.near - 0.1
    // Отогнутый конец смотрит примерно на камеру витрины: канал виден насквозь.
    tube(b, [v(x, 0.041, z - 0.1), v(x, 0.041, z + 0.05), v(x + 0.1, 0.17, z + 0.17)], 0.04, { innerRadius: 0.034, bendRadius: 0.1, lod: ctx.lod })
  }),

  sample('cableSagged', 'Кабель Ø8 мм, провисший между стойками', 'Ø8 mm cable sagging between posts', (out, ctx) => {
    const posts = out.surface('metal.aluminium')
    const wire = out.surface('polymer.cable.black')
    const x = 2.45
    const z = ROW.near
    const a = v(x, 0.3, z)
    const c = v(x + 0.9, 0.3, z)
    strut(posts, v(x, 0, z), v(x, 0.31, z), 0.01, { lod: ctx.lod, bevel: 0.003 })
    strut(posts, v(x + 0.9, 0, z), v(x + 0.9, 0.31, z), 0.01, { lod: ctx.lod, bevel: 0.003 })
    tube(wire, sagged(a, c, { slack: 0.04, lod: ctx.lod }), 0.004, { creaseAngle: Math.PI, bevel: 0.001, lod: ctx.lod })
  }),

  sample('cableBundle', 'Жгут из семи кабелей с круткой и стяжками', 'Seven-cable harness with twist and ties', (out, ctx) => {
    const wire = out.surface('polymer.cable.white')
    const ties = out.surface('polymer.black')
    const x = 3.65
    const z = ROW.near - 0.15
    cableBundle(
      wire,
      [v(x, 0.02, z), v(x + 0.25, 0.02, z + 0.03), v(x + 0.45, 0.1, z + 0.18), v(x + 0.7, 0.1, z + 0.25)],
      [0.004, 0.004, 0.004, 0.003, 0.003, 0.003, 0.0025],
      { twist: 1.5, ties: { spacing: 0.12, builder: ties }, lod: ctx.lod },
    )
  }),

  sample('cableCoiled', 'Спиральный (витой) кабель', 'Coiled cable', (out, ctx) => {
    const wire = out.surface('polymer.cable.black')
    const x = 4.65
    const z = ROW.near
    coiledCable(wire, [v(x, 0.012, z - 0.1), v(x + 0.2, 0.03, z - 0.05), v(x + 0.35, 0.08, z + 0.1), v(x + 0.5, 0.012, z + 0.15)], {
      coilRadius: 0.009,
      pitch: 0.0055,
      wireRadius: 0.0022,
      lod: ctx.lod,
    })
  }),

  sample('handrail', 'Поручень 1,2 м Ø28 мм на стойках 70 мм, на участке обшивки', '1.2 m Ø28 mm handrail on 70 mm standoffs, on a skin panel', (out, ctx) => {
    const rail = out.surface('paint.grey.light')
    const z = ROW.mid
    skin(out.surface('paint.white'), -0.1, 1.3, z - 0.15, z + 0.15)
    rail.withTransform(at(0, 0, z), () => {
      const res = handrail(rail, { points: [v(0, 0, 0), v(1.2, 0, 0)], radius: 0.014, standoffHeight: 0.07, lod: ctx.lod })
      grabAt(out, res.grab, 0, 0, z)
    })
  }),

  sample('ladder', 'Трап: два поручня со ступенями', 'Ladder: two rails with rungs', (out, ctx) => {
    const b = out.surface('paint.grey.light')
    const x = 1.55
    const z = ROW.mid
    skin(out.surface('paint.white'), x - 0.1, x + 1.1, z - 0.25, z + 0.25)
    b.withTransform(at(x, 0, z), () => {
      const res = ladder(b, { points: [v(0, 0, 0), v(1.0, 0, 0)], width: 0.3, rungSpacing: 0.25, lod: ctx.lod })
      grabAt(out, res.grab, x, 0, z)
    })
  }),

  sample('pantograph', 'Ножничный механизм (пантограф) из четырёх ячеек', 'Four-cell scissor mechanism (pantograph)', (out, ctx) => {
    const b = out.surface('paint.grey.light')
    const x = 2.95
    b.withTransform(at(x, 0.025, ROW.mid), () => {
      pantograph(b, { cells: 4, armLength: 0.25, angle: 0.5, armWidth: 0.025, armThickness: 0.005, lod: ctx.lod })
    })
  }),

  sample('mast', 'Решётчатая мачта: треугольное сечение, схема Уоррена', 'Lattice mast: triangular section, Warren bracing', (out, ctx) => {
    const b = out.surface('paint.white')
    b.withTransform(at(4.3, 0, ROW.mid), () => {
      latticeMast(b, { height: 1.2, width: 0.2, bays: 6, chordRadius: 0.008, braceRadius: 0.005, lod: ctx.lod })
    })
  }),

  sample('trussWarren', 'Ферма Уоррена, треугольное сечение', 'Warren truss, triangular section', (out, ctx) => {
    const b = out.surface('metal.aluminium')
    b.withTransform(at(0, 0.02, ROW.far), () => {
      trussBeam(b, { length: 1.2, width: 0.2, height: 0.18, bays: 6, chordRadius: 0.01, braceRadius: 0.006, pattern: 'warren', section: 'triangle', lod: ctx.lod })
    })
  }),

  sample('trussPratt', 'Ферма Пратта, прямоугольное сечение', 'Pratt truss, square section', (out, ctx) => {
    const b = out.surface('metal.aluminium')
    b.withTransform(at(1.5, 0.02, ROW.far), () => {
      trussBeam(b, { length: 1.2, width: 0.2, height: 0.2, bays: 6, chordRadius: 0.01, braceRadius: 0.006, pattern: 'pratt', section: 'square', lod: ctx.lod })
    })
  }),

  sample('trussX', 'Ферма с перекрёстными раскосами, прямоугольное сечение, без узловых шаров', 'X-braced truss, square section, no node balls', (out, ctx) => {
    const b = out.surface('metal.aluminium')
    b.withTransform(at(3.0, 0.02, ROW.far), () => {
      trussBeam(b, {
        length: 1.2,
        width: 0.2,
        height: 0.2,
        bays: 5,
        chordRadius: 0.01,
        braceRadius: 0.005,
        pattern: 'x',
        section: 'square',
        nodeRadius: 0,
        lod: ctx.lod,
      })
    })
  }),

  sample('cableRun', 'Кабель по сплайну Катмулла — Рома между опорами', 'Catmull–Rom cable run over supports', (out, ctx) => {
    const wire = out.surface('polymer.cable.white')
    const z = ROW.mid + 0.45
    cable(wire, [v(0, 0.006, z), v(0.3, 0.006, z), v(0.5, 0.06, z + 0.1), v(0.8, 0.006, z + 0.15), v(1.2, 0.006, z + 0.1)], 0.006, { lod: ctx.lod })
  }),
]
