import { describe, expect, it } from 'vitest'
import { BUDGETS } from '../src/render/budgets'
import { QUALITY, type QualityName } from '../src/render/quality'
import {
  CASCADE_BLEND,
  SUN_ANGULAR_RADIUS,
  cascadeRanges,
  cascadeTexel,
  diskFraction,
  edgeWidth1090,
  frustumTangents,
  kernelRadius,
  levelAt,
  levelWeight,
  mapWidth,
  marginTexels,
  maxKernelTexels,
  penumbraWidth1090,
  sliceDiameter,
  snap,
  stationTexel,
  vogelEdgeWidth1090,
} from '../src/render/shadowMath'

const PRESETS = Object.keys(QUALITY) as QualityName[]

describe('полутень от солнечного диска', () => {
  it('доля диска по одну сторону прямой совпадает с численным интегралом', () => {
    expect(diskFraction(-1)).toBe(0)
    expect(diskFraction(0)).toBeCloseTo(0.5, 12)
    expect(diskFraction(1)).toBeCloseTo(1, 12)
    expect(diskFraction(-3)).toBe(0)
    expect(diskFraction(3)).toBeCloseTo(1, 12)
    for (const u of [-0.9, -0.5, -0.1, 0.3, 0.687, 0.95]) {
      // Площадь части единичного круга левее x = u, делённая на π: сумма полосок 2√(1 − x²)·dx.
      const steps = 20000
      let area = 0
      for (let i = 0; i < steps; i++) {
        const x = -1 + ((i + 0.5) / steps) * (u + 1)
        area += 2 * Math.sqrt(1 - x * x) * ((u + 1) / steps)
      }
      expect(diskFraction(u), String(u)).toBeCloseTo(area / Math.PI, 5)
      expect(diskFraction(u) + diskFraction(-u), String(u)).toBeCloseTo(1, 12)
    }
  })

  it('ширина 10–90 % у заслонки в 2 и 0,2 м: 12,79 и 1,279 мм, пропорционально высоте', () => {
    expect(SUN_ANGULAR_RADIUS).toBeCloseTo((0.2666 * Math.PI) / 180, 8)
    expect(penumbraWidth1090(2)).toBeCloseTo(0.012788, 6)
    expect(penumbraWidth1090(0.2)).toBeCloseTo(0.0012788, 7)
    expect(penumbraWidth1090(2) / penumbraWidth1090(0.2)).toBeCloseTo(10, 10)
    // Края полутени лежат там, где открыто 10 и 90 % диска.
    const u90 = penumbraWidth1090(1) / (2 * Math.tan(SUN_ANGULAR_RADIUS))
    expect(u90).toBeCloseTo(0.687, 3)
    expect(diskFraction(u90)).toBeCloseTo(0.9, 9)
    expect(diskFraction(-u90)).toBeCloseTo(0.1, 9)
  })

  it('диск Фогеля при случайном повороте даёт край, как сплошной диск', () => {
    const solid = 2 * (penumbraWidth1090(1) / (2 * Math.tan(SUN_ANGULAR_RADIUS)))
    expect(vogelEdgeWidth1090(4000)).toBeCloseTo(solid, 3)
    for (const n of [16, 24, 32]) expect(Math.abs(vogelEdgeWidth1090(n) / solid - 1), String(n)).toBeLessThan(0.01)
  })
})

