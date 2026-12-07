/**
 * Каталог мелкой фурнитуры для экземплярной отрисовки: таблица прототипов с размерами,
 * регистрация в реестре прототипов (src/craft/prototypes.ts) и функции расстановки.
 *
 * Ключи — hw.<семейство>.<вид>.<размер>: hw.bolt.hex.m6, hw.nut.hex.m6, hw.screw.cap.m5,
 * hw.washer.flat.m6, hw.rivet.dome.4, hw.connector.round.rcpt.22, hw.clamp.p.12, hw.hinge.piano.100,
 * hw.tie.strap.10; у штучных вещей размера нет: hw.switch.toggle, hw.lamp.lens. Готовые ключи даёт
 * объект HW, размеры — таблица HARDWARE.
 *
 * Система прототипа: начало на посадочной поверхности, +Y — наружу от неё (исключения — штуцеры
 * на трубке и стяжки на жгуте: ось X вдоль трубки или жгута через начало; см. src/kit/hardware.ts).
 * Один прототип — один материал; вещи из нескольких материалов ставятся функциями place*: разъём
 * с изолятором, контактами и винтами, лампа с линзой, кнопка с толкателем, хомут с подкладкой.
 *
 * registerHardware() вызывается при загрузке модуля и повторно безопасна.
 */
import { Matrix4, Vector3 } from 'three'
import type { Rng } from '../core/random'
import * as K from '../kit/hardware'
import { type MeshBuilder, type MeshData, buildMesh } from '../kit/mesh'
import type { Lod } from '../kit/tess'
import type { MaterialId } from '../materials/ids'
import type { Bilingual, PartOutput } from './part'
import { hasPrototype, registerPrototype } from './prototypes'

const TAU = Math.PI * 2
const SQRT3 = Math.sqrt(3)
const DEG = Math.PI / 180

function mm(v: number): number {
  return v * 1e-3
}

// ---------------------------------------------------------------------------------------------
// Таблица
// ---------------------------------------------------------------------------------------------

/** Семейство прототипа фурнитуры: по нему группируются строки таблицы и витрина. */
export type HardwareFamily =
  | 'bolt'
  | 'nut'
  | 'screw'
  | 'washer'
  | 'fastener'
  | 'rivet'
  | 'connector'
  | 'fitting'
  | 'clamp'
  | 'tie'
  | 'hinge'
  | 'latch'
  | 'handle'
  | 'knob'
  | 'switch'
  | 'button'
  | 'lamp'
  | 'fuse'

/** Габарит [minX, minY, minZ, maxX, maxY, maxZ], м. */
export type Box6 = readonly [number, number, number, number, number, number]

/** Строка таблицы прототипов фурнитуры: ключ, материал, габарит и построитель сетки. */
export interface HardwareSpec {
  /** Ключ прототипа: hw.<семейство>.<вид>.<размер>, см. HW. */
  key: string
  /** Семейство. */
  family: HardwareFamily
  /** Название по-русски и по-английски. */
  name: Bilingual
  /** Материал прототипа (один на сетку). */
  material: MaterialId
  /** Характерный размер — наибольший габарит, м: по нему прототип отсекается на дальних уровнях детализации. */
  size: number
  /** Габарит в системе прототипа на уровне 0, м — вычислен по размерам, без построения сетки. */
  bounds: Box6
  /** Основные размеры, м (имена — как в таблицах src/kit/hardware.ts). */
  dims: Readonly<Record<string, number>>
  /** Высота опорной поверхности для следующей детали стопки (шайба, гровер), м; см. placeStack. */
  stackHeight?: number
  build(lod: Lod): MeshData
}

/** Рояльные петли по длине, мм. */
export const PIANO_HINGE_LENGTHS = [100, 200, 400] as const
/** Длина рояльной петли, мм — элемент PIANO_HINGE_LENGTHS. */
export type PianoHingeLength = (typeof PIANO_HINGE_LENGTHS)[number]
/** Карточные петли по длине, мм. */
export const BUTT_HINGE_LENGTHS = [40, 60] as const
/** Длина карточной петли, мм — элемент BUTT_HINGE_LENGTHS. */
export type ButtHingeLength = (typeof BUTT_HINGE_LENGTHS)[number]
/** Скобы-ручки по пролёту, мм. */
export const U_HANDLE_SPANS = [60, 100, 150, 250] as const
/** Пролёт скобы-ручки, мм — элемент U_HANDLE_SPANS. */
export type UHandleSpan = (typeof U_HANDLE_SPANS)[number]
/** Рифлёные ручки по диаметру, мм. */
export const FLUTED_KNOB_SIZES = [12, 20] as const
/** Диаметр рифлёной ручки, мм — элемент FLUTED_KNOB_SIZES. */
export type FlutedKnobSize = (typeof FLUTED_KNOB_SIZES)[number]
/** Ручки с юбкой по диаметру юбки, мм. */
export const SKIRT_KNOB_SIZES = [30, 40] as const
/** Диаметр юбки ручки, мм — элемент SKIRT_KNOB_SIZES. */
export type SkirtKnobSize = (typeof SKIRT_KNOB_SIZES)[number]

/** Параметры рояльной петли по длине. */
export function pianoHingeOptions(length: PianoHingeLength): K.HingeOptions {
  return { length: mm(length), leafWidth: mm(16), thickness: mm(0.8), knuckleDiameter: mm(3.2) }
}

/** Параметры карточной петли по длине. */
export function buttHingeOptions(length: ButtHingeLength): K.HingeOptions {
  const big = length >= 60
  return {
    length: mm(length),
    leafWidth: mm(big ? 27 : 18),
    thickness: mm(big ? 1.5 : 1.2),
    knuckleDiameter: mm(big ? 6 : 5),
    knuckles: big ? 5 : 3,
    pinHeads: true,
  }
}

/** Скоба-ручка по пролёту: высота и диаметр прутка. */
export function uHandleOptions(span: UHandleSpan): K.UHandleOptions {
  const row: Record<UHandleSpan, readonly [number, number]> = { 60: [25, 6], 100: [32, 8], 150: [38, 10], 250: [45, 12] }
  const [h, d] = row[span]
  return { span: mm(span), height: mm(h), diameter: mm(d) }
}

/** Параметры рифлёной ручки переключателя по диаметру. */
export function flutedKnobOptions(size: FlutedKnobSize): K.KnobOptions {
  return size === 12 ? { diameter: mm(12), height: mm(12) } : { diameter: mm(20), height: mm(15) }
}

/** Параметры ручки с юбкой и риской по диаметру юбки. */
export function skirtKnobOptions(size: SkirtKnobSize): K.KnobOptions {
  return size === 30
    ? { diameter: mm(18), height: mm(16), skirtDiameter: mm(30), skirtHeight: mm(3.5) }
    : { diameter: mm(24), height: mm(20), skirtDiameter: mm(40), skirtHeight: mm(4) }
}

/** Рычажный замок: длина, ширина, высота. */
export const DRAW_LATCH: K.DrawLatchOptions = Object.freeze({ length: mm(60), width: mm(16), height: mm(10) })

const low = (m: K.MetricSize) => m.toLowerCase()

