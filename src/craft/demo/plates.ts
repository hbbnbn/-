/**
 * Витрина набора моделирования: группа «плоские детали и профили» (src/kit/plate.ts).
 * Осмотр: `?craft=kitdemo&sky=studio&only=demo.plates&fit=1` или отдельный образец `only=demo.plates.flange`.
 *
 * Ближний к началу ряд (z = −0,8): плита с отверстиями и карманом, фланец, перфорированная полоса,
 * гофролист, вафельная и изосеточная панели. Дальний ряд (z = +0,3): отрезки профилей по 0,3 м,
 * вытянутые вдоль +Z (торцы с сечением смотрят на камеру витрины), гнутый уголок и омега-кронштейн.
 * Всё лежит на плоскости y = 0.
 */

import { Matrix4 } from 'three'
import { arcContour, circleContour, roundedRectContour, slotContour, translateContour } from '../../kit/contour'
import type { Profile } from '../../kit/profile'
import {
  angleProfile,
  bentSheet,
  bracketL,
  channelProfile,
  corrugatedSheet,
  extrude,
  flange,
  hatProfile,
  iBeamProfile,
  perforatedStrip,
  plate,
  rectTubeProfile,
  ribbedPanel,
  teeProfile,
  zProfile,
} from '../../kit/plate'
import type { Lod } from '../../kit/tess'
import type { MaterialId } from '../../materials/ids'
import type { PartDef } from '../part'

const MOUNT = 'demo.plates'

const ROW = { near: -0.8, far: 0.3 } as const