describe('ядро фильтра', () => {
  it('предел ядра растёт с числом выборок как √n', () => {
    expect(maxKernelTexels(32)).toBeCloseTo(5 * Math.sqrt(32 / Math.PI), 12)
    expect(maxKernelTexels(128) / maxKernelTexels(32)).toBeCloseTo(2, 12)
  })

  it('радиус ядра: физический между текселем и пределом выборок, иначе прижат к пределу', () => {
    const texel = 0.001
    const tan = Math.tan(SUN_ANGULAR_RADIUS)
    // 1 м: 4,65 мм — между 1 мм и 15,96 мм.
    expect(kernelRadius(1, texel, 32)).toBeCloseTo(tan, 12)
    // 0,1 м: 0,47 мм — уже текселя.
    expect(kernelRadius(0.1, texel, 32)).toBeCloseTo(texel, 12)
    expect(kernelRadius(0, texel, 32)).toBeCloseTo(texel, 12)
    // 10 м: 46,5 мм — шире, чем выдерживают 32 выборки.
    expect(kernelRadius(10, texel, 32)).toBeCloseTo(maxKernelTexels(32) * texel, 12)
    // Монотонно по высоте заслонки.
    let last = 0
    for (let d = 0; d <= 10; d += 0.05) {
      const r = kernelRadius(d, texel, 16)
      expect(r).toBeGreaterThanOrEqual(last)
      last = r
    }
  })
})

