import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { BUDGETS } from '../src/render/budgets'
import { QUALITY, type QualityName } from '../src/render/quality'
import {
  CASCADE_BLEND,
  HANDOFF_START,
  SUN_ANGULAR_RADIUS,
  cascadeRanges,
  cascadeTexel,
  cascadeUseful,
  diskFraction,
  edgeMiddle,
  edgeWidth1090,
  frustumTangents,
  handoffShare,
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
import { shadowAreaRadius } from '../src/render/sunShadow'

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

  it('каскад отдаёт фрагмент карте комплекса у предела своего ядра, плавно', () => {
    const texel = 0.001
    const limit = maxKernelTexels(32) * texel
    const complex = 0.005
    // Карта комплекса мелкая: до 80 % предела — только каскад, от предела — только она, между — линейно.
    expect(handoffShare(0.5 * limit, texel, 32, complex)).toBe(0)
    expect(handoffShare(HANDOFF_START * limit, texel, 32, complex)).toBe(0)
    expect(handoffShare(limit, texel, 32, complex)).toBe(1)
    expect(handoffShare(3 * limit, texel, 32, complex)).toBe(1)
    expect(handoffShare(0.9 * limit, texel, 32, complex)).toBeCloseTo(0.5, 12)
    for (const c of [complex, 0.9 * limit, 2 * limit]) {
      let last = 0
      for (let r = 0; r <= 3 * limit; r += limit / 200) {
        const s = handoffShare(r, texel, 32, c)
        expect(s, `${c} ${r}`).toBeGreaterThanOrEqual(last)
        last = s
      }
      expect(last, String(c)).toBe(1)
    }
    // Тексель карты комплекса между 80 % предела и пределом: переход — от её текселя до предела.
    expect(handoffShare(0.85 * limit, texel, 32, 0.9 * limit)).toBe(0)
    expect(handoffShare(0.95 * limit, texel, 32, 0.9 * limit)).toBeCloseTo(0.5, 12)
    // Карта комплекса грубее предела каскада: переход — от предела каскада до её текселя.
    const coarse = 2 * limit
    expect(handoffShare(limit, texel, 32, coarse)).toBe(0)
    expect(handoffShare(1.5 * limit, texel, 32, coarse)).toBeCloseTo(0.5, 12)
    expect(handoffShare(coarse, texel, 32, coarse)).toBe(1)
  })

  it('с передачей карте комплекса ядро физическое до предела карты комплекса на всех пресетах', () => {
    for (const name of PRESETS) {
      const preset = QUALITY[name].shadow
      const samples = preset.filterSamples
      for (const fov of [45, 50, 70]) {
        for (const radius of [4, 10.5, 20]) {
          const complex = stationTexel(preset, radius)
          const complexLimit = maxKernelTexels(samples) * complex
          for (let k = 0; k < preset.splits.length; k++) {
            const texel = cascadeTexel(preset, k, fov, 16 / 9, 0.01)
            if (!cascadeUseful(texel, complex)) continue
            // Средний радиус ядра фрагмента: ядро каскада (прижатое к [тексель; предел]) и ядро карты
            // комплекса (прижатое к [её тексель; её предел]) с долей передачи; при физическом радиусе
            // от текселя каскада до предела карты комплекса.
            const limit = maxKernelTexels(samples) * texel
            for (let physical = texel; physical <= complexLimit; physical *= 1.05) {
              const share = handoffShare(physical, texel, samples, complex)
              const inCascade = Math.min(Math.max(physical, texel), limit)
              const inComplex = Math.min(Math.max(physical, complex), complexLimit)
              const effective = (1 - share) * inCascade + share * inComplex
              expect(effective / physical, `${name} ${fov}° r=${radius} каскад ${k} ${physical}`).toBeCloseTo(1, 9)
            }
          }
        }
      }
    }
  })
})