/** Ключи прототипов. */
export const HW = {
  bolt: (m: K.MetricSize) => `hw.bolt.hex.${low(m)}`,
  nut: (m: K.MetricSize) => `hw.nut.hex.${low(m)}`,
  capScrew: (m: K.MetricSize) => `hw.screw.cap.${low(m)}`,
  panScrew: (m: K.MetricSize) => `hw.screw.pan.${low(m)}`,
  cheeseScrew: (m: K.MetricSize) => `hw.screw.cheese.${low(m)}`,
  cskScrew: (m: K.MetricSize) => `hw.screw.csk.${low(m)}`,
  washer: (m: K.MetricSize) => `hw.washer.flat.${low(m)}`,
  springWasher: (m: K.MetricSize) => `hw.washer.spring.${low(m)}`,
  wingNut: (m: K.MetricSize) => `hw.nut.wing.${low(m)}`,
  captiveScrew: (m: K.MetricSize) => `hw.screw.captive.${low(m)}`,
  quarterTurn: (m: K.MetricSize) => `hw.fastener.quarter.${low(m)}`,
  domeRivet: (d: K.RivetSize) => `hw.rivet.dome.${d}`,
  flushRivet: (d: K.RivetSize) => `hw.rivet.flush.${d}`,
  roundReceptacle: (s: K.RoundConnectorSize) => `hw.connector.round.rcpt.${s}`,
  roundInsert: (s: K.RoundConnectorSize) => `hw.connector.round.insert.${s}`,
  roundPlug: (s: K.RoundConnectorSize) => `hw.connector.round.plug.${s}`,
  roundPlugAngled: (s: K.RoundConnectorSize) => `hw.connector.round.plugAngle.${s}`,
  roundCap: (s: K.RoundConnectorSize) => `hw.connector.round.cap.${s}`,
  contact: 'hw.connector.contact',
  rectReceptacle: (n: K.RectConnectorSize) => `hw.connector.rect.rcpt.${n}`,
  rectInsert: (n: K.RectConnectorSize) => `hw.connector.rect.insert.${n}`,
  rectPlug: (n: K.RectConnectorSize) => `hw.connector.rect.plug.${n}`,
  jackpost: 'hw.connector.rect.jackpost',
  jackscrew: 'hw.connector.rect.jackscrew',
  union: (d: K.TubeFittingSize) => `hw.fitting.union.${d}`,
  elbow: (d: K.TubeFittingSize) => `hw.fitting.elbow.${d}`,
  tee: (d: K.TubeFittingSize) => `hw.fitting.tee.${d}`,
  bulkhead: (d: K.TubeFittingSize) => `hw.fitting.bulkhead.${d}`,
  bulkheadCap: (d: K.TubeFittingSize) => `hw.fitting.cap.${d}`,
  pClamp: (d: K.ClampSize) => `hw.clamp.p.${d}`,
  pClampCushion: (d: K.ClampSize) => `hw.clamp.p.cushion.${d}`,
  saddleClamp: (d: K.ClampSize) => `hw.clamp.saddle.${d}`,
  tie: (d: K.BundleSize) => `hw.tie.strap.${d}`,
  lacing: (d: K.BundleSize) => `hw.tie.lacing.${d}`,
  pianoHinge: (l: PianoHingeLength) => `hw.hinge.piano.${l}`,
  buttHinge: (l: ButtHingeLength) => `hw.hinge.butt.${l}`,
  drawLatch: 'hw.latch.draw',
  latchKeeper: 'hw.latch.keeper',
  uHandle: (s: UHandleSpan) => `hw.handle.u.${s}`,
  flutedKnob: (d: FlutedKnobSize) => `hw.knob.fluted.${d}`,
  skirtKnob: (d: SkirtKnobSize) => `hw.knob.skirt.${d}`,
  toggleSwitch: 'hw.switch.toggle',
  toggleGuard: 'hw.switch.toggle.guard',
  buttonBezel: 'hw.button.bezel',
  buttonCap: 'hw.button.cap',
  lampBezel: 'hw.lamp.bezel',
  lampLens: 'hw.lamp.lens',
  fuseCap: 'hw.fuse.cap',
  panelNut: 'hw.nut.panel.12',
} as const

/** Габарит тела вращения радиуса r от y0 до y1. */
function roundBox(r: number, y0: number, y1: number): Box6 {
  return [-r, y0, -r, r, y1, r]
}

/** Габарит шестигранника под ключ s (грани поперёк X) от y0 до y1. */
function hexBox(s: number, y0: number, y1: number): Box6 {
  const e = s / SQRT3
  return [-s / 2, y0, -e, s / 2, y1, e]
}

function sizeOf(b: Box6): number {
  return Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2])
}

function make(
  key: string,
  family: HardwareFamily,
  name: Bilingual,
  material: MaterialId,
  bounds: Box6,
  dims: Record<string, number>,
  fn: (b: MeshBuilder, lod: Lod) => void,
  stackHeight?: number,
): HardwareSpec {
  const spec: HardwareSpec = {
    key,
    family,
    name,
    material,
    size: sizeOf(bounds),
    bounds,
    dims: Object.freeze({ ...dims }),
    build: (lod) => buildMesh((b) => fn(b, lod)),
  }
  if (stackHeight !== undefined) spec.stackHeight = stackHeight
  return Object.freeze(spec)
}

/** Материалы: кадмированный с хроматированием крепёж — «золотой», винты — сталь, корпуса разъёмов — матовый алюминий. */
const M_GOLD: MaterialId = 'metal.anodized.gold'
const M_STEEL: MaterialId = 'metal.steel'
const M_ALU: MaterialId = 'metal.aluminium.matte'
const M_BLACK: MaterialId = 'polymer.black'
/** Линза сигнальной лампы — тёмное стекло с бликом (лампа не горит; светящейся линзы в каталоге нет). */
const M_LENS: MaterialId = 'glass.lens'