describe('охват каскадов', () => {
  it('тангенсы поля зрения', () => {
    const [tx, ty] = frustumTangents(90, 2)
    expect(ty).toBeCloseTo(1, 12)
    expect(tx).toBeCloseTo(2, 12)
    expect(frustumTangents(90, 2, 2)[1]).toBeCloseTo(0.5, 12)
    // С приёмником — пишет в него и возвращает его же.
    const out: [number, number] = [0, 0]
    expect(frustumTangents(90, 2, 1, out)).toBe(out)
    expect(out[0]).toBeCloseTo(2, 12)
  })

  it('поперечник среза — наибольшее расстояние между его вершинами', () => {
    const corners = (a: number, b: number, tx: number, ty: number): number[][] => {
      const out: number[][] = []
      for (const z of [a, b]) for (const sx of [-1, 1]) for (const sy of [-1, 1]) out.push([sx * z * tx, sy * z * ty, -z])
      return out
    }
    for (const [fov, aspect] of [
      [50, 16 / 9],
      [45, 1],
      [10, 2.4],
      [120, 16 / 9],
    ] as const) {
      const [tx, ty] = frustumTangents(fov, aspect)
      for (const [a, b] of [
        [0.01, 1.2],
        [1.08, 4],
        [3.6, 12],
        [5, 5.5],
      ] as const) {
        const pts = corners(a, b, tx, ty)
        let best = 0
        for (const p of pts) for (const q of pts) best = Math.max(best, Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!))
        expect(sliceDiameter(a, b, tx, ty), `${fov} ${a}–${b}`).toBeCloseTo(best, 9)
      }
    }
  })

  it('квадрат со стороной в поперечник накрывает проекцию среза при любом направлении света', () => {
    const [tx, ty] = frustumTangents(50, 16 / 9)
    const a = 1.08
    const b = 4
    const side = sliceDiameter(a, b, tx, ty)
    let seed = 7
    const random = (): number => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    for (let trial = 0; trial < 200; trial++) {
      // Случайный базис света: z — направление, x и y — оси карты.
      const z = [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1]
      const zl = Math.hypot(z[0]!, z[1]!, z[2]!)
      const zn = z.map((v) => v / zl)
      const helper = Math.abs(zn[1]!) < 0.9 ? [0, 1, 0] : [1, 0, 0]
      const x = [
        helper[1]! * zn[2]! - helper[2]! * zn[1]!,
        helper[2]! * zn[0]! - helper[0]! * zn[2]!,
        helper[0]! * zn[1]! - helper[1]! * zn[0]!,
      ]
      const xl = Math.hypot(x[0]!, x[1]!, x[2]!)
      const xn = x.map((v) => v / xl)
      const yn = [zn[1]! * xn[2]! - zn[2]! * xn[1]!, zn[2]! * xn[0]! - zn[0]! * xn[2]!, zn[0]! * xn[1]! - zn[1]! * xn[0]!]
      let minX = Infinity
      let maxX = -Infinity
      let minY = Infinity
      let maxY = -Infinity
      for (const depth of [a, b])
        for (const sx of [-1, 1])
          for (const sy of [-1, 1]) {
            const p = [sx * depth * tx, sy * depth * ty, -depth]
            const px = p[0]! * xn[0]! + p[1]! * xn[1]! + p[2]! * xn[2]!
            const py = p[0]! * yn[0]! + p[1]! * yn[1]! + p[2]! * yn[2]!
            minX = Math.min(minX, px)
            maxX = Math.max(maxX, px)
            minY = Math.min(minY, py)
            maxY = Math.max(maxY, py)
          }
      expect(maxX - minX).toBeLessThanOrEqual(side + 1e-9)
      expect(maxY - minY).toBeLessThanOrEqual(side + 1e-9)
    }
  })

  it('поле под ядро: ровно margin текселей с каждой стороны', () => {
    expect(marginTexels(32)).toBe(17)
    expect(marginTexels(16)).toBe(13)
    const span = 3.7
    const size = 2048
    const margin = marginTexels(32)
    const width = mapWidth(span, size, margin)
    expect((width - span) / 2 / (width / size)).toBeCloseTo(margin, 9)
  })

  it('пределы каскадов включают полосу перехода из предыдущего', () => {
    const ranges = cascadeRanges([1.2, 4, 12], 0.01)
    expect(ranges.length).toBe(3)
    expect(ranges[0]![0]).toBeCloseTo(0.01, 12)
    expect(ranges[0]![1]).toBeCloseTo(1.2, 12)
    expect(ranges[1]![0]).toBeCloseTo(1.2 * (1 - CASCADE_BLEND), 12)
    expect(ranges[1]![1]).toBeCloseTo(4, 12)
    expect(ranges[2]![0]).toBeCloseTo(4 * (1 - CASCADE_BLEND), 12)
    expect(ranges[2]![1]).toBeCloseTo(12, 12)
  })

  it('веса уровней в сумме дают 1 на любой глубине, и каскад весит только внутри своих пределов', () => {
    for (const name of PRESETS) {
      const splits = QUALITY[name].shadow.splits
      const ranges = cascadeRanges(splits, 0)
      for (let z = 0; z < 60; z += 0.013) {
        let sum = 0
        for (let k = 0; k <= splits.length; k++) {
          const w = levelWeight(z, k, splits)
          expect(w, `${name} ${k} ${z}`).toBeGreaterThanOrEqual(0)
          expect(w, `${name} ${k} ${z}`).toBeLessThanOrEqual(1)
          if (k < splits.length && (z < ranges[k]![0] || z > ranges[k]![1])) expect(w, `${name} ${k} ${z}`).toBe(0)
          sum += w
        }
        expect(sum, `${name} ${z}`).toBeCloseTo(1, 9)
      }
      // За последним каскадом — только карта комплекса.
      expect(levelWeight(splits[splits.length - 1]! + 0.01, splits.length, splits)).toBe(1)
    }
  })

  it('уровень по глубине вида', () => {
    const splits = QUALITY.high.shadow.splits
    expect(levelAt(0.6, splits)).toBe(0)
    expect(levelAt(2.5, splits)).toBe(1)
    expect(levelAt(30, splits)).toBe(2)
    // В середине полосы перехода веса равны; берётся первый из равных.
    expect(levelAt(1.2 * (1 - CASCADE_BLEND / 2), splits)).toBe(0)
    expect(levelAt(1.19, splits)).toBe(1)
  })

  it('привязка к сетке текселей', () => {
    expect(snap(1.26, 0.5)).toBeCloseTo(1.5, 12)
    expect(snap(-0.74, 0.5)).toBeCloseTo(-0.5, 12)
    expect(snap(3 * 0.0011, 0.0011)).toBeCloseTo(3 * 0.0011, 15)
  })
})

