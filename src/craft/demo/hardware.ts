/**
 * Витрина набора моделирования: группа «мелкая фурнитура» (src/kit/hardware.ts, src/craft/hardware.ts).
 * Осмотр: `?craft=kitdemo&sky=studio&only=demo.hardware&fit=1` или одно семейство, например
 * `only=demo.hardware.fasteners` (также rivets, connectors, fittings, clamps, ties, hinges, latches,
 * handles, controls).
 *
 * Доска из светлых панелей — по панели на семейство; верх панелей — плоскость y = 0, фурнитура стоит
 * на ней (+Y — наружу). Левый столбец панелей начинается у x = 0, правый — правее; панели идут от
 * z = 0 к −Z. Размеры панелей и шаг рядов вычислены по габаритам из таблицы HARDWARE.
 *
 * На уровнях детализации 1–3 мелочь отсекается по LOD_FEATURE_SIZE (8 мм, 60 мм, 0,5 м): на доске
 * остаются трубки, жгуты, накладки и крупные вещи — так и будет выглядеть станция издали. Кабель
 * от вилки рисуется, только пока видна сама вилка (иначе он висел бы над пустой розеткой).
 */

import { Matrix4, Vector3 } from 'three'
import * as K from '../../kit/hardware'
import { buildMesh } from '../../kit/mesh'
import { cableBundle, tube } from '../../kit/path'
import { circleContour, roundedRectContour } from '../../kit/contour'
import { plate } from '../../kit/plate'
import { roundedBox } from '../../kit/primitives'
import type { Lod } from '../../kit/tess'
import type { MaterialId } from '../../materials/ids'
import {
  BUTT_HINGE_LENGTHS,
  DRAW_LATCH,
  FLUTED_KNOB_SIZES,
  HW,
  PIANO_HINGE_LENGTHS,
  SKIRT_KNOB_SIZES,
  U_HANDLE_SPANS,
  type CableExit,
  type UHandleSpan,
  alongEdge,
  boltGrid,
  boltLine,
  boltRing,
  buttHingeOptions,
  hardwareSpec,
  pianoHingeOptions,
  placeDrawLatch,
  placeFuseHolder,
  placeLamp,
  placePClamp,
  placePushButton,
  placeRectConnector,
  placeRoundConnector,
  placeStack,
  placeToggleSwitch,
  placeUHandle,
  uHandleOptions,
} from '../hardware'
import type { BuildContext, PartDef, PartOutput } from '../part'

const MOUNT = 'demo.hardware'
/** Толщина панели доски, м. */
const PANEL = 0.004
/** Поля панели, м. */
const MARGIN = 0.015
/** Зазор между панелями столбца и между столбцами, м. */
const GAP = 0.012
const COLUMN_GAP = 0.03
const DEG = Math.PI / 180

const BOARD: MaterialId = 'mock.hull'
/** Накладки и опоры под фурнитурой — другой оттенок, чтобы их кромки читались на доске. */
const PAD: MaterialId = 'paint.grey.dark'
const TUBE: MaterialId = 'metal.aluminium.matte'
const CABLE: MaterialId = 'polymer.cable.black'

function at(x: number, y: number, z: number): Matrix4 {
  return new Matrix4().makeTranslation(x, y, z)
}

/** origin · перенос · необязательный поворот вокруг +Y. */
function local(origin: Matrix4, x: number, y: number, z: number, turn = 0): Matrix4 {
  const m = origin.clone().multiply(at(x, y, z))
  return turn !== 0 ? m.multiply(new Matrix4().makeRotationY(turn)) : m
}

function spanX(key: string): number {
  const b = hardwareSpec(key).bounds
  return b[3] - b[0]
}

function spanZ(key: string): number {
  const b = hardwareSpec(key).bounds
  return b[5] - b[2]
}

function top(key: string): number {
  return hardwareSpec(key).bounds[4]
}

function sum(values: readonly number[]): number {
  return values.reduce((s, v) => s + v, 0)
}

/** Центры ячеек размеров sizes, уложенных подряд от start в сторону dir. */
function centres(sizes: readonly number[], start: number, dir: 1 | -1): number[] {
  const out: number[] = []
  let s = start
  for (const w of sizes) {
    out.push(s + (dir * w) / 2)
    s += dir * w
  }
  return out
}