function fastenerSpecs(): HardwareSpec[] {
  const out: HardwareSpec[] = []
  for (const M of K.METRIC_SIZES) {
    const t = K.METRIC[M]
    const prot = 0.5 * t.d + t.pitch
    out.push(
      make(
        HW.bolt(M),
        'bolt',
        { ru: `Болт с шестигранной головкой ${M}: головка`, en: `Hex head bolt ${M}: head` },
        M_GOLD,
        hexBox(t.hex.s, 0, t.hex.k),
        { d: t.d, s: t.hex.s, k: t.hex.k, dw: t.hex.dw },
        (b, lod) => K.hexBoltHead(b, { acrossFlats: t.hex.s, height: t.hex.k, washerFaceDiameter: t.hex.dw, washerFaceHeight: t.hex.c, lod }),
      ),
      make(
        HW.nut(M),
        'nut',
        { ru: `Гайка шестигранная ${M} на конце шпильки`, en: `Hex nut ${M} on a stud end` },
        M_GOLD,
        hexBox(t.hex.s, 0, t.hex.m + prot),
        { d: t.d, s: t.hex.s, m: t.hex.m, protrusion: prot },
        (b, lod) => K.hexNut(b, { acrossFlats: t.hex.s, height: t.hex.m, stud: { diameter: t.d, protrusion: prot, pitch: t.pitch }, lod }),
      ),
      make(
        HW.capScrew(M),
        'screw',
        { ru: `Винт с цилиндрической головкой и шестигранным углублением ${M}`, en: `Socket head cap screw ${M}` },
        M_STEEL,
        roundBox(t.cap.dk / 2, 0, t.cap.k),
        { d: t.d, dk: t.cap.dk, k: t.cap.k, s: t.cap.s },
        (b, lod) => K.socketCapHead(b, { headDiameter: t.cap.dk, height: t.cap.k, keySize: t.cap.s, recessDepth: t.cap.t, lod }),
      ),
      make(
        HW.panScrew(M),
        'screw',
        { ru: `Винт с полукруглой низкой головкой и шлицем ${M}`, en: `Slotted pan head screw ${M}` },
        M_STEEL,
        roundBox(t.pan.dk / 2, 0, t.pan.k),
        { d: t.d, dk: t.pan.dk, k: t.pan.k },
        (b, lod) => K.panHeadSlot(b, { headDiameter: t.pan.dk, height: t.pan.k, slotWidth: t.pan.n, slotDepth: t.pan.t, lod }),
      ),
      make(
        HW.cheeseScrew(M),
        'screw',
        { ru: `Винт с цилиндрической головкой и шлицем ${M}`, en: `Slotted cheese head screw ${M}` },
        M_STEEL,
        roundBox(t.cheese.dk / 2, 0, t.cheese.k),
        { d: t.d, dk: t.cheese.dk, k: t.cheese.k },
        (b, lod) => K.cheeseHeadSlot(b, { headDiameter: t.cheese.dk, height: t.cheese.k, slotWidth: t.cheese.n, slotDepth: t.cheese.t, lod }),
      ),
      make(
        HW.cskScrew(M),
        'screw',
        { ru: `Винт с потайной головкой и шлицем ${M}`, en: `Slotted countersunk screw ${M}` },
        M_STEEL,
        roundBox(t.csk.dk / 2, 0, t.csk.h),
        { d: t.d, dk: t.csk.dk, h: t.csk.h },
        (b, lod) => K.countersunkSlot(b, { headDiameter: t.csk.dk, height: t.csk.h, slotWidth: t.csk.n, slotDepth: t.csk.t, lod }),
      ),
      make(
        HW.washer(M),
        'washer',
        { ru: `Шайба ${M}`, en: `Flat washer ${M}` },
        M_GOLD,
        roundBox(t.washer.d2 / 2, 0, t.washer.h),
        { d1: t.washer.d1, d2: t.washer.d2, h: t.washer.h },
        (b, lod) => K.washer(b, { innerDiameter: t.washer.d1, outerDiameter: t.washer.d2, thickness: t.washer.h, lod }),
        t.washer.h,
      ),
    )
    const rm = t.spring.d1 / 2 + t.spring.b / 2
    const Ro = rm + t.spring.b / 2
    const a0 = (0.8 * t.spring.b) / (2 * rm)
    out.push(
      make(
        HW.springWasher(M),
        'washer',
        { ru: `Шайба пружинная ${M}`, en: `Spring lock washer ${M}` },
        M_GOLD,
        [-Ro, 0, -Ro, Ro * Math.cos(a0), t.spring.s * 1.35, Ro],
        { d1: t.spring.d1, b: t.spring.b, s: t.spring.s },
        (b, lod) => K.springWasher(b, { innerDiameter: t.spring.d1, width: t.spring.b, thickness: t.spring.s, lod }),
        t.spring.s,
      ),
      make(
        HW.wingNut(M),
        'nut',
        { ru: `Гайка-барашек ${M}`, en: `Wing nut ${M}` },
        M_GOLD,
        [-t.wing.e / 2, 0, -t.wing.d1 / 2, t.wing.e / 2, t.wing.h, t.wing.d1 / 2],
        { d: t.d, e: t.wing.e, h: t.wing.h },
        (b, lod) => K.wingNut(b, { span: t.wing.e, height: t.wing.h, bossDiameter: t.wing.d1, bossHeight: t.wing.m, wingThickness: t.wing.g, lod }),
      ),
      make(
        HW.captiveScrew(M),
        'screw',
        { ru: `Невыпадающий винт панели ${M}`, en: `Captive panel screw ${M}` },
        M_STEEL,
        roundBox(t.captive.dk / 2, 0, t.captive.hs + 1.34 * t.captive.k),
        { d: t.d, dk: t.captive.dk, k: t.captive.k, ds: t.captive.ds, hs: t.captive.hs },
        (b, lod) =>
          K.captiveScrew(b, {
            headDiameter: t.captive.dk,
            headHeight: t.captive.k,
            sleeveDiameter: t.captive.ds,
            sleeveHeight: t.captive.hs,
            slotWidth: t.captive.n,
            lod,
          }),
      ),
      make(
        HW.quarterTurn(M),
        'fastener',
        { ru: `Замок «на четверть оборота» ${M}`, en: `Quarter-turn fastener ${M}` },
        M_STEEL,
        roundBox(t.quarter.dg / 2, 0, t.quarter.k + t.quarter.hg),
        { dk: t.quarter.dk, k: t.quarter.k, dg: t.quarter.dg, hg: t.quarter.hg },
        (b, lod) =>
          K.quarterTurnFastener(b, {
            headDiameter: t.quarter.dk,
            headHeight: t.quarter.k,
            slotWidth: t.quarter.n,
            slotDepth: t.quarter.t,
            grommetDiameter: t.quarter.dg,
            grommetHeight: t.quarter.hg,
            lod,
          }),
      ),
    )
  }
  for (const d of K.RIVET_SIZES) {
    const r = K.RIVETS[d]
    out.push(
      make(
        HW.domeRivet(d),
        'rivet',
        { ru: `Заклёпка с полукруглой головкой ${d} мм`, en: `Round head rivet ${d} mm` },
        M_ALU,
        roundBox(r.dome.D / 2, 0, r.dome.H),
        { d: r.d, D: r.dome.D, H: r.dome.H },
        (b, lod) => K.domeRivet(b, { headDiameter: r.dome.D, height: r.dome.H, lod }),
      ),
      make(
        HW.flushRivet(d),
        'rivet',
        { ru: `Заклёпка с потайной головкой ${d} мм`, en: `Flush rivet ${d} mm` },
        M_ALU,
        roundBox(r.flush.D / 2, 0, r.flush.h),
        { d: r.d, D: r.flush.D, h: r.flush.h },
        (b, lod) => K.flushRivet(b, { headDiameter: r.flush.D, height: r.flush.h, lod }),
      ),
    )
  }
  return out
}

/** Диаметр позолоченного гнезда контакта, м. */
const CONTACT_DIAMETER = mm(1.2)

