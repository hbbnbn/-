/**
 * Витрина набора моделирования: образцы для осмотра в режиме просмотра деталей
 * (`?craft=kitdemo&sky=studio&only=demo.shell&fit=1`). В основную сцену не попадает.
 *
 * Группа «оболочки» (src/kit/shell.ts): тела вращения (усечённый конус, баллон, рефлектор антенны,
 * сопло), панель по поверхности вращения (радиатор на участке корпуса Ø2,9 м), гнутый лист обшивки
 * с проёмом иллюминатора, кольцом отверстий и вырезом, маты ЭВТИ на цилиндре Ø2,0 м и на конусе.
 * Образцы стоят вдоль +X с промежутками, в полосе |z| < 1 м; участки корпуса опущены на свой радиус,
 * чтобы лежали у оси X, а не висели в двух метрах над ней.
 */

import { Matrix4, Quaternion, Vector3 } from 'three'
import { bendMesh } from '../../kit/deform'
import { lathe } from '../../kit/lathe'
import { boltCircle, circleContour, roundedRectContour, translateContour } from '../../kit/contour'
import { buildMesh } from '../../kit/mesh'
import { cylinder, hollowCylinder, roundedBox } from '../../kit/primitives'
import { outline } from '../../kit/profile'
import {
  type Generatrix,
  type UnrolledSurface,
  bentPlate,
  blanketPanel,
  capsule,
  curveVertices,
  dish,
  frustum,
  nozzle,
  revolvedPanel,
  unrolledToWorld,
} from '../../kit/shell'
import type { PartDef } from '../part'

const MOUNT = 'demo.shell'

/** Начала образцов по оси X, м. */
const X = {
  frustum: 0,
  ogive: 0.85,
  capsule: 2.0,
  dish: 3.6,
  nozzle: 4.4,
  radiator: 5.25,
  hullPanel: 6.9,
  blanketCylinder: 8.55,
  blanketCone: 10.05,
} as const

/** Поворот, переводящий +X в направление dir. */
function axisTo(dir: readonly [number, number, number]): Matrix4 {
  const d = new Vector3(...dir).normalize()
  return new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), d))
}

function at(x: number, y: number, z: number): Matrix4 {
  return new Matrix4().makeTranslation(x, y, z)
}

/** Поворот +X → +Y: тела вращения вдоль оси детали ставятся вдоль нормали поверхности. */
const X_TO_Y = new Matrix4().makeRotationZ(Math.PI / 2)

function sample(name: string, ru: string, en: string, build: PartDef['build']): PartDef {
  return {
    id: `demo.shell.${name}`,
    name: { ru, en },
    sources: [],
    confidence: 'D',
    fidelity: 'typical',
    mount: MOUNT,
    build,
  }
}