describe('область карты комплекса', () => {
  const material = new MeshBasicNodeMaterial()

  it('шар вокруг центра масс накрывает все детали с запасом, с округлением до 0,5 м', () => {
    const root = new Group()
    const mount = new Group()
    mount.position.set(10, 0, 0)
    mount.rotation.z = Math.PI / 2
    root.add(mount)
    // Куб 2 м в узле: центр в (10, 0, 3) осей корня, полудиагональ √3.
    const box = new Mesh(new BoxGeometry(2, 2, 2), material)
    box.position.set(0, 0, 3)
    box.castShadow = true
    mount.add(box)
    const centre = new Vector3(4, 0, 0)
    const expected = Math.hypot(6, 0, 3) + Math.sqrt(3)
    const radius = shadowAreaRadius(root, centre)
    expect(radius).toBeGreaterThanOrEqual(expected + 1)
    expect(radius).toBeLessThanOrEqual(expected + 1.5)
    expect(Math.round(radius * 2)).toBe(radius * 2)
    // Положение самого корня в сцене не влияет: считается в его осях.
    root.position.set(100, -50, 7)
    root.rotation.y = 1
    expect(shadowAreaRadius(root, centre)).toBe(radius)
  })

  it('экземпляры учитываются по всем копиям; объекты без теней и пустой корень — нет', () => {
    const root = new Group()
    const instanced = new InstancedMesh(new BoxGeometry(1, 1, 1), material, 2)
    instanced.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, 0))
    instanced.setMatrixAt(1, new Matrix4().makeTranslation(0, 12, 0))
    instanced.receiveShadow = true
    root.add(instanced)
    const ghost = new Mesh(new BoxGeometry(1, 1, 1), material)
    ghost.position.set(40, 0, 0)
    root.add(ghost)
    const radius = shadowAreaRadius(root, new Vector3())
    expect(radius).toBeGreaterThanOrEqual(12 + Math.sqrt(3) / 2 + 1)
    expect(radius).toBeLessThan(20)
    expect(shadowAreaRadius(new Group(), new Vector3())).toBe(2)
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

  it('каждый каскад мельче следующего, и с кораблями (r = 20 м) каждый стоит своего прохода', () => {
    for (const name of PRESETS) {
      const preset = QUALITY[name].shadow
      let last = 0
      for (let k = 0; k < preset.splits.length; k++) {
        for (const fov of [45, 50]) {
          expect(cascadeUseful(cascadeTexel(preset, k, fov, 16 / 9, 0.01), stationTexel(preset, 20)), `${name} ${k} ${fov}°`).toBe(true)
        }
        const texel = cascadeTexel(preset, k, 50, 16 / 9, 0.01)
        expect(texel, `${name} ${k}`).toBeGreaterThan(last)
        last = texel
      }
      for (let k = 1; k < preset.splits.length; k++) expect(preset.splits[k]!, name).toBeGreaterThan(preset.splits[k - 1]!)
    }
  })

  it('каскад рисуется, только если он мельче карты комплекса хотя бы в 1,25 раза', () => {
    expect(cascadeUseful(0.008, 0.01)).toBe(true)
    expect(cascadeUseful(0.0081, 0.01)).toBe(false)
    expect(cascadeUseful(0.012, 0.01)).toBe(false)
  })

  it('у одного «Салюта» (r = 10,5 м) третий каскад «Среднего» и «Ультра» не рисуется, первые два — рисуются', () => {
    for (const name of ['medium', 'ultra'] as const) {
      const preset = QUALITY[name].shadow
      const complex = stationTexel(preset, 10.5)
      // При 45° (как у приложения) он мельче карты комплекса всего на 3,5 %, при 50° — крупнее.
      for (const fov of [45, 50]) {
        expect(cascadeUseful(cascadeTexel(preset, 2, fov, 16 / 9, 0.01), complex), `${name} ${fov}°`).toBe(false)
        expect(cascadeUseful(cascadeTexel(preset, 1, fov, 16 / 9, 0.01), complex), `${name} ${fov}°`).toBe(true)
      }
    }
    for (const name of ['low', 'high'] as const) {
      const preset = QUALITY[name].shadow
      for (let k = 0; k < preset.splits.length; k++) {
        expect(cascadeUseful(cascadeTexel(preset, k, 45, 16 / 9, 0.01), stationTexel(preset, 10.5)), `${name} ${k}`).toBe(true)
      }
    }
  })

  it('карты теней занимают не больше десятой части бюджета памяти, «Низкий» — самый дешёвый', () => {
    const bytes = (name: QualityName): number => {
      const p = QUALITY[name].shadow
      // 4 байта на тексель: только глубина (цветового буфера у карт нет, решение Р11).
      return (p.splits.length * p.cascadeSize ** 2 + p.stationSize ** 2) * 4
    }
    for (const name of PRESETS) expect(bytes(name), name).toBeLessThanOrEqual(BUDGETS[name].memoryTotal / 10)
    for (const name of PRESETS) expect(bytes('low'), name).toBeLessThanOrEqual(bytes(name))
    expect(bytes('low')).toBe(48 * 1024 * 1024)
    expect(bytes('high')).toBe(96 * 1024 * 1024)
    expect(bytes('ultra')).toBe(256 * 1024 * 1024)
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

  it('середина края — уровень 50 %, при шуме — между крайними пересечениями', () => {
    expect(edgeMiddle([0, 1, 2, 3], [0, 0.2, 0.8, 1])).toBeCloseTo(1.5, 12)
    // Пересечения на 1,5 и на 3,5 (шум возвращает профиль ниже 50 %): середина между ними.
    expect(edgeMiddle([0, 1, 2, 3, 4, 5], [0, 0.25, 0.75, 0.25, 0.75, 1])).toBeCloseTo(2.5, 12)
    expect(edgeMiddle([0, 1, 2], [0, 0.2, 0.4])).toBeNaN()
  })
})