function connectorSpecs(): HardwareSpec[] {
  const out: HardwareSpec[] = []
  out.push(
    make(
      HW.contact,
      'connector',
      { ru: 'Гнездо контакта разъёма', en: 'Connector contact socket' },
      'metal.anodized.gold',
      [-CONTACT_DIAMETER / 2, -mm(0.2), -CONTACT_DIAMETER / 2, CONTACT_DIAMETER / 2, mm(0.15), CONTACT_DIAMETER / 2],
      { d: CONTACT_DIAMETER },
      (b, lod) => K.contactSocket(b, CONTACT_DIAMETER, lod),
    ),
  )
  for (const S of K.ROUND_CONNECTOR_SIZES) {
    const d = K.roundConnectorDims(S)
    const l = K.roundPlugLayout(d)
    const tf = d.flangeThickness
    const Rn = d.nutDiameter / 2
    const ri = d.bore / 2 - mm(0.05)
    const face = K.roundInsertFace(d)
    const re = l.elbowRadius
    const sg = 2.16 * re
    const zA = Math.max(Rn, sg / SQRT3)
    const Rc = Rn - mm(1)
    const dims = { thread: d.thread, flange: d.flange, barrel: d.barrel, nutDiameter: d.nutDiameter, cable: d.cable }
    out.push(
      make(
        HW.roundReceptacle(S),
        'connector',
        { ru: `Круглый разъём ${S}: розетка с квадратным фланцем`, en: `Round connector ${S}: flange receptacle` },
        M_ALU,
        [-d.flange / 2, 0, -d.flange / 2, d.flange / 2, tf + d.barrel, d.flange / 2],
        dims,
        (b, lod) => K.roundReceptacle(b, d, lod),
      ),
      make(
        HW.roundInsert(S),
        'connector',
        { ru: `Круглый разъём ${S}: изолятор`, en: `Round connector ${S}: insert` },
        M_BLACK,
        [-ri, face - mm(0.8), -ri, ri, face, ri],
        { bore: d.bore, face },
        (b, lod) => K.roundInsert(b, d, lod),
      ),
      make(
        HW.roundPlug(S),
        'connector',
        { ru: `Круглый разъём ${S}: вилка с прямым хвостовиком`, en: `Round connector ${S}: straight plug` },
        M_ALU,
        [-Rn, l.nutBottom, -Rn, Rn, l.glandTop, Rn],
        dims,
        (b, lod) => K.roundPlug(b, d, { lod }),
      ),
      make(
        HW.roundPlugAngled(S),
        'connector',
        { ru: `Круглый разъём ${S}: вилка с угловым хвостовиком`, en: `Round connector ${S}: right-angle plug` },
        M_ALU,
        [-Rn, l.nutBottom, -zA, Math.max(Rn, l.elbowEnd - mm(0.5) + l.glandNut), Math.max(l.bodyTop, l.elbowAxis + sg / 2), zA],
        dims,
        (b, lod) => K.roundPlug(b, d, { angled: true, lod }),
      ),
      make(
        HW.roundCap(S),
        'connector',
        { ru: `Круглый разъём ${S}: пылезащитный колпачок`, en: `Round connector ${S}: dust cap` },
        M_ALU,
        [-Rc, l.nutBottom, -Rc, Rc + mm(4), tf + d.barrel + mm(2.8), Rc],
        dims,
        (b, lod) => K.roundDustCap(b, d, lod),
      ),
    )
  }
  for (const n of K.RECT_CONNECTOR_SIZES) {
    const d = K.rectConnectorDims(n)
    const l = K.rectPlugLayout(d)
    const tf = d.flangeThickness
    const face = K.rectInsertFace(d)
    const wi = d.shroudWidth - 2.1 * d.wall
    const hi = d.shroudHeight - 2 * d.wall
    const dims = { flangeWidth: d.flangeWidth, flangeHeight: d.flangeHeight, shroudWidth: d.shroudWidth, holeSpacing: d.holeSpacing }
    out.push(
      make(
        HW.rectReceptacle(n),
        'connector',
        { ru: `Прямоугольный разъём на ${n} контактов: розетка`, en: `Rectangular connector, ${n} contacts: receptacle` },
        M_ALU,
        [-d.flangeWidth / 2, 0, -d.flangeHeight / 2, d.flangeWidth / 2, tf + d.shroudDepth, d.flangeHeight / 2],
        dims,
        (b, lod) => K.rectReceptacle(b, d, lod),
      ),
      make(
        HW.rectInsert(n),
        'connector',
        { ru: `Прямоугольный разъём на ${n} контактов: изолятор`, en: `Rectangular connector, ${n} contacts: insert` },
        M_BLACK,
        [-wi / 2, face - mm(1.2), -hi / 2, wi / 2, face, hi / 2],
        { face },
        (b, lod) => K.rectInsert(b, d, lod),
      ),
      make(
        HW.rectPlug(n),
        'connector',
        { ru: `Прямоугольный разъём на ${n} контактов: вилка с кожухом`, en: `Rectangular connector, ${n} contacts: hooded plug` },
        M_ALU,
        [-d.flangeWidth / 2, tf + mm(0.8), -d.flangeHeight / 2, d.flangeWidth / 2, l.cableExit, d.flangeHeight / 2],
        { ...dims, cable: d.cable },
        (b, lod) => K.rectPlug(b, d, lod),
      ),
    )
  }
  const d9 = K.rectConnectorDims(9)
  const js = d9.jackscrewDiameter / 2
  out.push(
    make(
      HW.jackpost,
      'connector',
      { ru: 'Стойка прямоугольного разъёма', en: 'Connector jackpost' },
      M_STEEL,
      hexBox(d9.jackpostAcrossFlats, 0, d9.jackpostHeight),
      { s: d9.jackpostAcrossFlats, h: d9.jackpostHeight },
      (b, lod) => K.jackpost(b, d9, lod),
    ),
    make(
      HW.jackscrew,
      'connector',
      { ru: 'Винт-барашек прямоугольного разъёма', en: 'Connector jackscrew' },
      M_STEEL,
      [-js, -mm(0.3), -js, js, mm(5.6), js],
      { d: d9.jackscrewDiameter },
      (b, lod) => K.jackscrew(b, d9, lod),
    ),
  )
  return out
}

function fittingSpecs(): HardwareSpec[] {
  const out: HardwareSpec[] = []
  for (const D of K.TUBE_FITTING_SIZES) {
    const f = K.tubeFittingDims(D)
    const p = K.tubeFittingPorts(f)
    const s = f.nutAcrossFlats
    const sb = f.bodyAcrossFlats
    const zE = Math.max(0.45 * sb, s / SQRT3)
    const dims = { tube: f.tube, thread: f.thread, nut: s, body: sb, ...p }
    const capTop = f.jamHeight + 2 * f.gap + f.nutLength + mm(1.2)
    out.push(
      make(
        HW.union(D),
        'fitting',
        { ru: `Ниппельное соединение трубки ${D} мм, прямое`, en: `Tube union ${D} mm` },
        M_STEEL,
        [-p.union, -sb / 2, -sb / SQRT3, p.union, sb / 2, sb / SQRT3],
        dims,
        (b, lod) => K.tubeUnion(b, f, lod),
      ),
      make(
        HW.elbow(D),
        'fitting',
        { ru: `Уголок трубки ${D} мм`, en: `Tube elbow ${D} mm` },
        M_STEEL,
        [-p.elbow, -sb / 2, -zE, sb / 2, p.elbow, zE],
        dims,
        (b, lod) => K.tubeElbow(b, f, lod),
      ),
      make(
        HW.tee(D),
        'fitting',
        { ru: `Тройник трубки ${D} мм`, en: `Tube tee ${D} mm` },
        M_STEEL,
        [-p.elbow, -sb / 2, -zE, p.elbow, p.elbow, zE],
        dims,
        (b, lod) => K.tubeTee(b, f, lod),
      ),
      make(
        HW.bulkhead(D),
        'fitting',
        { ru: `Проходной штуцер трубки ${D} мм`, en: `Bulkhead tube fitting ${D} mm` },
        M_STEEL,
        hexBox(sb, 0, p.bulkhead),
        dims,
        (b, lod) => K.tubeBulkhead(b, f, { lod }),
      ),
      make(
        HW.bulkheadCap(D),
        'fitting',
        { ru: `Проходной штуцер ${D} мм с заглушкой`, en: `Capped bulkhead fitting ${D} mm` },
        M_STEEL,
        hexBox(sb, 0, capTop),
        dims,
        (b, lod) => K.tubeBulkhead(b, f, { capped: true, lod }),
      ),
    )
  }
  return out
}

function clampSpecs(): HardwareSpec[] {
  const out: HardwareSpec[] = []
  for (const D of K.CLAMP_SIZES) {
    const c = K.pClampDims(D)
    const sc = K.saddleClampDims(D)
    const rb = c.tube / 2 + c.cushion + c.thickness / 2
    const r1 = c.tube / 2 + c.cushion
    const wc = c.width / 2 + mm(0.6)
    const rs = sc.tube / 2 + sc.thickness / 2
    out.push(
      make(
        HW.pClamp(D),
        'clamp',
        { ru: `Хомут с подкладкой под трубу ${D} мм`, en: `Cushioned P-clamp ${D} mm` },
        M_STEEL,
        [-c.width / 2, 0, -(rb + c.thickness / 2), c.width / 2, c.axisHeight + rb + c.thickness / 2, c.tabEnd],
        { tube: c.tube, width: c.width, axisHeight: c.axisHeight, screwOffset: c.screwOffset },
        (b, lod) => K.pClamp(b, c, lod),
      ),
      make(
        HW.pClampCushion(D),
        'clamp',
        { ru: `Подкладка хомута ${D} мм`, en: `P-clamp cushion ${D} mm` },
        'polymer.rubber',
        [-wc, c.axisHeight - r1, -r1, wc, c.axisHeight + r1, r1],
        { tube: c.tube, cushion: c.cushion },
        (b, lod) => K.pClampCushion(b, c, lod),
      ),
      make(
        HW.saddleClamp(D),
        'clamp',
        { ru: `Скоба под трубу ${D} мм`, en: `Saddle clamp ${D} mm` },
        M_STEEL,
        [-sc.width / 2, 0, -sc.tabEnd, sc.width / 2, sc.axisHeight + rs + sc.thickness / 2, sc.tabEnd],
        { tube: sc.tube, width: sc.width, axisHeight: sc.axisHeight, screwOffset: sc.screwOffset },
        (b, lod) => K.saddleClamp(b, sc, lod),
      ),
    )
  }
  for (const D of K.BUNDLE_SIZES) {
    const t = K.cableTieDims(D)
    const r1 = t.bundle / 2 + t.thickness
    const [hx, hy, hz] = t.head
    const yh = t.bundle / 2 + 0.3 * t.thickness + hy / 2
    const lc = K.lacingDims(D)
    const rc = lc.cord / 2
    const R = lc.bundle / 2 + rc
    const xl = Math.max(((lc.turns - 1) / 2) * 2.3 * rc + rc, 2.56 * rc)
    out.push(
      make(
        HW.tie(D),
        'tie',
        { ru: `Стяжка на жгут ${D} мм`, en: `Cable tie on a ${D} mm bundle` },
        'polymer.white',
        [-hx / 2, -r1, -r1, hx / 2, yh + hy / 2, Math.max(r1, hz / 2 + t.tail)],
        { bundle: t.bundle, width: t.width },
        (b, lod) => K.cableTie(b, t, lod),
      ),
      make(
        HW.lacing(D),
        'tie',
        { ru: `Бандаж из нити на жгут ${D} мм`, en: `Lacing tie on a ${D} mm bundle` },
        'fabric.beige',
        [-xl, -(R + rc), -(R + rc), xl, R + 1.94 * rc, R + rc],
        { bundle: lc.bundle, cord: lc.cord, turns: lc.turns },
        (b, lod) => K.lacingTie(b, lc, lod),
      ),
    )
  }
  return out
}