describe('пресеты теней', () => {
  it('тексели при камере 50° и кадре 16:9 — как в комментариях quality.ts', () => {
    const near = 0.01
    const mm = (v: number): number => v * 1000
    expect(mm(cascadeTexel(QUALITY.high.shadow, 0, 50, 16 / 9, near))).toBeCloseTo(1.133, 2)
    expect(mm(cascadeTexel(QUALITY.high.shadow, 1, 50, 16 / 9, near))).toBeCloseTo(3.778, 2)
    expect(mm(cascadeTexel(QUALITY.low.shadow, 0, 50, 16 / 9, near))).toBeCloseTo(1.131, 2)
    expect(mm(cascadeTexel(QUALITY.medium.shadow, 2, 50, 16 / 9, near))).toBeCloseTo(11.31, 1)
    expect(mm(cascadeTexel(QUALITY.ultra.shadow, 0, 50, 16 / 9, near))).toBeCloseTo(0.562, 2)
    expect(mm(stationTexel(QUALITY.high.shadow, 18))).toBeCloseTo(36000 / (4096 - 34), 6)
    expect(mm(stationTexel(QUALITY.low.shadow, 18))).toBeCloseTo(36000 / (2048 - 26), 6)
  })

  it('каждый каскад мельче следующего и мельче карты комплекса', () => {
    for (const name of PRESETS) {
      const preset = QUALITY[name].shadow
      let last = 0
      for (let k = 0; k < preset.splits.length; k++) {
        const texel = cascadeTexel(preset, k, 50, 16 / 9, 0.01)
        expect(texel, `${name} ${k}`).toBeGreaterThan(last)
        last = texel
      }
      expect(last, name).toBeLessThan(stationTexel(preset, 18))
      for (let k = 1; k < preset.splits.length; k++) expect(preset.splits[k]!, name).toBeGreaterThan(preset.splits[k - 1]!)
    }
  })

  it('карты теней занимают не больше пятой части бюджета памяти, «Низкий» — самый дешёвый', () => {
    const bytes = (name: QualityName): number => {
      const p = QUALITY[name].shadow
      // 8 байт на тексель: глубина и цветовой буфер прохода.
      return (p.splits.length * p.cascadeSize ** 2 + p.stationSize ** 2) * 8
    }
    for (const name of PRESETS) expect(bytes(name), name).toBeLessThanOrEqual(BUDGETS[name].memoryTotal / 5)
    for (const name of PRESETS) expect(bytes('low'), name).toBeLessThanOrEqual(bytes(name))
    expect(bytes('low')).toBe(96 * 1024 * 1024)
    expect(bytes('high')).toBe(192 * 1024 * 1024)
  })
})

describe('ширина профиля края', () => {
  it('линейный переход от 0 до 1 на отрезке 1 м даёт 0,8 м', () => {
    const xs: number[] = []
    const fs: number[] = []
    for (let i = 0; i <= 300; i++) {
      const x = -1 + i * 0.01
      xs.push(x)
      fs.push(Math.max(0, Math.min(1, x)))
    }
    expect(edgeWidth1090(xs, fs)).toBeCloseTo(0.8, 9)
  })

  it('при нескольких пересечениях уровня берётся самая широкая оценка', () => {
    const xs = [0, 1, 2, 3, 4, 5, 6, 7]
    const fs = [0, 0.15, 0.05, 0.5, 0.95, 0.85, 1, 1]
    // 10 % — между 0 и 1 (первое со стороны тени), 90 % — между 5 и 6 (первое со стороны света).
    const x10 = 0 + 0.1 / 0.15
    const x90 = 5 + 0.05 / 0.15
    expect(edgeWidth1090(xs, fs)).toBeCloseTo(x90 - x10, 12)
  })

  it('профиль, не доходящий до 90 %, даёт NaN', () => {
    expect(edgeWidth1090([0, 1, 2], [0, 0.5, 0.6])).toBeNaN()
  })
})
