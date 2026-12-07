/**
 * Витрина набора моделирования: группа «рецепты» — примеры из раздела «Что чем делать» в docs/kit.md.
 * Осмотр: `?craft=kitdemo&sky=studio&only=demo.recipes&fit=1` или один рецепт, например
 * `only=demo.recipes.pipeRun`.
 *
 * Код рецепта между пометками `#region` и `#endregion` дословно приведён в docs/kit.md: правка здесь —
 * правка там. Рецепт пишет в систему своего узла `demo.recipes.<имя>`, как деталь станции — в систему
 * отсека. Узлы расставлены вдоль +X; рецепты на корпусе R = 1,45 м опущены на радиус (и повёрнуты по
 * азимуту), чтобы лежали у оси X группы. Подложки — обшивка под матом и поручнем, лист под трубкой —
 * нужны только витрине и стоят вне рецептов.
 */

import { Matrix4, Vector3 } from 'three'
import {
  type HandrailResult,
  bentPlate,
  blanketPanel,
  boltCircle,
  bracketL,
  cableBundle,
  circleContour,
  cylinder,
  filletPath,
  flange,
  framesAlong,
  gridPoints,
  handrail,
  lathe,
  outline,
  pClampDims,
  plate,
  rectContour,
  revolvedPanel,
  roundedRectContour,
  translateContour,
  trussBeam,
  tube,
  unrolledToWorld,
} from '../../kit'
import type { Generatrix } from '../../kit/shell'
import { HW, alongEdge, placePClamp, placeStack } from '../hardware'
import type { BuildContext, MountDef, PartDef, PartOutput } from '../part'
import { surfaceFrame } from '../place'

const GROUP = 'demo.recipes'
/** Радиус корпуса в рецептах на обшивке, м. */
const HULL = 1.45

interface Recipe {
  name: string
  ru: string
  en: string
  /** Положение узла рецепта в системе группы. */
  matrix: Matrix4
  build: PartDef['build']
}

function at(x: number, y: number, z: number): Matrix4 {
  return new Matrix4().makeTranslation(x, y, z)
}

/** Узел на корпусе: участок с азимутом azimuth (рад) поворачивается к +Y и опускается на радиус. */
function onHull(x: number, azimuth = 0): Matrix4 {
  return at(x, -HULL, 0).multiply(new Matrix4().makeRotationX(-azimuth))
}

/** Обшивка под рецептом: панель толщиной 3 мм, верхняя грань — на поверхности. */
function hullStrip(out: PartOutput, ctx: BuildContext, generatrix: Generatrix, azimuthStart: number, azimuthEnd: number): void {
  revolvedPanel(out.surface('paint.grey.dark'), { generatrix, azimuthStart, azimuthEnd, thickness: 0.003, offset: -0.003, lod: ctx.lod })
}

/** Лист под рецептом на плоскости y = 0: x от x0 до x1, z от z0 до z1, толщина 3 мм. */
function deck(out: PartOutput, ctx: BuildContext, x0: number, x1: number, z0: number, z1: number): void {
  const b = out.surface('paint.grey.dark')
  const t = 0.003
  b.withTransform(at(0, -t, 0), () => {
    plate(b, { contour: translateContour(rectContour(x1 - x0, z1 - z0), (x0 + x1) / 2, -(z0 + z1) / 2), thickness: t, lod: ctx.lod })
  })
}