function hingeAndHandleSpecs(): HardwareSpec[] {
  const out: HardwareSpec[] = []
  for (const L of PIANO_HINGE_LENGTHS) {
    const o = pianoHingeOptions(L)
    out.push(
      make(
        HW.pianoHinge(L),
        'hinge',
        { ru: `Петля рояльная ${L} мм`, en: `Piano hinge ${L} mm` },
        M_STEEL,
        [-o.length / 2, 0, -o.leafWidth, o.length / 2, o.knuckleDiameter, o.leafWidth],
        { length: o.length, leafWidth: o.leafWidth, knuckleDiameter: o.knuckleDiameter },
        (b, lod) => K.hinge(b, { ...o, lod }),
      ),
    )
  }
  for (const L of BUTT_HINGE_LENGTHS) {
    const o = buttHingeOptions(L)
    const x = o.length / 2 + 0.3 * o.knuckleDiameter - mm(0.2)
    out.push(
      make(
        HW.buttHinge(L),
        'hinge',
        { ru: `Петля карточная ${L} мм`, en: `Butt hinge ${L} mm` },
        M_STEEL,
        [-x, 0, -o.leafWidth, x, o.knuckleDiameter, o.leafWidth],
        { length: o.length, leafWidth: o.leafWidth, knuckleDiameter: o.knuckleDiameter },
        (b, lod) => K.hinge(b, { ...o, lod }),
      ),
    )
  }
  const { length: L, width: W, height: H } = DRAW_LATCH
  const c4 = Math.cos(4 * DEG)
  const s4 = Math.sin(4 * DEG)
  const rw = Math.max(mm(0.6), 0.05 * W)
  const tp = Math.min(mm(1.2), 0.12 * H)
  out.push(
    make(
      HW.drawLatch,
      'latch',
      { ru: 'Замок рычажный натяжной', en: 'Draw latch' },
      M_STEEL,
      [-(0.275 * L * c4 + 0.12 * H * s4), 0, -W / 2, 0.66 * L + rw, 0.72 * H + 0.12 * H * c4 + 0.275 * L * s4, W / 2],
      { length: L, width: W, height: H, keeperOffset: K.drawLatchKeeperOffset(DRAW_LATCH) },
      (b, lod) => K.drawLatch(b, { ...DRAW_LATCH, lod }),
    ),
    make(
      HW.latchKeeper,
      'latch',
      { ru: 'Ответная часть рычажного замка', en: 'Draw latch keeper' },
      M_STEEL,
      [-0.1 * L, 0, -0.425 * W, 0.1 * L, 0.18 * H + tp, 0.425 * W],
      { length: L, width: W },
      (b, lod) => K.latchKeeper(b, { ...DRAW_LATCH, lod }),
    ),
  )
  for (const S of U_HANDLE_SPANS) {
    const o = uHandleOptions(S)
    const fr = o.diameter
    out.push(
      make(
        HW.uHandle(S),
        'handle',
        { ru: `Скоба-ручка, пролёт ${S} мм`, en: `U-handle, ${S} mm span` },
        M_ALU,
        [-(o.span / 2 + fr), 0, -fr, o.span / 2 + fr, o.height, fr],
        { span: o.span, height: o.height, diameter: o.diameter },
        (b, lod) => K.uHandle(b, { ...o, lod }),
      ),
    )
  }
  return out
}

function panelSpecs(): HardwareSpec[] {
  const out: HardwareSpec[] = []
  for (const D of FLUTED_KNOB_SIZES) {
    const o = flutedKnobOptions(D)
    out.push(
      make(
        HW.flutedKnob(D),
        'knob',
        { ru: `Ручка рифлёная ⌀${D} мм с риской`, en: `Fluted knob ⌀${D} mm with pointer` },
        M_BLACK,
        roundBox(o.diameter / 2, 0, o.height + mm(0.4)),
        { diameter: o.diameter, height: o.height },
        (b, lod) => K.controlKnob(b, { ...o, lod }),
      ),
    )
  }
  for (const D of SKIRT_KNOB_SIZES) {
    const o = skirtKnobOptions(D)
    out.push(
      make(
        HW.skirtKnob(D),
        'knob',
        { ru: `Ручка с юбкой ⌀${D} мм`, en: `Skirted knob ⌀${D} mm` },
        M_BLACK,
        roundBox((o.skirtDiameter ?? 0) / 2, 0, o.height + mm(0.4)),
        { diameter: o.diameter, height: o.height, skirtDiameter: o.skirtDiameter ?? 0 },
        (b, lod) => K.controlKnob(b, { ...o, lod }),
      ),
    )
  }
  const T = K.TOGGLE_SWITCH
  const P = K.PUSH_BUTTON
  const Lp = K.INDICATOR_LAMP
  const F = K.FUSE_HOLDER
  const zg = T.guardSpacing / 2 + mm(2.5)
  out.push(
    make(
      HW.toggleSwitch,
      'switch',
      { ru: 'Тумблер (рычажок к +X)', en: 'Toggle switch (lever toward +X)' },
      M_STEEL,
      hexBox(T.nutAcrossFlats, 0, T.bushingHeight + mm(0.6) + T.leverLength * Math.cos(15 * DEG)),
      { bushing: T.bushingDiameter, lever: T.leverLength },
      (b, lod) => K.toggleSwitch(b, { lod }),
    ),
    make(
      HW.toggleGuard,
      'switch',
      { ru: 'Защитная скоба тумблера', en: 'Toggle switch guard' },
      M_STEEL,
      [-mm(7), 0, -zg, mm(7), T.guardHeight, zg],
      { spacing: T.guardSpacing, height: T.guardHeight },
      (b, lod) => K.toggleGuard(b, lod),
    ),
    make(
      HW.buttonBezel,
      'button',
      { ru: 'Кнопка: ободок', en: 'Push button: bezel' },
      M_STEEL,
      roundBox(P.bezelDiameter / 2, 0, P.bezelHeight),
      { diameter: P.bezelDiameter, height: P.bezelHeight },
      (b, lod) => K.pushButtonBezel(b, lod),
    ),
    make(
      HW.buttonCap,
      'button',
      { ru: 'Кнопка: толкатель', en: 'Push button: cap' },
      M_BLACK,
      roundBox(P.capDiameter / 2, 0, P.capHeight),
      { diameter: P.capDiameter, height: P.capHeight },
      (b, lod) => K.pushButtonCap(b, lod),
    ),
    make(
      HW.lampBezel,
      'lamp',
      { ru: 'Сигнальная лампа: корпус', en: 'Indicator lamp: bezel' },
      M_STEEL,
      hexBox(Lp.nutAcrossFlats, 0, Lp.bezelHeight),
      { diameter: Lp.bezelDiameter, height: Lp.bezelHeight },
      (b, lod) => K.lampBezel(b, lod),
    ),
    make(
      HW.lampLens,
      'lamp',
      { ru: 'Сигнальная лампа: линза', en: 'Indicator lamp: lens' },
      M_LENS,
      roundBox(Lp.lensDiameter / 2, Lp.bezelHeight - mm(1.8), Lp.lensTop),
      { diameter: Lp.lensDiameter, top: Lp.lensTop },
      (b, lod) => K.lampLens(b, lod),
    ),
    make(
      HW.fuseCap,
      'fuse',
      { ru: 'Держатель предохранителя: колпачок', en: 'Fuse holder: cap' },
      M_BLACK,
      roundBox(F.capDiameter / 2, F.nutHeight - mm(0.5), F.nutHeight + mm(0.3) + F.capHeight),
      { diameter: F.capDiameter, height: F.capHeight },
      (b, lod) => K.fuseCap(b, lod),
    ),
    make(
      HW.panelNut,
      'nut',
      { ru: 'Гайка панели под втулку М12', en: 'Panel nut for an M12 bushing' },
      M_STEEL,
      hexBox(F.nutAcrossFlats, 0, F.nutHeight),
      { s: F.nutAcrossFlats, h: F.nutHeight },
      (b, lod) => K.panelNut(b, lod),
    ),
  )
  return out
}