/** Пластина-накладка толщины t по скруглённому контуру w × d с центром (x, z) в системе origin. */
function pad(out: PartOutput, origin: Matrix4, x: number, z: number, w: number, d: number, t: number, lod: Lod, y = 0): void {
  const b = out.surface(PAD)
  b.withTransform(local(origin, x, y, z), () => plate(b, { contour: roundedRectContour(w, d, Math.min(0.008, 0.25 * Math.min(w, d)), lod), thickness: t, lod }))
}

/**
 * Семейство на своей панели. Содержимое строится в системе панели: начало — передний левый угол
 * верха панели, x — вправо, z — назад (к −Z), y — наружу.
 */
interface Family {
  name: string
  ru: string
  en: string
  width: number
  depth: number
  /** Высота содержимого над панелью, м (для габарита детали). */
  height: number
  build(out: PartOutput, ctx: BuildContext, origin: Matrix4): void
}

// ---------------------------------------------------------------------------------------------
// Крепёж: типоразмеры по X, виды по Z, внизу — стопки «шайба, гровер, гайка»
// ---------------------------------------------------------------------------------------------

const FASTENER_ROWS: readonly ((m: K.MetricSize) => string)[] = [
  HW.bolt,
  HW.nut,
  HW.capScrew,
  HW.panScrew,
  HW.cheeseScrew,
  HW.cskScrew,
  HW.washer,
  HW.springWasher,
  HW.wingNut,
  HW.captiveScrew,
  HW.quarterTurn,
]