const recipes: Recipe[] = [
  {
    name: 'lathe',
    ru: 'Баллон: образующая outline() и тело вращения lathe()',
    en: 'Bottle: outline() generatrix and lathe() solid of revolution',
    matrix: at(0, 0, 0),
    build(out, ctx) {
      // #region lathe
      // Баллон: образующая (x — вдоль оси, y — радиус) идёт от оси к оси; материал справа по ходу.
      const profile = outline([
        { x: 0, y: 0 },
        { x: 0, y: 0.12, fillet: 0.03 },
        { x: 0.6, y: 0.12, fillet: 0.03 },
        { x: 0.6, y: 0 },
      ])
      lathe(out.surface('metal.aluminium'), profile, { lod: ctx.lod })
      // #endregion
    },
  },
  {
    name: 'plate',
    ru: 'Крышка: плита с отверстиями и карманом, заклёпки по контуру',
    en: 'Cover: plate with holes and a pocket, rivets along the outline',
    matrix: at(1.0, 0, 0),
    build(out, ctx) {
      // #region plate
      // Крышка 300 × 200 × 8 мм: четыре отверстия у углов, карман-облегчение с верхней грани
      // (карманы всегда со стороны y = thickness), по контуру — заклёпки с шагом не больше 30 мм.
      const lod = ctx.lod
      const t = 0.008
      const contour = roundedRectContour(0.3, 0.2, 0.02, lod)
      const hole = circleContour(0.0045, lod)
      plate(out.surface('metal.aluminium'), {
        contour,
        holes: gridPoints(2, 2, 0.24, 0.14).map(([x, y]) => translateContour(hole, x, y)),
        pockets: [{ contour: roundedRectContour(0.2, 0.12, 0.01, lod), depth: 0.004, floorRadius: 0.002 }],
        thickness: t,
        lod,
      })
      // Точка контура (x, y) лежит в пространстве в (x, ·, −y); у контура против часовой стрелки inset — внутрь.
      const edge = contour.map(([x, y]) => new Vector3(x, t, -y))
      alongEdge(out, HW.domeRivet(3), edge, { pitch: 0.03, inset: 0.009, closed: true })
      // #endregion
    },
  },
  {
    name: 'hullPanel',
    ru: 'Лист обшивки на цилиндре с проёмом иллюминатора и рядами заклёпок',
    en: 'Hull skin sheet on a cylinder with a porthole cut-out and rivet rows',
    matrix: onHull(1.5),
    build(out, ctx) {
      // #region hullPanel
      // Лист обшивки 1,2 × 0,8 м на цилиндре R = 1,45 м с проёмом иллюминатора. Ось цилиндра — ось X
      // узла; развёртка: x — вдоль оси, y — длина дуги (на цилиндре y = R·азимут).
      const lod = ctx.lod
      const R = 1.45
      const t = 0.004
      const [cx, cy] = [0.4, 0]
      const surface = bentPlate(out.surface('paint.grey.light'), {
        contour: translateContour(roundedRectContour(1.2, 0.8, 0.04, lod), 0.6, 0),
        holes: [translateContour(circleContour(0.115, lod), cx, cy)],
        radius: R,
        thickness: t,
        lod,
      })
      // Заклёпки по продольным кромкам: кадр на верхней грани листа, +Y — по нормали к ней.
      for (let x = 0.04; x < 1.17; x += 0.04) {
        for (const y of [-0.375, 0.375]) out.instance(HW.domeRivet(4), unrolledToWorld(x, y, surface, t))
      }
      // #endregion
    },
  },
  {
    name: 'porthole',
    ru: 'Обрамление иллюминатора: гнутое кольцо на обшивке, винты и стекло',
    en: 'Porthole surround: bent ring on the skin, screws and glass',
    matrix: onHull(1.5),
    build(out, ctx) {
      // #region porthole
      // Обрамление иллюминатора к листу из предыдущего примера: кольцо — тоже гнутый лист, оно лежит
      // на обшивке (offset = её толщина) и повторяет её кривизну; винты — на верхней грани кольца.
      const lod = ctx.lod
      const R = 1.45
      const t = 0.004
      const ringT = 0.012
      const [cx, cy] = [0.4, 0]
      const ring = bentPlate(out.surface('metal.aluminium'), {
        contour: translateContour(circleContour(0.16, lod), cx, cy),
        holes: [translateContour(circleContour(0.108, lod), cx, cy)],
        radius: R,
        thickness: ringT,
        offset: t,
        lod,
      })
      for (const [x, y] of boltCircle(12, 0.134, Math.PI / 12)) {
        out.instance(HW.capScrew('M5'), unrolledToWorld(cx + x, cy + y, ring, t + ringT))
      }
      // Стекло — плоский диск в проёме обшивки; cylinder строится вдоль X, поворот переводит X в +Y.
      const glassFrame = unrolledToWorld(cx, cy, ring, -0.004).multiply(new Matrix4().makeRotationZ(Math.PI / 2))
      const glass = out.surface('glass.porthole')
      glass.withTransform(glassFrame, () => cylinder(glass, { radius: 0.112, length: 0.008, lod }))
      // #endregion
    },
  },
  {
    name: 'radiator',
    ru: 'Панель радиатора на конической части корпуса',
    en: 'Radiator panel on a conical hull section',
    matrix: onHull(0),
    build(out, ctx) {
      // #region radiator
      // Панель радиатора на конической части корпуса: образующая от R = 1,45 м до R = 2,0 м на 1,2 м.
      revolvedPanel(out.surface('paint.white'), {
        generatrix: [
          [3.0, 1.45],
          [4.2, 2.0],
        ],
        azimuthStart: -0.4,
        azimuthEnd: 0.4,
        thickness: 0.01,
        offset: 0.004,
        lod: ctx.lod,
      })
      // #endregion
      hullStrip(
        out,
        ctx,
        [
          [2.9, 1.45 - 0.1 * (0.55 / 1.2)],
          [4.3, 2.0 + 0.1 * (0.55 / 1.2)],
        ],
        -0.5,
        0.5,
      )
    },
  },
  {
    name: 'blanket',
    ru: 'Мат ЭВТИ на цилиндре поверх трубки',
    en: 'Thermal blanket on a cylinder over a pipe',
    matrix: onHull(2.6),
    build(out, ctx) {
      // #region blanket
      // Мат ЭВТИ на цилиндре R = 1,45 м: x от 2,0 до 3,2 м, азимут ±0,5 рад; под ним — трубка Ø32 мм.
      const R = 1.45
      blanketPanel(out.surface('blanket.green'), {
        radius: R,
        xStart: 2.0,
        xEnd: 3.2,
        azimuthStart: -0.5,
        azimuthEnd: 0.5,
        rng: ctx.rng(1),
        lod: ctx.lod,
        underlay: (_x, azimuth) => {
          const d = ((azimuth - 0.25) * R) / 0.022
          return 0.016 * Math.exp(-d * d)
        },
      })
      // На конусе или произвольной поверхности вращения — generatrix вместо radius.
      // #endregion
      hullStrip(
        out,
        ctx,
        [
          [1.9, HULL],
          [3.3, HULL],
        ],
        -0.6,
        0.6,
      )
    },
  },
  {
    name: 'pipeRun',
    ru: 'Трубка Ø12 мм с гибами на хомутах с подкладкой',
    en: 'Ø12 mm tube with bends on cushioned P-clamps',
    matrix: at(6.2, 0, -0.25),
    build(out, ctx) {
      // #region pipeRun
      // Трубка Ø12 мм по плоскости y = 0 на хомутах с подкладкой: ось трубки — на высоте оси хомута.
      const lod = ctx.lod
      const D = 12 // мм: типоразмер хомута — наружный диаметр трубки
      const clamp = pClampDims(D)
      const h = clamp.axisHeight
      // Гибы скругляются заранее, чтобы кадры хомутов шли по настоящей оси трубки.
      const axis = filletPath([new Vector3(0, h, 0), new Vector3(0.8, h, 0), new Vector3(0.8, h, 0.5)], 0.05, lod)
      tube(out.surface('metal.steel'), axis, clamp.tube / 2, { lod, creaseAngle: Math.PI })
      // Кадры на оси: +X — по касательной, +Y — от поверхности; начало хомута — на поверхности под осью.
      const down = new Matrix4().makeTranslation(0, -h, 0)
      for (const f of framesAlong(axis, 0.3, { up: new Vector3(0, 1, 0), margin: 0.06 })) placePClamp(out, f.multiply(down), D)
      // #endregion
      deck(out, ctx, -0.1, 0.9, -0.1, 0.6)
    },
  },
  {
    name: 'cableBundle',
    ru: 'Жгут из семи жил со свивкой и бандажами',
    en: 'Seven-wire twisted harness with lacing bands',
    matrix: at(7.3, 0, -0.05),
    build(out, ctx) {
      // #region cableBundle
      // Жгут из семи жил со свивкой и бандажами (бандажи — отдельным материалом, точно по жгуту).
      const points = [new Vector3(0, 0.03, 0), new Vector3(0.5, 0.06, 0.15), new Vector3(1.0, 0.03, 0.15)]
      const radii = [0.003, 0.003, 0.003, 0.0025, 0.0025, 0.002, 0.002]
      const bundle = cableBundle(out.surface('polymer.cable.black'), points, radii, {
        twist: 1.5,
        ties: { spacing: 0.2, builder: out.surface('polymer.white') },
        lod: ctx.lod,
      })
      // bundle.axis — ось жгута, bundle.radius — его радиус: по ним ставятся хомуты и стяжки-прототипы.
      // #endregion
    },
  },
  {
    name: 'cableTies',
    ru: 'Жгут Ø16 мм со стяжками-прототипами',
    en: 'Ø16 mm harness with cable tie prototypes',
    matrix: at(7.3, 0, -0.45),
    build(out, ctx) {
      // #region cableTies
      // Стяжки-прототипы (с замком) на жгуте Ø16 мм: прототип стоит на оси жгута, +X — вдоль неё, как
      // кадры framesAlong. Семь одинаковых жил с зазором 4 % радиуса (касающиеся жилы дали бы общие
      // рёбра сеток) подобраны так, что диаметр жгута равен типоразмеру стяжки: 2·(3r + 0,04r) = 16 мм.
      const r = 0.016 / 6.08
      const axis = [new Vector3(0, 0.03, 0), new Vector3(1.0, 0.03, 0)]
      const bundle = cableBundle(out.surface('polymer.cable.white'), axis, new Array<number>(7).fill(r), { gap: 0.04 * r, lod: ctx.lod })
      for (const f of framesAlong(bundle.axis, 0.2, { up: new Vector3(0, 1, 0), margin: 0.1 })) out.instance(HW.tie(16), f)
      // #endregion
    },
  },
  {
    name: 'flange',
    ru: 'Фланец на двенадцати шпильках M8: шайба, гровер, гайка',
    en: 'Flange on twelve M8 studs: washer, spring washer, nut',
    matrix: at(8.85, 0, 0),
    build(out, ctx) {
      // #region flange
      // Фланец Ø300 мм на 12 шпильках M8: на каждой — шайба, гровер и гайка.
      const { boltFrames } = flange(out.surface('metal.aluminium'), {
        innerRadius: 0.09,
        outerRadius: 0.15,
        thickness: 0.012,
        bolts: { count: 12, circleRadius: 0.12, holeRadius: 0.0045 },
        lod: ctx.lod,
      })
      for (const f of boltFrames) placeStack(out, f, [HW.washer('M8'), HW.springWasher('M8'), HW.nut('M8')])
      // #endregion
    },
  },
  {
    name: 'bracket',
    ru: 'Гнутый уголок с винтами в отверстиях',
    en: 'Bent angle bracket with screws in the holes',
    matrix: at(9.3, 0, 0),
    build(out, ctx) {
      // #region bracket
      // Уголок 50 × 70 × 60 мм из листа 3 мм: два отверстия в полке A, одно в полке B, в каждом винт M6.
      const { holeFrames } = bracketL(out.surface('metal.aluminium'), {
        width: 0.05,
        legA: 0.07,
        legB: 0.06,
        thickness: 0.003,
        bendRadius: 0.004,
        holes: { radius: 0.0033, a: 2, b: 1 },
        lod: ctx.lod,
      })
      for (const f of holeFrames) out.instance(HW.capScrew('M6'), f)
      // #endregion
    },
  },
  {
    name: 'truss',
    ru: 'Ферма треугольного сечения, решётка Уоррена',
    en: 'Triangular Warren truss',
    matrix: at(9.7, 0, 0),
    build(out, ctx) {
      // #region truss
      // Ферма 2 м треугольного сечения, решётка Уоррена: пояса Ø24 мм, раскосы Ø16 мм, узловые шары.
      const truss = trussBeam(out.surface('metal.aluminium'), {
        length: 2,
        width: 0.3,
        height: 0.26,
        bays: 6,
        chordRadius: 0.012,
        braceRadius: 0.008,
        pattern: 'warren',
        section: 'triangle',
        lod: ctx.lod,
      })
      // truss.nodes, truss.chords, truss.members — для крепления соседних деталей.
      // #endregion
    },
  },
  {
    name: 'handrail',
    ru: 'Поручень с изломом и отрезками захвата',
    en: 'Handrail with a bend and grab segments',
    matrix: at(12.1, 0, -0.15),
    build(out, ctx) {
      // #region handrail
      // Поручень по плоскости y = 0 с изломом; отрезки захвата отдаются системе выхода в космос.
      const rail = handrail(out.surface('paint.white'), {
        points: [new Vector3(0, 0, 0), new Vector3(0.9, 0, 0), new Vector3(1.3, 0, 0.3)],
        lod: ctx.lod,
      })
      for (const g of rail.grab) out.grab(g)
      // #endregion
      deck(out, ctx, -0.1, 1.4, -0.1, 0.4)
    },
  },
  {
    name: 'hullHandrail',
    ru: 'Поручень на корпусе: перевод отрезков захвата в систему узла',
    en: 'Handrail on the hull: grab segments mapped to the mount frame',
    matrix: onHull(14.0 - 4.2, Math.PI / 6),
    build(out, ctx) {
      // #region hullHandrail
      // Поручень вдоль образующей корпуса R = 1,45 м на азимуте 30°, x = 4,2 м. Генераторы путей
      // возвращают координаты без преобразования построителя — отрезки захвата переводятся вручную.
      const m = surfaceFrame(4.2, 30, 1.45)
      const b = out.surface('paint.white')
      let rail: HandrailResult | undefined
      b.withTransform(m, () => {
        rail = handrail(b, { points: [new Vector3(-0.3, 0, 0), new Vector3(0.3, 0, 0)], lod: ctx.lod })
      })
      const p = new Vector3()
      for (const g of rail!.grab) {
        const a = p.set(...g.a).applyMatrix4(m).toArray()
        out.grab({ a, b: p.set(...g.b).applyMatrix4(m).toArray(), radius: g.radius })
      }
      // #endregion
      hullStrip(
        out,
        ctx,
        [
          [3.75, HULL],
          [4.65, HULL],
        ],
        Math.PI / 6 - 0.25,
        Math.PI / 6 + 0.25,
      )
    },
  },
]

/** Узлы рецептов — дочерние к узлу группы demo.recipes. */
export const mounts: MountDef[] = recipes.map((r) => ({ id: `${GROUP}.${r.name}`, parent: GROUP, matrix: r.matrix, joint: { kind: 'fixed' } }))

/** Рецепты из docs/kit.md как детали витрины (demo.recipes). */
export const parts: PartDef[] = recipes.map((r) => ({
  id: `${GROUP}.${r.name}`,
  name: { ru: r.ru, en: r.en },
  sources: [],
  confidence: 'D',
  fidelity: 'typical',
  mount: `${GROUP}.${r.name}`,
  build: r.build,
}))