/** Все прототипы фурнитуры с размерами. */
export const HARDWARE: readonly HardwareSpec[] = Object.freeze([
  ...fastenerSpecs(),
  ...connectorSpecs(),
  ...fittingSpecs(),
  ...clampSpecs(),
  ...hingeAndHandleSpecs(),
  ...panelSpecs(),
])

const BY_KEY = new Map(HARDWARE.map((s) => [s.key, s]))

/** Описание прототипа фурнитуры по ключу. */
export function hardwareSpec(key: string): HardwareSpec {
  const s = BY_KEY.get(key)
  if (!s) throw new Error(`Нет фурнитуры ${key}`)
  return s
}

let registered = false

/** Регистрирует все прототипы фурнитуры (повторный вызов ничего не делает). */
export function registerHardware(): void {
  if (registered) return
  for (const s of HARDWARE) {
    if (!hasPrototype(s.key)) registerPrototype({ key: s.key, material: s.material, size: s.size, build: s.build })
  }
  registered = true
}

registerHardware()

// ---------------------------------------------------------------------------------------------
// Расстановка
// ---------------------------------------------------------------------------------------------

/** Поворот и подъём элементов при расстановке. */
export interface SpinOptions {
  /** Поворот вокруг оси +Y элемента: угол, рад, или 'random' (нужен rng); по умолчанию 0. */
  spin?: number | 'random'
  /** Генератор для случайного поворота (головки винтов в ряду стоят не одинаково). */
  rng?: Rng
  /** Подъём над поверхностью вдоль +Y элемента, м (например, на толщину фланца). */
  lift?: number
}

function spinAngle(o: SpinOptions): number {
  if (o.spin === 'random') {
    if (!o.rng) throw new Error('Для случайного поворота фурнитуры нужен генератор rng')
    return o.rng.float() * TAU
  }
  return o.spin ?? 0
}

function count(n: number, what: string): number {
  if (!Number.isInteger(n) || n < 1) throw new Error(`${what}: нужно целое число не меньше 1, получено ${n}`)
  return n
}

/**
 * Матрица элемента: base · (точка p, +Y по нормали n, +X по проекции направления t на плоскость,
 * перпендикулярную n) · поворот на spin вокруг +Y. Вектора — в системе base.
 */
export function frameAt(base: Matrix4, p: Vector3, n: Vector3, t: Vector3, spin = 0, lift = 0): Matrix4 {
  const y = n.clone().normalize()
  if (!(y.lengthSq() > 0.5)) throw new Error('Нормаль фурнитуры не задана')
  const x = t.clone().addScaledVector(y, -t.dot(y))
  if (x.lengthSq() < 1e-12) x.set(1, 0, 0).addScaledVector(y, -y.x)
  if (x.lengthSq() < 1e-12) x.set(0, 0, 1).addScaledVector(y, -y.z)
  x.normalize()
  const z = new Vector3().crossVectors(x, y)
  const m = new Matrix4().makeBasis(x, y, z)
  m.setPosition(p.x + y.x * lift, p.y + y.y * lift, p.z + y.z * lift)
  if (spin !== 0) m.multiply(new Matrix4().makeRotationY(spin))
  return base.clone().multiply(m)
}

/** Параметры ringMatrices() и boltRing(): кольцо одинаковых элементов. */
export interface RingOptions extends SpinOptions {
  /** Центр кольца: система, в плоскости XZ которой лежит кольцо (+Y — наружу). */
  center: Matrix4
  /** Число элементов. */
  count: number
  /** Радиус окружности расстановки, м. */
  radius: number
  /** Азимут первого элемента от +X к −Z, рад. По умолчанию 0. */
  phase?: number
}

/** Матрицы кольца: элемент k — на азимуте phase + k·2π/count, его +X смотрит от центра. */
export function ringMatrices(o: RingOptions): Matrix4[] {
  const n = count(o.count, 'Число элементов кольца')
  if (!(o.radius >= 0)) throw new Error(`Радиус кольца должен быть неотрицательным, получено ${o.radius}`)
  const phase = o.phase ?? 0
  const lift = o.lift ?? 0
  const out: Matrix4[] = []
  for (let k = 0; k < n; k++) {
    const a = phase + (k * TAU) / n
    const m = new Matrix4().makeRotationY(a + spinAngle(o))
    m.setPosition(o.radius * Math.cos(a), lift, -o.radius * Math.sin(a))
    out.push(o.center.clone().multiply(m))
  }
  return out
}

/** Кольцо одинаковых элементов (болты фланца, винты крышки люка). Возвращает матрицы. */
export function boltRing(out: PartOutput, key: string, o: RingOptions): Matrix4[] {
  const ms = ringMatrices(o)
  for (const m of ms) out.instance(key, m)
  return ms
}

/** Параметры gridMatrices() и boltGrid(): прямоугольная сетка элементов. */
export interface GridOptions extends SpinOptions {
  /** Система сетки: сетка лежит в её плоскости XZ с центром в начале, +Y — наружу. */
  base: Matrix4
  /** Число элементов по X. */
  countX: number
  /** Число элементов по Z. */
  countZ: number
  /** Шаг по X, м. */
  pitchX: number
  /** Шаг по Z, м. */
  pitchZ: number
  /** Только по периметру сетки (болты по краю прямоугольной крышки). */
  perimeter?: boolean
}

/** Матрицы прямоугольной сетки с центром в начале base. */
export function gridMatrices(o: GridOptions): Matrix4[] {
  const nx = count(o.countX, 'Число элементов сетки по X')
  const nz = count(o.countZ, 'Число элементов сетки по Z')
  const out: Matrix4[] = []
  const up = new Vector3(0, 1, 0)
  const ax = new Vector3(1, 0, 0)
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      if (o.perimeter && i > 0 && i < nx - 1 && j > 0 && j < nz - 1) continue
      const p = new Vector3((i - (nx - 1) / 2) * o.pitchX, 0, (j - (nz - 1) / 2) * o.pitchZ)
      out.push(frameAt(o.base, p, up, ax, spinAngle(o), o.lift ?? 0))
    }
  }
  return out
}

/** Сетка одинаковых элементов. Возвращает матрицы. */
export function boltGrid(out: PartOutput, key: string, o: GridOptions): Matrix4[] {
  const ms = gridMatrices(o)
  for (const m of ms) out.instance(key, m)
  return ms
}

/** Параметры lineMatrices() и boltLine(): ряд элементов на отрезке. */
export interface LineOptions extends SpinOptions {
  /** Система, в которой заданы точки. По умолчанию единичная. */
  base?: Matrix4
  /** Нормаль к поверхности (+Y элементов) в системе base. По умолчанию +Y. */
  normal?: Vector3
}

/** Матрицы ряда из count элементов от a до b включительно (один элемент — посередине); +X элементов — вдоль ряда. */
export function lineMatrices(a: Vector3, b: Vector3, n: number, o: LineOptions = {}): Matrix4[] {
  count(n, 'Число элементов ряда')
  const base = o.base ?? new Matrix4()
  const normal = o.normal ?? new Vector3(0, 1, 0)
  const dir = new Vector3().subVectors(b, a)
  const out: Matrix4[] = []
  for (let k = 0; k < n; k++) {
    const t = n === 1 ? 0.5 : k / (n - 1)
    const p = a.clone().addScaledVector(dir, t)
    out.push(frameAt(base, p, normal, dir, spinAngle(o), o.lift ?? 0))
  }
  return out
}