function fasteners(): Family {
  const cell = 0.008
  const colW = K.METRIC_SIZES.map((M) => Math.max(...FASTENER_ROWS.map((key) => spanX(key(M)))) + cell)
  const rowD = FASTENER_ROWS.map((key) => Math.max(...K.METRIC_SIZES.map((M) => spanZ(key(M)))) + cell)
  const stackD = Math.max(...K.METRIC_SIZES.map((M) => spanZ(HW.washer(M)))) + cell
  const xs = centres(colW, MARGIN, 1)
  const zs = centres([...rowD, stackD], -MARGIN, -1)
  const stack = (M: K.MetricSize) => [HW.washer(M), HW.springWasher(M), HW.nut(M)]
  const height = Math.max(
    ...K.METRIC_SIZES.flatMap((M) => [...FASTENER_ROWS.map((key) => top(key(M))), K.METRIC[M].washer.h + K.METRIC[M].spring.s + top(HW.nut(M))]),
  )
  return {
    name: 'fasteners',
    ru: 'Крепёж М3–М12: болты, гайки на шпильках, винты, шайбы, барашки, невыпадающие винты, замки; стопки шайба — гровер — гайка',
    en: 'Fasteners M3–M12: bolts, nuts on studs, screws, washers, wing nuts, captive screws, quarter-turn fasteners; washer stacks',
    width: 2 * MARGIN + sum(colW),
    depth: 2 * MARGIN + sum(rowD) + stackD,
    height,
    build(out, _ctx, origin) {
      K.METRIC_SIZES.forEach((M, c) => {
        FASTENER_ROWS.forEach((key, r) => out.instance(key(M), local(origin, xs[c]!, 0, zs[r]!)))
        placeStack(out, local(origin, xs[c]!, 0, zs[FASTENER_ROWS.length]!), stack(M))
      })
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Заклёпки и расстановка: ряды, шов по контуру накладки, кольца, сетка по периметру
// ---------------------------------------------------------------------------------------------

function rivets(): Family {
  const lines = K.RIVET_SIZES.flatMap((d) => [
    { key: HW.domeRivet(d), pitch: 4 * d * 1e-3 },
    { key: HW.flushRivet(d), pitch: 4 * d * 1e-3 },
  ])
  const rowPitch = 0.016
  const count = 10
  const linesW = 9 * Math.max(...lines.map((l) => l.pitch)) + 0.01
  // Накладка со швом потайных заклёпок и винтами крышки.
  const dW = 0.15
  const dD = 0.1
  const dT = 0.0015
  const dx = MARGIN + linesW + 0.025 + dW / 2
  const dz = -MARGIN - dD / 2
  // Круглая накладка: кольцо заклёпок и кольцо винтов.
  const rR = 0.045
  const rT = 0.002
  const rx = dx + dW / 2 + 0.025 + rR
  const rz = -MARGIN - rR
  // Сетка по периметру.
  const gx = rx + rR + 0.025 + 0.03
  const gz = -MARGIN - 0.025
  const depth = Math.max(lines.length * rowPitch, dD, 2 * rR) + 2 * MARGIN
  return {
    name: 'rivets',
    ru: 'Заклёпки 3–5 мм рядами; шов по контуру накладки; кольца заклёпок и винтов; сетка по периметру; винты со случайным поворотом шлица',
    en: 'Rivets 3–5 mm in rows; seam around a doubler; rivet and screw rings; perimeter grid; screws with random slot angles',
    width: gx + 0.03 + MARGIN,
    depth,
    height: 0.008,
    build(out, ctx, origin) {
      const lod = ctx.lod
      lines.forEach((l, i) => {
        const z = -MARGIN - (i + 0.5) * rowPitch
        boltLine(out, l.key, new Vector3(MARGIN + 0.005, 0, z), new Vector3(MARGIN + 0.005 + (count - 1) * l.pitch, 0, z), count, { base: origin })
      })
      pad(out, origin, dx, dz, dW, dD, dT, lod)
      // Контур шва против часовой стрелки (взгляд с +Y): отступ inset — внутрь накладки, заклёпки и в углах.
      const x0 = dx - dW / 2
      const x1 = dx + dW / 2
      const z0 = dz + dD / 2
      const z1 = dz - dD / 2
      const seam = [new Vector3(x0, 0, z0), new Vector3(x1, 0, z0), new Vector3(x1, 0, z1), new Vector3(x0, 0, z1)]
      alongEdge(out, HW.flushRivet(4), seam, { base: origin, pitch: 0.02, inset: 0.007, closed: true, corners: true, lift: dT })
      boltLine(out, HW.cheeseScrew('M4'), new Vector3(x0 + 0.035, 0, dz), new Vector3(x1 - 0.035, 0, dz), 4, {
        base: origin,
        spin: 'random',
        rng: ctx.rng(1),
        lift: dT,
      })
      const disc = out.surface(PAD)
      disc.withTransform(local(origin, rx, 0, rz), () => plate(disc, { contour: circleContour(rR, lod), thickness: rT, lod }))
      const centre = local(origin, rx, 0, rz)
      boltRing(out, HW.domeRivet(4), { center: centre, count: 12, radius: rR - 0.008, lift: rT })
      boltRing(out, HW.capScrew('M5'), { center: centre, count: 6, radius: 0.022, phase: 15 * DEG, lift: rT, spin: 'random', rng: ctx.rng(2) })
      boltGrid(out, HW.flushRivet(3), { base: local(origin, gx, 0, gz), countX: 5, countZ: 4, pitchX: 0.012, pitchZ: 0.012, perimeter: true })
      boltGrid(out, HW.domeRivet(3), { base: local(origin, gx, 0, gz - 0.06), countX: 5, countZ: 3, pitchX: 0.012, pitchZ: 0.012 })
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Разъёмы: спереди без ответных частей (видны изоляторы и контакты), сзади — с вилками и кабелями
// ---------------------------------------------------------------------------------------------

/**
 * Путь кабеля от выхода вилки (в системе узла): по направлению выхода, затем назад (к −Z) и вниз на
 * панель, по ней — назад. Изгибы — дугами радиуса bend (2,5 радиуса кабеля, если помещается).
 */
function cablePath(position: Vector3, direction: Vector3, diameter: number): { points: Vector3[]; bend: number } {
  const rc = diameter / 2
  const lie = rc + 0.0005
  const up = direction.y > 0.5
  const rise = position.y - lie
  const bend = up ? Math.max(2.5 * rc, 0.01) : Math.max(1.1 * rc, Math.min(2.5 * rc, 0.45 * rise))
  const b = position.clone().addScaledVector(direction, 2 * bend + 0.004)
  const points = [position.clone().addScaledVector(direction, -0.003), b]
  if (up) {
    const c = new Vector3(b.x, b.y, b.z - (2 * bend + 0.02))
    points.push(c, new Vector3(c.x, lie, c.z), new Vector3(c.x, lie, c.z - (2 * bend + 0.03)))
  } else {
    points.push(new Vector3(b.x, lie, b.z), new Vector3(b.x, lie, b.z - (2 * bend + 0.03)))
  }
  return { points, bend }
}

/** Кабель от вилки. Если вилка на этом уровне детализации отсечена, кабель повис бы в воздухе — его нет вместе с ней. */
function plugCable(out: PartOutput, ctx: BuildContext, exit: CableExit): void {
  if (!ctx.detail(hardwareSpec(exit.plug).size)) return
  const { points, bend } = cablePath(exit.position, exit.direction, exit.diameter)
  tube(out.surface(CABLE), points, exit.diameter / 2, { lod: ctx.lod, bendRadius: bend, bevel: 0.15 * exit.diameter })
}

function connectors(): Family {
  const gap = 0.014
  const round = K.ROUND_CONNECTOR_SIZES.map((s) => K.roundConnectorDims(s))
  const rect = K.RECT_CONNECTOR_SIZES.map((n) => K.rectConnectorDims(n))
  const widths = [...round.map((d) => d.flange), ...rect.map((d) => d.flangeWidth)].map((w) => w + gap)
  const xs = centres(widths, MARGIN, 1)
  const front = Math.max(...round.map((d) => d.flange)) + gap
  const zFront = -MARGIN - front / 2
  const zBack = -MARGIN - front - front / 2
  const mates: readonly ('cap' | 'plug' | 'plugAngled')[] = ['cap', 'plug', 'plugAngled', 'plug', 'plugAngled']
  // Угловые вилки повёрнуты выходом назад: +X вилки → −Z панели.
  const roundBack = (i: number) => at(xs[i]!, 0, zBack).multiply(new Matrix4().makeRotationY(mates[i] === 'plugAngled' ? Math.PI / 2 : 0))
  const rectBack = (i: number) => at(xs[round.length + i]!, 0, zBack)
  // Глубина панели — по концам кабелей (выходы вилок известны заранее).
  const ends: number[] = []
  round.forEach((d, i) => {
    if (mates[i] === 'cap') return
    const e = K.roundPlugCableExit(d, mates[i] === 'plugAngled')
    const m = roundBack(i)
    ends.push(...cablePath(e.position.applyMatrix4(m), e.direction.transformDirection(m), d.cable).points.map((p) => p.z))
  })
  rect.forEach((d, i) => {
    const e = new Vector3(0, K.rectPlugLayout(d).cableExit, 0).applyMatrix4(rectBack(i))
    ends.push(...cablePath(e, new Vector3(0, 1, 0), d.cable).points.map((p) => p.z))
  })
  return {
    name: 'connectors',
    ru: 'Разъёмы: круглые 14–36 и прямоугольные на 9–32 контакта; спереди — розетки с изоляторами и контактами, сзади — с вилками, колпачком и кабелями',
    en: 'Connectors: round 14–36 and rectangular 9–32 contacts; front row bare receptacles with inserts and contacts, back row with plugs, a cap and cables',
    width: 2 * MARGIN + sum(widths),
    depth: -Math.min(...ends) + MARGIN,
    height: Math.max(...K.ROUND_CONNECTOR_SIZES.map((s) => top(HW.roundPlug(s)))) + 0.06,
    build(out, ctx, origin) {
      round.forEach((d, i) => {
        placeRoundConnector(out, local(origin, xs[i]!, 0, zFront), d.size, { mate: 'none', rng: ctx.rng(10 + i) })
        const exit = placeRoundConnector(out, origin.clone().multiply(roundBack(i)), d.size, { mate: mates[i]!, rng: ctx.rng(20 + i) })
        if (exit) plugCable(out, ctx, exit)
      })
      rect.forEach((d, i) => {
        placeRectConnector(out, local(origin, xs[round.length + i]!, 0, zFront), d.contacts, { mated: false })
        const exit = placeRectConnector(out, origin.clone().multiply(rectBack(i)), d.contacts)
        if (exit) plugCable(out, ctx, exit)
      })
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Штуцеры: трубки 6–12 мм с тройником, ниппельным соединением и уголком на хомутах с опорами;
// сзади — проходные штуцеры с трубкой и с заглушкой
// ---------------------------------------------------------------------------------------------

function fittings(): Family {
  const runs = K.TUBE_FITTING_SIZES.map((D) => {
    const f = K.tubeFittingDims(D)
    const p = K.tubeFittingPorts(f)
    const c = K.pClampDims(D)
    const axis = f.bodyAcrossFlats / 2 + 0.003
    const xt = MARGIN + 0.025 + p.elbow
    const xu = xt + p.elbow + 0.05 + p.union
    const xe = xu + p.union + 0.05 + p.elbow
    const depth = Math.max((2 * f.bodyAcrossFlats) / Math.sqrt(3), c.tabEnd + c.tube / 2 + 0.004) + 0.014
    return { D, f, p, c, axis, xt, xu, xe, depth }
  })
  // Спереди — ряд проходных штуцеров (с трубкой и заглушённые), за ним — трассы.
  const bulkW = runs.map((r) => r.f.bodyAcrossFlats + 0.016)
  const bx = centres([...bulkW, ...bulkW], MARGIN, 1)
  const bulkD = Math.max(...runs.map((r) => (2 * r.f.bodyAcrossFlats) / Math.sqrt(3))) + 0.014
  const zb = -MARGIN - bulkD / 2
  const zs = centres(
    runs.map((r) => r.depth),
    -MARGIN - bulkD,
    -1,
  )
  const width = Math.max(...runs.map((r) => r.xe + r.f.bodyAcrossFlats / 2), MARGIN + 2 * sum(bulkW)) + MARGIN
  return {
    name: 'fittings',
    ru: 'Штуцеры трубок 6–12 мм: тройник, ниппельное соединение, уголок; хомуты на опорах; проходные штуцеры с трубкой и с заглушкой',
    en: 'Tube fittings 6–12 mm: tee, union, elbow; P-clamps on standoffs; bulkhead fittings with a tube and capped',
    width,
    depth: MARGIN + sum(runs.map((r) => r.depth)) + bulkD + MARGIN,
    height: Math.max(...runs.map((r) => r.axis + r.p.elbow + 0.02)),
    build(out, ctx, origin) {
      const lod = ctx.lod
      const tubes = out.surface(TUBE)
      runs.forEach((r, i) => {
        const z = zs[i]!
        const y = r.axis
        const rt = r.f.tube / 2
        const run = (pts: Vector3[]) => tubes.withTransform(origin, () => tube(tubes, pts, rt, { lod }))
        // Трубка проходит сквозь штуцеры (внутри гаек её не видно): от открытого конца до уголка.
        // Концы внутри корпуса уголка разнесены, чтобы торцы двух трубок не сходились в одной точке.
        run([new Vector3(r.xt - r.p.elbow - 0.022, y, z), new Vector3(r.xe + 0.4 * rt, y, z)])
        run([new Vector3(r.xt, y, z), new Vector3(r.xt, y + r.p.elbow + 0.018, z)])
        run([new Vector3(r.xe, y - 0.4 * rt, z), new Vector3(r.xe, y + r.p.elbow + 0.018, z)])
        out.instance(HW.tee(r.D), local(origin, r.xt, y, z))
        out.instance(HW.union(r.D), local(origin, r.xu, y, z))
        out.instance(HW.elbow(r.D), local(origin, r.xe, y, z))
        // Хомуты на опорах: ось трубки выше оси хомута на высоту опоры.
        const hs = y - r.c.axisHeight
        for (const xc of [(r.xt + r.p.elbow + r.xu - r.p.union) / 2, (r.xu + r.p.union + r.xe - r.p.elbow) / 2]) {
          const zc = (r.c.tabEnd - (r.c.tube / 2 + r.c.cushion + r.c.thickness)) / 2
          const block = out.surface(PAD)
          block.withTransform(local(origin, xc, hs / 2, z + zc), () =>
            roundedBox(block, { size: [r.c.width + 0.004, hs, r.c.tabEnd + r.c.tube / 2 + r.c.cushion + r.c.thickness + 0.004], radius: 0.0008, lod }),
          )
          placePClamp(out, local(origin, xc, hs, z), r.D)
        }
        // Проходные: с трубкой вверх и с заглушкой.
        const open = bx[i]!
        const capped = bx[runs.length + i]!
        out.instance(HW.bulkhead(r.D), local(origin, open, 0, zb))
        run([new Vector3(open, r.p.bulkhead - 0.004, zb), new Vector3(open, r.p.bulkhead + 0.025, zb)])
        out.instance(HW.bulkheadCap(r.D), local(origin, capped, 0, zb))
      })
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Хомуты: спереди — с подкладкой на трубках, сзади — скобы
// ---------------------------------------------------------------------------------------------

function clamps(): Family {
  const p = K.CLAMP_SIZES.map((D) => K.pClampDims(D))
  const s = K.CLAMP_SIZES.map((D) => K.saddleClampDims(D))
  const stub = (w: number) => Math.max(0.045, w + 0.03)
  const widths = p.map((c, i) => Math.max(stub(c.width), stub(s[i]!.width)) + 0.012)
  const xs = centres(widths, MARGIN, 1)
  const dP = Math.max(...p.map((c) => c.tabEnd + c.tube / 2 + c.cushion + c.thickness)) + 0.016
  const dS = Math.max(...s.map((c) => 2 * c.tabEnd)) + 0.016
  return {
    name: 'clamps',
    ru: 'Хомуты с подкладкой и скобы под трубы и жгуты 6–25 мм',
    en: 'Cushioned P-clamps and saddle clamps for tubes and bundles 6–25 mm',
    width: 2 * MARGIN + sum(widths),
    depth: 2 * MARGIN + dP + dS,
    height: Math.max(...p.map((c) => c.axisHeight + c.tube / 2 + c.cushion + c.thickness)),
    build(out, ctx, origin) {
      const lod = ctx.lod
      K.CLAMP_SIZES.forEach((D, i) => {
        const x = xs[i]!
        // Трубки до 12 мм — металлические, толще — жгуты в оболочке.
        const material: MaterialId = D <= 12 ? TUBE : CABLE
        const b = out.surface(material)
        const c = p[i]!
        // Лапка хомута — к +Z, петля — к −Z.
        const zp = -MARGIN - c.tabEnd - 0.004
        const L = stub(c.width)
        b.withTransform(origin, () => tube(b, [new Vector3(x - L / 2, c.axisHeight, zp), new Vector3(x + L / 2, c.axisHeight, zp)], c.tube / 2, { lod }))
        placePClamp(out, local(origin, x, 0, zp), D)
        const sc = s[i]!
        const zs = -MARGIN - dP - dS / 2
        const Ls = stub(sc.width)
        // Скоба прижимает трубу к поверхности: зазор 0,2 мм, чтобы трубка не лежала гранью в доске.
        b.withTransform(origin, () =>
          tube(b, [new Vector3(x - Ls / 2, sc.axisHeight + 0.0002, zs), new Vector3(x + Ls / 2, sc.axisHeight + 0.0002, zs)], sc.tube / 2, { lod }),
        )
        out.instance(HW.saddleClamp(D), local(origin, x, 0, zs))
      })
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Стяжки и бандажи на жгутах 6–40 мм
// ---------------------------------------------------------------------------------------------

/**
 * Жилы жгута диаметра D: 7 или 19 одинаковых жил с зазором в 2 % их диаметра (касающиеся жилы
 * дали бы общие рёбра сеток), подобранные так, чтобы жгут был ровно D.
 */
function bundleWires(D: number): { radii: number[]; gap: number } {
  const n = D <= 0.012 ? 7 : 19
  const r = D / (n === 7 ? 6 : 10)
  const guess = new Array<number>(n).fill(r)
  let envelope = 0
  buildMesh((b) => {
    envelope = cableBundle(b, [new Vector3(0, 0, 0), new Vector3(0.01, 0, 0)], guess, { lod: 3, gap: 0.04 * r }).radius
  })
  const k = D / 2 / envelope
  return { radii: guess.map((v) => v * k), gap: 0.04 * r * k }
}

function ties(): Family {
  const L = 0.16
  const rows = K.BUNDLE_SIZES.map((D) => {
    const t = K.cableTieDims(D)
    const l = K.lacingDims(D)
    return { D, axis: t.bundle / 2 + Math.max(t.thickness, l.cord) + 0.001, depth: t.bundle + 2 * t.head[1] + 0.02 }
  })
  const zs = centres(
    rows.map((r) => r.depth),
    -MARGIN,
    -1,
  )
  return {
    name: 'ties',
    ru: 'Жгуты 6–40 мм: пластмассовые стяжки и бандажи из нити',
    en: 'Bundles 6–40 mm: plastic cable ties and cord lacing',
    width: 2 * MARGIN + L,
    depth: 2 * MARGIN + sum(rows.map((r) => r.depth)),
    height: Math.max(...rows.map((r) => r.axis + r.D * 1e-3)),
    build(out, ctx, origin) {
      const lod = ctx.lod
      const wires = out.surface(CABLE)
      rows.forEach((r, i) => {
        const z = zs[i]!
        const D = r.D * 1e-3
        const { radii, gap } = bundleWires(D)
        wires.withTransform(origin, () => cableBundle(wires, [new Vector3(MARGIN, r.axis, z), new Vector3(MARGIN + L, r.axis, z)], radii, { lod, gap }))
        for (const f of [0.15, 0.4]) out.instance(HW.tie(r.D), local(origin, MARGIN + f * L, r.axis, z))
        for (const f of [0.65, 0.88]) out.instance(HW.lacing(r.D), local(origin, MARGIN + f * L, r.axis, z))
      })
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Петли, замки, ручки
// ---------------------------------------------------------------------------------------------

function hinges(): Family {
  const piano = PIANO_HINGE_LENGTHS.map((l) => ({ key: HW.pianoHinge(l), o: pianoHingeOptions(l) }))
  const butt = BUTT_HINGE_LENGTHS.map((l) => ({ key: HW.buttHinge(l), o: buttHingeOptions(l) }))
  const rows = [[piano[2]!], [piano[1]!, piano[0]!], [butt[1]!, butt[0]!]]
  const rowD = rows.map((row) => Math.max(...row.map((h) => 2 * h.o.leafWidth)) + 0.012)
  const zs = centres(rowD, -MARGIN, -1)
  const rowW = rows.map((row) => sum(row.map((h) => spanX(h.key) + 0.02)))
  return {
    name: 'hinges',
    ru: 'Петли: рояльные 100–400 мм и карточные 40 и 60 мм с головками оси',
    en: 'Hinges: piano 100–400 mm and butt 40 and 60 mm with pin heads',
    width: 2 * MARGIN + Math.max(...rowW),
    depth: 2 * MARGIN + sum(rowD),
    height: 0.008,
    build(out, _ctx, origin) {
      rows.forEach((row, r) => {
        const xs = centres(
          row.map((h) => spanX(h.key) + 0.02),
          MARGIN,
          1,
        )
        row.forEach((h, k) => out.instance(h.key, local(origin, xs[k]!, 0, zs[r]!)))
      })
    },
  }
}

function latches(): Family {
  const L = DRAW_LATCH.length
  const pitch = 1.25 * L
  const n = 3
  return {
    name: 'latches',
    ru: 'Рычажные замки с ответными частями',
    en: 'Draw latches with keepers',
    width: 2 * MARGIN + n * pitch,
    depth: 2 * MARGIN + DRAW_LATCH.width + 0.01,
    height: DRAW_LATCH.height * 1.2,
    build(out, _ctx, origin) {
      for (let i = 0; i < n; i++) placeDrawLatch(out, local(origin, MARGIN + 0.3 * L + i * pitch, 0, -MARGIN - DRAW_LATCH.width / 2 - 0.005))
    },
  }
}

function handles(): Family {
  const rows: UHandleSpan[][] = [
    [250, 150],
    [100, 60],
  ]
  const w = (s: UHandleSpan) => uHandleOptions(s).span + 2 * uHandleOptions(s).diameter + 0.025
  const rowD = rows.map((row) => Math.max(...row.map((s) => 2 * uHandleOptions(s).diameter)) + 0.016)
  const zs = centres(rowD, -MARGIN, -1)
  return {
    name: 'handles',
    ru: 'Скобы-ручки с пролётом 60–250 мм',
    en: 'U-handles, 60–250 mm span',
    width: 2 * MARGIN + Math.max(...rows.map((row) => sum(row.map(w)))),
    depth: 2 * MARGIN + sum(rowD),
    height: Math.max(...U_HANDLE_SPANS.map((s) => uHandleOptions(s).height)),
    build(out, _ctx, origin) {
      rows.forEach((row, r) => {
        const xs = centres(row.map(w), MARGIN, 1)
        row.forEach((span, k) => placeUHandle(out, local(origin, xs[k]!, 0, zs[r]!), span))
      })
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Органы управления: ручки, тумблеры, кнопки, лампы, предохранители
// ---------------------------------------------------------------------------------------------

function controls(): Family {
  const pitch = 0.042
  // Ряды спереди назад: ручки, тумблеры, кнопки и предохранители, лампы.
  const rowD = [0.05, 0.045, 0.04, 0.04]
  const zs = centres(rowD, -MARGIN, -1)
  return {
    name: 'controls',
    ru: 'Органы управления: рифлёные ручки и ручки с юбкой, тумблеры (вкл., выкл., со скобой), кнопки, держатели предохранителей, сигнальные лампы',
    en: 'Panel controls: fluted and skirted knobs, toggle switches (on, off, guarded), push buttons, fuse holders, indicator lamps',
    width: 2 * MARGIN + 4 * pitch,
    depth: 2 * MARGIN + sum(rowD),
    height: K.TOGGLE_SWITCH.guardHeight,
    build(out, _ctx, origin) {
      const x = (i: number) => MARGIN + (i + 0.5) * pitch
      const knobs = [...FLUTED_KNOB_SIZES.map((d) => HW.flutedKnob(d)), ...SKIRT_KNOB_SIZES.map((d) => HW.skirtKnob(d))]
      knobs.forEach((key, i) => out.instance(key, local(origin, x(i), 0, zs[0]!, [0, 35, -60, 120][i]! * DEG)))
      placeToggleSwitch(out, local(origin, x(0), 0, zs[1]!), { on: true })
      placeToggleSwitch(out, local(origin, x(1), 0, zs[1]!), { on: false })
      placeToggleSwitch(out, local(origin, x(2), 0, zs[1]!), { on: true, guard: true })
      placeToggleSwitch(out, local(origin, x(3), 0, zs[1]!), { on: false, guard: true })
      placePushButton(out, local(origin, x(0), 0, zs[2]!))
      placePushButton(out, local(origin, x(1), 0, zs[2]!))
      placeFuseHolder(out, local(origin, x(2), 0, zs[2]!))
      placeFuseHolder(out, local(origin, x(3), 0, zs[2]!))
      // Три лампы — между столбцами.
      for (let i = 0; i < 3; i++) placeLamp(out, local(origin, x(i) + pitch / 2, 0, zs[3]!))
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Раскладка доски
// ---------------------------------------------------------------------------------------------

const LEFT = [fasteners(), connectors(), fittings()]
const RIGHT = [rivets(), clamps(), ties(), hinges(), latches(), handles(), controls()]

interface Placed {
  family: Family
  x0: number
  z0: number
}

function column(families: readonly Family[], x0: number): Placed[] {
  let z = 0
  return families.map((family) => {
    const p = { family, x0, z0: z }
    z -= family.depth + GAP
    return p
  })
}

const leftWidth = Math.max(...LEFT.map((f) => f.width))
const PLACED: readonly Placed[] = [...column(LEFT, 0), ...column(RIGHT, leftWidth + COLUMN_GAP)]

function sample({ family: f, x0, z0 }: Placed): PartDef {
  return {
    id: `${MOUNT}.${f.name}`,
    name: { ru: f.ru, en: f.en },
    sources: [],
    confidence: 'D',
    fidelity: 'typical',
    mount: MOUNT,
    bounds: [x0, -PANEL, z0 - f.depth, x0 + f.width, f.height + 0.01, z0],
    build(out, ctx) {
      const b = out.surface(BOARD)
      b.withTransform(at(x0 + f.width / 2, -PANEL / 2, z0 - f.depth / 2), () =>
        roundedBox(b, { size: [f.width, PANEL, f.depth], radius: 0.0015, lod: ctx.lod }),
      )
      f.build(out, ctx, at(x0, 0, z0))
    },
  }
}

/** Образцы витрины фурнитуры (demo.hardware): по панели на семейство, прототипы — экземплярами. */
export const parts: PartDef[] = PLACED.map(sample)