function at(x: number, y: number, z: number): Matrix4 {
  return new Matrix4().makeTranslation(x, y, z)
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

/** Отрезок профиля длиной 0,3 м вдоль +Z от z = ROW.far; сечение (x, y) ложится в мировые (x, y). */
function profileSample(name: string, ru: string, en: string, x: number, material: MaterialId, make: (lod: Lod) => Profile): PartDef {
  return sample(name, ru, en, (out, ctx) => {
    const b = out.surface(material)
    const m = at(x, 0, ROW.far).multiply(new Matrix4().makeRotationY(-Math.PI / 2))
    b.withTransform(m, () => extrude(b, make(ctx.lod), 0.3))
  })
}

/** Образцы витрины плит, фланцев, листовых деталей и профилей (demo.plates). */
export const parts: PartDef[] = [
  sample('plate', 'Плита 300×200×8 мм: отверстия, паз, дуговой паз, карман, скруглённые кромки', 'Plate 300×200×8 mm: holes, slot, arc slot, pocket, rounded edges', (out, ctx) => {
    const b = out.surface('metal.aluminium.matte')
    const lod = ctx.lod
    b.withTransform(at(0.15, 0, ROW.near), () => {
      plate(b, {
        contour: roundedRectContour(0.3, 0.2, 0.02, lod),
        holes: [
          translateContour(circleContour(0.012, lod), -0.11, -0.065),
          translateContour(circleContour(0.012, lod), -0.11, 0.065),
          translateContour(slotContour(0.07, 0.016, lod), 0.075, -0.065),
          arcContour({ innerRadius: 0.035, outerRadius: 0.05, startAngle: Math.PI / 6, endAngle: (5 * Math.PI) / 6, roundEnds: true, lod }).map(([px, py]) => [px + 0.06, py - 0.005] as [number, number]),
        ],
        pockets: [{ contour: translateContour(roundedRectContour(0.09, 0.07, 0.012, lod), -0.04, 0.0), depth: 0.004, floorRadius: 0.003 }],
        thickness: 0.008,
        bevel: 0.0015,
        lod,
      })
    })
  }),

  sample('flange', 'Фланец Ø300/Ø180 мм, 12 болтовых отверстий', 'Ø300/Ø180 mm flange, 12 bolt holes', (out, ctx) => {
    const b = out.surface('paint.grey.light')
    b.withTransform(at(0.6, 0, ROW.near), () => {
      flange(b, { innerRadius: 0.09, outerRadius: 0.15, thickness: 0.012, bolts: { count: 12, circleRadius: 0.12, holeRadius: 0.0065 }, bevel: 0.001, lod: ctx.lod })
    })
  }),

  sample('perforated', 'Перфорированная полоса 600×60×3 мм', 'Perforated strip 600×60×3 mm', (out, ctx) => {
    const b = out.surface('metal.aluminium.matte')
    b.withTransform(at(1.15, 0, ROW.near), () => {
      perforatedStrip(b, { length: 0.6, width: 0.06, thickness: 0.003, holeRadius: 0.016, pitch: 0.05, cornerRadius: 0.03, lod: ctx.lod })
    })
  }),

  sample('corrugated', 'Гофролист 400×300 мм, шаг 50, глубина 12', 'Corrugated sheet 400×300 mm, 50 pitch, 12 deep', (out, ctx) => {
    const b = out.surface('metal.aluminium.matte')
    b.withTransform(at(1.75, 0, ROW.near), () => {
      corrugatedSheet(b, { width: 0.4, length: 0.3, pitch: 0.05, depth: 0.012, thickness: 0.0008, lod: ctx.lod })
    })
  }),

  sample('waffle', 'Вафельная панель 500×350 мм: полотно 2 мм, рёбра 3×12 мм', 'Waffle panel 500×350 mm: 2 mm skin, 3×12 mm ribs', (out, ctx) => {
    const b = out.surface('paint.green')
    b.withTransform(at(2.3, 0, ROW.near), () => {
      ribbedPanel(b, { length: 0.5, width: 0.35, skin: 0.002, ribHeight: 0.012, ribThickness: 0.003, pitchX: 0.085, edgeWidth: 0.008, lod: ctx.lod })
    })
  }),

  sample('isogrid', 'Изосеточная панель 500×350 мм', 'Isogrid panel 500×350 mm', (out, ctx) => {
    const b = out.surface('metal.aluminium.matte')
    b.withTransform(at(2.9, 0, ROW.near), () => {
      ribbedPanel(b, { length: 0.5, width: 0.35, skin: 0.002, ribHeight: 0.012, ribThickness: 0.003, pitchX: 0.075, pattern: 'isogrid', edgeWidth: 0.008, lod: ctx.lod })
    })
  }),

  profileSample('profileAngle', 'Уголок 40×40×4 мм', 'Angle 40×40×4 mm', 0, 'metal.aluminium.matte', (lod) => angleProfile({ width: 0.04, height: 0.04, thickness: 0.004, lod })),
  profileSample('profileChannel', 'Швеллер 60×30×4 мм', 'Channel 60×30×4 mm', 0.14, 'metal.aluminium.matte', (lod) =>
    channelProfile({ width: 0.03, height: 0.06, thickness: 0.004, lod }),
  ),
  profileSample('profileTee', 'Тавр 50×40×4 мм', 'Tee 50×40×4 mm', 0.27, 'metal.aluminium.matte', (lod) => teeProfile({ width: 0.05, height: 0.04, thickness: 0.004, lod })),
  profileSample('profileI', 'Двутавр 80×50 мм', 'I-beam 80×50 mm', 0.4, 'metal.aluminium.matte', (lod) =>
    iBeamProfile({ width: 0.05, height: 0.08, flangeThickness: 0.005, webThickness: 0.004, lod }),
  ),
  profileSample('profileZ', 'Зетовый профиль 60×30×3 мм', 'Z-section 60×30×3 mm', 0.55, 'metal.aluminium.matte', (lod) => zProfile({ width: 0.03, height: 0.06, thickness: 0.003, lod })),
  profileSample('profileHat', 'Омега-профиль (шляпный стрингер) из листа 1,5 мм', 'Hat stringer formed from 1.5 mm sheet', 0.7, 'metal.aluminium.matte', (lod) =>
    hatProfile({ width: 0.08, height: 0.03, topWidth: 0.025, flange: 0.015, thickness: 0.0015, lod }),
  ),
  profileSample('profileRectTube', 'Труба прямоугольная 40×30×3 мм', 'Rectangular tube 40×30×3 mm', 0.86, 'metal.aluminium.matte', (lod) =>
    rectTubeProfile({ width: 0.04, height: 0.03, thickness: 0.003, lod }),
  ),
  profileSample('formedChannel', 'Гнутый швеллер 60×30×2 мм', 'Formed channel 60×30×2 mm', 0.98, 'metal.aluminium.matte', (lod) =>
    channelProfile({ width: 0.03, height: 0.06, thickness: 0.002, formed: true, lod }),
  ),

  sample('bracket', 'Уголок-кронштейн из листа 3 мм с отверстиями', 'Bent sheet L-bracket, 3 mm, with holes', (out, ctx) => {
    const b = out.surface('metal.anodized.gold')
    b.withTransform(at(1.2, 0, ROW.far + 0.1), () => {
      bracketL(b, { width: 0.05, legA: 0.07, legB: 0.06, thickness: 0.003, bendRadius: 0.004, holes: { radius: 0.0035, a: 2, b: 1 }, lod: ctx.lod })
    })
  }),

  sample('omegaBracket', 'Омега-кронштейн из листа 2 мм: четыре гиба, отверстия', 'Omega bracket from 2 mm sheet: four bends, holes', (out, ctx) => {
    const b = out.surface('metal.aluminium.matte')
    const t = 0.002
    const r = 0.003
    const flats = [0.03, 0.035, 0.05, 0.035, 0.03]
    // Длина зоны гиба по развёртке — по средней линии листа.
    const bend = ((r + t / 2) * Math.PI) / 2
    const total = flats.reduce((sum, f) => sum + f, 0) + 4 * bend
    b.withTransform(at(1.4, 0, ROW.far + 0.1), () => {
      bentSheet(b, {
        width: 0.04,
        flats,
        bends: [
          { angle: Math.PI / 2, radius: r },
          { angle: -Math.PI / 2, radius: r },
          { angle: -Math.PI / 2, radius: r },
          { angle: Math.PI / 2, radius: r },
        ],
        thickness: t,
        holes: [
          { u: 0.015, w: 0, radius: 0.003 },
          { u: total / 2, w: 0, radius: 0.005 },
          { u: total - 0.015, w: 0, radius: 0.003 },
        ],
        cornerRadius: 0.008,
        lod: ctx.lod,
      })
    })
  }),
]