/** Ряд одинаковых элементов от a до b. Возвращает матрицы. */
export function boltLine(out: PartOutput, key: string, a: Vector3, b: Vector3, n: number, o: LineOptions = {}): Matrix4[] {
  const ms = lineMatrices(a, b, n, o)
  for (const m of ms) out.instance(key, m)
  return ms
}

/** Параметры edgeMatrices() и alongEdge(): элементы вдоль ломаной с шагом. */
export interface EdgeOptions extends LineOptions {
  /** Шаг вдоль ломаной, м. */
  pitch: number
  /**
   * Отступ от ломаной в плоскости поверхности, м: элементы ставятся на ломаную, смещённую на inset
   * влево от направления обхода, если смотреть с конца нормали (у контура, обходимого против часовой
   * стрелки, — внутрь). Вершины смещённой ломаной лежат на биссектрисах углов, поэтому угловые
   * элементы отстоят от обеих кромок на inset. По умолчанию 0.
   */
  inset?: number
  /** Отступ первого и последнего элемента от концов незамкнутой ломаной (по смещённой ломаной), м. */
  margin?: number
  /** Ломаная замкнута (контур люка, крышки). */
  closed?: boolean
  /**
   * Элементы во всех вершинах ломаной (винты по углам крышки, заклёпки в углах накладки): каждый
   * участок между вершинами делится поровну с шагом не больше pitch; вершины ближе margin к концам
   * незамкнутой ломаной пропускаются. По умолчанию false — шаг одинаков по всей ломаной, и в вершины
   * элементы попадают только случайно.
   */
  corners?: boolean
}

/**
 * Наибольшее удлинение смещения в вершине (1 / sin половины угла ломаной): у углов острее ≈ 29°
 * смещённая вершина ушла бы далеко за угол, поэтому такой отступ — ошибка.
 */
const MAX_MITER = 4

/**
 * Ломаная, смещённая на d влево от направления обхода (смотря с конца нормали). Вершина смещается
 * по биссектрисе на d / sin(половины угла), чтобы оба соседних участка отстояли от исходных ровно на d.
 * Точки — без повторов подряд (и без повтора первой в конце замкнутой).
 */
function offsetPolyline(points: readonly Vector3[], normal: Vector3, d: number, closed: boolean): Vector3[] {
  const n = points.length
  const segs = closed ? n : n - 1
  const lefts: Vector3[] = []
  for (let i = 0; i < segs; i++) {
    const t = new Vector3().subVectors(points[(i + 1) % n]!, points[i]!)
    const left = new Vector3().crossVectors(normal, t)
    if (!(left.lengthSq() > 1e-24)) throw new Error(`Участок ${i + 1} ломаной для расстановки параллелен нормали: отступ не определён`)
    lefts.push(left.normalize())
  }
  const out: Vector3[] = []
  for (let i = 0; i < n; i++) {
    const prev = closed ? lefts[(i + segs - 1) % segs] : lefts[i - 1]
    const next = lefts[i]
    const shift = new Vector3()
    if (prev && next) {
      // |prev + next| / (1 + prev·next) = 1 / cos(половины поворота).
      const c = 1 + prev.dot(next)
      if (!(c * MAX_MITER * MAX_MITER >= 2)) throw new Error(`Слишком острый угол ломаной у вершины ${i + 1} для отступа ${d} м`)
      shift.addVectors(prev, next).multiplyScalar(d / c)
    } else shift.copy((prev ?? next)!).multiplyScalar(d)
    out.push(points[i]!.clone().add(shift))
  }
  for (let i = 0; i < segs; i++) {
    const a = points[i]!
    const b = points[(i + 1) % n]!
    const along = new Vector3().subVectors(out[(i + 1) % n]!, out[i]!).dot(new Vector3().subVectors(b, a))
    if (!(along > 0)) throw new Error(`Отступ ${d} м больше, чем позволяет участок ${i + 1} ломаной`)
  }
  return out
}

/**
 * Матрицы вдоль ломаной (ряд заклёпок по кромке, винты по контуру крышки): элементы с шагом
 * не больше pitch, равномерно; у незамкнутой — первый и последний на отступе margin от концов.
 * С отступом inset элементы стоят на смещённой ломаной (см. EdgeOptions.inset), с corners — ещё
 * и в каждой её вершине. +X элемента — вдоль участка, на котором он стоит (в вершине — вдоль
 * входящего, в начальной точке — вдоль первого).
 */
export function edgeMatrices(points: readonly Vector3[], o: EdgeOptions): Matrix4[] {
  if (points.length < 2) throw new Error('Ломаная для расстановки: нужно не меньше двух точек')
  if (!(o.pitch > 0)) throw new Error(`Шаг расстановки должен быть положительным, получено ${o.pitch}`)
  const base = o.base ?? new Matrix4()
  const normal = (o.normal ?? new Vector3(0, 1, 0)).clone().normalize()
  const closed = o.closed ?? false
  // Повторы точек подряд (и замыкающий повтор первой) отбрасываются: у нулевого участка нет направления.
  const unique: Vector3[] = []
  for (const p of points) if (unique.length === 0 || p.distanceToSquared(unique[unique.length - 1]!) > 1e-24) unique.push(p.clone())
  if (closed && unique.length > 1 && unique[0]!.distanceToSquared(unique[unique.length - 1]!) <= 1e-24) unique.pop()
  if (unique.length < 2) throw new Error('Ломаная для расстановки имеет нулевую длину')
  const pts = o.inset ? offsetPolyline(unique, normal, o.inset, closed) : unique
  if (closed) pts.push(pts[0]!.clone())
  const cum: number[] = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!))
  const total = cum[cum.length - 1]!
  if (!(total > 0)) throw new Error('Ломаная для расстановки имеет нулевую длину')
  const margin = closed ? 0 : (o.margin ?? 0)
  const usable = total - 2 * margin
  if (!(usable >= 0)) throw new Error('Отступы от концов длиннее ломаной')
  // Места элементов — длины дуги от начала ломаной, по возрастанию.
  const stations: number[] = []
  if (!closed && !(usable > 0)) stations.push(margin)
  else if (o.corners) {
    // Узлы — концы (с отступами) и вершины между ними; промежутки делятся поровну.
    const knots = [margin, ...cum.slice(1, -1).filter((c) => c > margin && c < total - margin), total - margin]
    for (let j = 0; j + 1 < knots.length; j++) {
      const a = knots[j]!
      const span = knots[j + 1]! - a
      const m = Math.max(1, Math.ceil(span / o.pitch - 1e-9))
      for (let k = 0; k < m; k++) stations.push(a + (k * span) / m)
    }
    if (!closed) stations.push(total - margin)
  } else if (closed) {
    const n = Math.max(1, Math.ceil(total / o.pitch - 1e-9))
    for (let k = 0; k < n; k++) stations.push((k * total) / n)
  } else {
    const n = Math.max(1, Math.ceil(usable / o.pitch - 1e-9) + 1)
    if (n === 1) stations.push(margin + usable / 2)
    else for (let k = 0; k < n; k++) stations.push(margin + (k * usable) / (n - 1))
  }
  const out: Matrix4[] = []
  let seg = 0
  for (const s of stations) {
    while (seg < pts.length - 2 && cum[seg + 1]! < s) seg++
    const a = pts[seg]!
    const b = pts[seg + 1]!
    const len = cum[seg + 1]! - cum[seg]!
    const t = new Vector3().subVectors(b, a)
    const p = a.clone().addScaledVector(t, len > 0 ? (s - cum[seg]!) / len : 0)
    out.push(frameAt(base, p, normal, t, spinAngle(o), o.lift ?? 0))
  }
  return out
}