/** Образцы витрины оболочек вращения, гнутых листов и матов ЭВТИ (demo.shell). */
export const parts: PartDef[] = [
  sample('frustum', 'Переходник: усечённый конус', 'Adapter: truncated cone', (out, ctx) => {
    const b = out.surface('paint.white')
    b.withTransform(at(X.frustum, 0, 0), () => {
      frustum(b, { radiusStart: 0.3, radiusEnd: 0.18, length: 0.5, bevel: 0.008, lod: ctx.lod })
    })
  }),

  sample('ogive', 'Обтекатель: касательная оживала', 'Fairing: tangent ogive', (out, ctx) => {
    // Оживала основанием Ø0,5 м и длиной 0,6 м по curveVertices, с цилиндрической юбкой 0,12 м.
    const R = 0.25
    const L = 0.6
    const rho = (R * R + L * L) / (2 * R)
    const nose = curveVertices((x) => [x, Math.sqrt(Math.max(0, rho * rho - (L - x) ** 2)) + R - rho], 0, L, { lod: ctx.lod, smoothEnd: true })
    nose[0] = { x: 0, y: 0 }
    const b = out.surface('composite.terracotta')
    b.withTransform(at(X.ogive, 0, 0), () => {
      lathe(b, outline([...nose, { x: L + 0.12, y: R, fillet: 0.006 }, { x: L + 0.12, y: 0 }], { lod: ctx.lod }), { lod: ctx.lod })
    })
  }),

  sample('capsule', 'Газовый баллон на хомутах', 'Gas bottle with strap bands', (out, ctx) => {
    const r = 0.2
    const b = out.surface('paint.grey.light')
    b.withTransform(at(X.capsule, 0, 0), () => {
      capsule(b, { radius: r, length: 0.95, lod: ctx.lod })
    })
    // Горловина с вентилем.
    const m = out.surface('metal.steel')
    m.withTransform(at(X.capsule + 0.95 - 0.004, 0, 0), () => {
      frustum(m, { radiusStart: 0.032, radiusEnd: 0.026, length: 0.04, bevel: 0.003, lod: ctx.lod })
    })
    // Хомуты: плоская полоса 30 × 1,5 мм, согнутая по баллону (bendMesh), с разрывом под замок внизу.
    const t = 0.0015
    const strap = bendMesh(
      buildMesh((s) =>
        s.withTransform(at(0, t / 2, 0), () => roundedBox(s, { size: [0.03, t, 2 * Math.PI * r * 0.94], radius: 0.0006, lod: ctx.lod })),
      ),
      { radius: r, lod: ctx.lod },
    )
    const a = out.surface('metal.aluminium')
    for (const x of [0.3, 0.65]) a.append(strap, at(X.capsule + x, 0, 0))
  }),

  sample('dish', 'Рефлектор антенны', 'Antenna reflector', (out, ctx) => {
    // Ø0,8 м, глубина 0,12 м (фокус 0,333 м); раскрыв смотрит вверх, под углом к зрителю.
    const frame = at(X.dish, 0, 0).multiply(axisTo([-0.3, 0.7, 0.65]))
    const b = out.surface('paint.white')
    b.withTransform(frame, () => {
      dish(b, { radius: 0.4, depth: 0.12, thickness: 0.004, lod: ctx.lod })
      // Облучатель в фокусе на трёх растяжках.
      const f = 0.4 ** 2 / (4 * 0.12)
      b.withTransform(at(f - 0.03, 0, 0), () => frustum(b, { radiusStart: 0.02, radiusEnd: 0.035, length: 0.05, bevel: 0.002, lod: ctx.lod }))
    })
    const m = out.surface('metal.aluminium.matte')
    m.withTransform(frame, () => {
      // Ступица на тыльной стороне.
      m.withTransform(at(-0.004, 0, 0).multiply(new Matrix4().makeRotationY(Math.PI)), () =>
        frustum(m, { radiusStart: 0.07, radiusEnd: 0.045, length: 0.07, bevel: 0.004, lod: ctx.lod }),
      )
      const f = 0.4 ** 2 / (4 * 0.12)
      for (let k = 0; k < 3; k++) {
        const az = (k / 3) * Math.PI * 2
        const r = 0.36
        const foot = new Vector3((r * r) / (4 * f), r * Math.cos(az), r * Math.sin(az))
        const tip = new Vector3(f - 0.03, 0.022 * Math.cos(az), 0.022 * Math.sin(az))
        const dir = tip.clone().sub(foot)
        const len = dir.length()
        m.withTransform(at(foot.x, foot.y, foot.z).multiply(axisTo([dir.x, dir.y, dir.z])), () =>
          cylinder(m, { radius: 0.004, length: len, lod: ctx.lod }),
        )
      }
    })
  }),

  sample('nozzle', 'Сопло двигателя', 'Engine nozzle', (out, ctx) => {
    // Горло Ø80 мм, срез Ø400 мм; срез повёрнут вверх, к свету и к зрителю, чтобы раструб был виден изнутри.
    const frame = at(X.nozzle, -0.1, -0.1).multiply(axisTo([-0.1, 0.65, 0.75]))
    const b = out.surface('metal.nozzle')
    b.withTransform(frame, () => {
      nozzle(b, { throatRadius: 0.04, exitRadius: 0.2, length: 0.35, thickness: 0.003, lod: ctx.lod })
    })
    // Фланец на входе.
    const m = out.surface('metal.steel')
    m.withTransform(frame, () => {
      const xIn = -1.5 * 0.04 * Math.sin(Math.PI / 6)
      m.withTransform(at(xIn - 0.012, 0, 0), () =>
        hollowCylinder(m, { outerRadius: 0.095, innerRadius: 0.05, length: 0.012, bevel: 0.0015, lod: ctx.lod }),
      )
    })
  }),

  sample('radiator', 'Радиатор на корпусе Ø2,9 м', 'Radiator panel on a Ø2.9 m hull', (out, ctx) => {
    const R = 1.45
    const hull: Generatrix = [
      [0, R],
      [1.3, R],
    ]
    const panel: Generatrix = [
      [0.1, R],
      [1.2, R],
    ]
    const frame = at(X.radiator, -R, 0)
    const h = out.surface('metal.aluminium.matte')
    h.withTransform(frame, () => {
      // Участок обшивки: толщина внутрь, наружная поверхность — на радиусе корпуса.
      revolvedPanel(h, { generatrix: hull, azimuthStart: -0.42, azimuthEnd: 0.42, thickness: 0.003, offset: -0.003, lod: ctx.lod })
    })
    const w = out.surface('paint.white')
    w.withTransform(frame, () => {
      // Панель радиатора на стойках 25 мм и трубки теплоносителя поверх неё.
      revolvedPanel(w, { generatrix: panel, azimuthStart: -0.34, azimuthEnd: 0.34, thickness: 0.004, offset: 0.025, lod: ctx.lod })
      for (let k = -4; k <= 4; k++) {
        const az = k * 0.075
        const half = 0.006 / (R + 0.029)
        revolvedPanel(w, {
          generatrix: [
            [0.13, R],
            [1.17, R],
          ],
          azimuthStart: az - half,
          azimuthEnd: az + half,
          thickness: 0.005,
          offset: 0.029,
          bevel: 0.0025,
          lod: ctx.lod,
        })
      }
    })
    // Стойки.
    const m = out.surface('metal.aluminium')
    for (const x of [0.2, 0.65, 1.1]) {
      for (const az of [-0.3, 0, 0.3]) {
        const pos = unrolledToWorld(x, az * R, { radius: R }, 0)
        m.withTransform(frame.clone().multiply(pos).multiply(X_TO_Y), () =>
          cylinder(m, { radius: 0.008, length: 0.025, bevel: 0.001, lod: ctx.lod }),
        )
      }
    }
  }),

  sample('hullPanel', 'Панель обшивки с иллюминатором', 'Hull skin panel with a porthole', (out, ctx) => {
    const R = 1.45
    const lod = ctx.lod
    const t = 0.004
    // Развёртка: x вдоль оси, y — по дуге; лист 1,2 × 0,8 м.
    const centre: [number, number] = [0.38, 0]
    const portR = 0.115
    const boltRing = translateContour(boltCircle(16, 0.168, Math.PI / 16), centre[0], centre[1])
    const boltHole = circleContour(0.0055, lod)
    const holes = [
      translateContour(circleContour(portR, lod), centre[0], centre[1]),
      ...boltRing.map(([x, y]) => translateContour(boltHole, x, y)),
      // Вырез 0,28 × 0,32 м под люк приборного отсека.
      translateContour(roundedRectContour(0.28, 0.32, 0.02, lod), 0.88, 0),
    ]
    const frame = at(X.hullPanel, -R, 0)
    const b = out.surface('paint.grey.light')
    let surface: UnrolledSurface = { radius: R }
    b.withTransform(frame, () => {
      surface = bentPlate(b, { contour: translateContour(roundedRectContour(1.2, 0.8, 0.04, lod), 0.6, 0), holes, radius: R, thickness: t, lod })
    })
    // Рама и стекло иллюминатора — по системе отсчёта в центре проёма на верхней грани.
    const port = frame.clone().multiply(unrolledToWorld(centre[0], centre[1], surface, t)).multiply(X_TO_Y)
    const m = out.surface('metal.aluminium')
    m.withTransform(port, () => {
      // Рама опущена на 10 мм: лист изогнут, и края плоской рамы иначе повисли бы над ним.
      m.withTransform(at(-0.01, 0, 0), () => hollowCylinder(m, { outerRadius: 0.15, innerRadius: 0.108, length: 0.022, bevel: 0.002, lod }))
    })
    const g = out.surface('glass.porthole')
    g.withTransform(port, () => {
      g.withTransform(at(-0.004, 0, 0), () => cylinder(g, { radius: 0.109, length: 0.008, lod }))
    })
    // Болты в каждом втором отверстии кольца: стержень сквозь лист и головка на верхней грани.
    if (ctx.detail(0.012)) {
      const s = out.surface('metal.steel')
      boltRing.forEach(([x, y], k) => {
        if (k % 2 === 1) return
        const pose = frame.clone().multiply(unrolledToWorld(x, y, surface, t)).multiply(X_TO_Y)
        s.withTransform(pose, () => {
          s.withTransform(at(-0.012, 0, 0), () => cylinder(s, { radius: 0.0045, length: 0.012, lod }))
          frustum(s, { radiusStart: 0.0085, radiusEnd: 0.0075, length: 0.004, bevel: 0.0008, lod })
        })
      })
    }
  }),

  sample('blanketCylinder', 'Мат ЭВТИ на цилиндре Ø2,0 м', 'Thermal blanket on a Ø2.0 m cylinder', (out, ctx) => {
    const R = 1.0
    const frame = at(X.blanketCylinder, -R, 0)
    const h = out.surface('paint.grey.dark')
    h.withTransform(frame, () => {
      revolvedPanel(h, {
        generatrix: [
          [-0.1, R],
          [1.1, R],
        ],
        azimuthStart: -0.62,
        azimuthEnd: 0.62,
        thickness: 0.003,
        offset: -0.003,
        lod: ctx.lod,
      })
    })
    const b = out.surface('blanket.green')
    b.withTransform(frame, () => {
      blanketPanel(b, {
        radius: R,
        xStart: 0,
        xEnd: 1.0,
        azimuthStart: -0.5,
        azimuthEnd: 0.5,
        rng: ctx.rng(),
        lod: ctx.lod,
        // Под матом вдоль корпуса проходит трубопровод Ø25 мм.
        underlay: (_x, az) => 0.016 * Math.exp(-((((az - 0.27) * R) / 0.022) ** 2)),
      })
    })
  }),

  sample('blanketCone', 'Мат ЭВТИ на конусе', 'Thermal blanket on a cone', (out, ctx) => {
    // Конус от Ø3,0 до Ø1,9 м (переход между отсеками), мат — на средней части.
    const cone: Generatrix = [
      [-0.1, 1.5],
      [1.0, 0.95],
    ]
    const frame = at(X.blanketCone, -1.5, 0)
    const h = out.surface('paint.grey.dark')
    h.withTransform(frame, () => {
      revolvedPanel(h, { generatrix: cone, azimuthStart: -0.5, azimuthEnd: 0.5, thickness: 0.003, offset: -0.003, lod: ctx.lod })
    })
    const b = out.surface('blanket.grey')
    b.withTransform(frame, () => {
      blanketPanel(b, { generatrix: cone, xStart: 0, xEnd: 0.9, azimuthStart: -0.4, azimuthEnd: 0.4, rng: ctx.rng(), lod: ctx.lod })
    })
  }),
]