/** Элементы вдоль ломаной. Возвращает матрицы. */
export function alongEdge(out: PartOutput, key: string, points: readonly Vector3[], o: EdgeOptions): Matrix4[] {
  const ms = edgeMatrices(points, o)
  for (const m of ms) out.instance(key, m)
  return ms
}

/**
 * Стопка по одной оси: шайба, гровер, затем гайка или головка болта. Каждый следующий элемент поднят
 * на stackHeight предыдущего (у всех, кроме последнего, он должен быть в таблице).
 */
export function placeStack(out: PartOutput, matrix: Matrix4, keys: readonly string[]): number {
  let lift = 0
  keys.forEach((key, i) => {
    out.instance(key, lift > 0 ? matrix.clone().multiply(new Matrix4().makeTranslation(0, lift, 0)) : matrix)
    if (i < keys.length - 1) {
      const h = hardwareSpec(key).stackHeight
      if (h === undefined) throw new Error(`На ${key} нельзя ставить другие детали стопки`)
      lift += h
    }
  })
  return lift
}

/** Выход кабеля из вилки в системе, где стоит разъём: точка на оси кабеля и единичное направление. */
export interface CableExit {
  /** Точка на оси кабеля у среза хвостовика. */
  position: Vector3
  /** Единичное направление, в котором кабель выходит из хвостовика. */
  direction: Vector3
  /** Диаметр кабеля по таблице разъёма, м. */
  diameter: number
  /**
   * Ключ прототипа вилки. Сборка отсекает вилку на дальних уровнях детализации; кабель, который
   * рисует вызывающий, без неё висел бы в воздухе: проверка — ctx.detail(hardwareSpec(plug).size).
   */
  plug: string
}

/** Параметры placeRoundConnector(): что поставить в розетку и как. */
export interface RoundConnectorPlacement {
  /** Ответная часть: прямая или угловая вилка, колпачок или ничего (видны изолятор и контакты). По умолчанию прямая вилка. */
  mate?: 'plug' | 'plugAngled' | 'cap' | 'none'
  /** Винты фланца. По умолчанию есть. */
  screws?: boolean
  /** Случайный поворот шлицев винтов. */
  rng?: Rng
}

/** Круглый разъём в сборе: розетка, изолятор, винты фланца и ответная часть. Возвращает выход кабеля вилки. */
export function placeRoundConnector(out: PartOutput, matrix: Matrix4, size: K.RoundConnectorSize, o: RoundConnectorPlacement = {}): CableExit | null {
  const d = K.roundConnectorDims(size)
  const mate = o.mate ?? 'plug'
  out.instance(HW.roundReceptacle(size), matrix)
  out.instance(HW.roundInsert(size), matrix)
  if (mate === 'none') {
    const c = K.roundContactLayout(d)
    const face = K.roundInsertFace(d)
    for (let i = 0; i < c.length; i += 2) out.instance(HW.contact, matrix.clone().multiply(new Matrix4().makeTranslation(c[i]!, face, c[i + 1]!)))
  }
  if (o.screws ?? true) {
    const h = d.holePitch / 2
    for (const [x, z] of [
      [h, h],
      [-h, h],
      [-h, -h],
      [h, -h],
    ] as const) {
      const spin = o.rng ? o.rng.float() * Math.PI : Math.PI / 4
      out.instance(HW.panScrew(d.screw), frameAt(matrix, new Vector3(x, d.flangeThickness, z), new Vector3(0, 1, 0), new Vector3(1, 0, 0), spin))
    }
  }
  if (mate === 'cap') out.instance(HW.roundCap(size), matrix)
  if (mate !== 'plug' && mate !== 'plugAngled') return null
  const plug = mate === 'plug' ? HW.roundPlug(size) : HW.roundPlugAngled(size)
  out.instance(plug, matrix)
  const exit = K.roundPlugCableExit(d, mate === 'plugAngled')
  return { position: exit.position.applyMatrix4(matrix), direction: exit.direction.transformDirection(matrix), diameter: d.cable, plug }
}

/** Прямоугольный разъём в сборе: розетка, изолятор, стойки, при mated — вилка с винтами-барашками. */
export function placeRectConnector(out: PartOutput, matrix: Matrix4, contacts: K.RectConnectorSize, o: { mated?: boolean } = {}): CableExit | null {
  const d = K.rectConnectorDims(contacts)
  const mated = o.mated ?? true
  const tr = (x: number, y: number, z: number) => matrix.clone().multiply(new Matrix4().makeTranslation(x, y, z))
  out.instance(HW.rectReceptacle(contacts), matrix)
  out.instance(HW.rectInsert(contacts), matrix)
  const h = d.holeSpacing / 2
  for (const x of [-h, h]) out.instance(HW.jackpost, tr(x, d.flangeThickness, 0))
  if (!mated) {
    const c = K.rectContactLayout(d)
    const face = K.rectInsertFace(d)
    for (let i = 0; i < c.length; i += 2) out.instance(HW.contact, tr(c[i]!, face, c[i + 1]!))
    return null
  }
  const l = K.rectPlugLayout(d)
  const plug = HW.rectPlug(contacts)
  out.instance(plug, matrix)
  for (const x of [-h, h]) out.instance(HW.jackscrew, tr(x, l.earTop, 0))
  return {
    position: new Vector3(0, l.cableExit, 0).applyMatrix4(matrix),
    direction: new Vector3(0, 1, 0).transformDirection(matrix),
    diameter: d.cable,
    plug,
  }
}

/** Тумблер: on — рычажок к +X, иначе к −X; guard — защитная скоба. */
export function placeToggleSwitch(out: PartOutput, matrix: Matrix4, o: { on?: boolean; guard?: boolean } = {}): void {
  out.instance(HW.toggleSwitch, (o.on ?? true) ? matrix : matrix.clone().multiply(new Matrix4().makeRotationY(Math.PI)))
  if (o.guard) out.instance(HW.toggleGuard, matrix)
}

/** Кнопка: ободок и толкатель. */
export function placePushButton(out: PartOutput, matrix: Matrix4): void {
  out.instance(HW.buttonBezel, matrix)
  out.instance(HW.buttonCap, matrix)
}

/** Сигнальная лампа: корпус и линза. */
export function placeLamp(out: PartOutput, matrix: Matrix4): void {
  out.instance(HW.lampBezel, matrix)
  out.instance(HW.lampLens, matrix)
}

/** Держатель предохранителя: гайка панели и колпачок. */
export function placeFuseHolder(out: PartOutput, matrix: Matrix4): void {
  out.instance(HW.panelNut, matrix)
  out.instance(HW.fuseCap, matrix)
}

/** Хомут с подкладкой на трубе вдоль X: начало — на поверхности под осью трубы. */
export function placePClamp(out: PartOutput, matrix: Matrix4, size: K.ClampSize): void {
  out.instance(HW.pClamp(size), matrix)
  out.instance(HW.pClampCushion(size), matrix)
}

/** Рычажный замок и ответная часть (по умолчанию — на drawLatchKeeperOffset вдоль +X той же системы). */
export function placeDrawLatch(out: PartOutput, matrix: Matrix4, keeper?: Matrix4): void {
  out.instance(HW.drawLatch, matrix)
  out.instance(HW.latchKeeper, keeper ?? matrix.clone().multiply(new Matrix4().makeTranslation(K.drawLatchKeeperOffset(DRAW_LATCH), 0, 0)))
}

/** Скоба-ручка и отрезок захвата для рук. */
export function placeUHandle(out: PartOutput, matrix: Matrix4, span: UHandleSpan): void {
  out.instance(HW.uHandle(span), matrix)
  const g = K.uHandleGrip(uHandleOptions(span))
  const a = new Vector3(...g.a).applyMatrix4(matrix)
  const b = new Vector3(...g.b).applyMatrix4(matrix)
  const scale = new Vector3().setFromMatrixScale(matrix)
  out.grab({ a: [a.x, a.y, a.z], b: [b.x, b.y, b.z], radius: g.radius * Math.max(scale.x, scale.y, scale.z) })
}
