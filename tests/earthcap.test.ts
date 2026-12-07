import { renderGroup } from 'three/tsl'
import { describe, expect, it } from 'vitest'
import { DEG, R_EARTH_MEAN } from '../src/core/constants'
import {
  EARTHSHINE_RGB,
  EarthCapEnvironment,
  capEdgeHalfWidth,
  capEnvironmentFactor,
  capFormFactor,
  earthAngularRadius,
} from '../src/render/earthCap'

/**
 * Форм-фактор диска численно: интеграл max(0, n·ω)/π по направлениям ω внутри диска. Направление
 * задаётся углом θ от центра диска и азимутом φ; интеграл по φ взят точно, по θ — суммой полосок.
 */
function numericFormFactor(cosBeta: number, alpha: number, steps = 20000): number {
  const sinBeta = Math.sqrt(Math.max(0, 1 - cosBeta * cosBeta))
  const dt = alpha / steps
  let sum = 0
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) * dt
    // n·ω = A + B·cos φ.
    const a = cosBeta * Math.cos(t)
    const b = sinBeta * Math.sin(t)
    let ring: number
    if (a >= b) ring = 2 * Math.PI * a
    else if (a <= -b) ring = 0
    else {
      const phi = Math.acos(-a / b)
      ring = 2 * (a * phi + b * Math.sin(phi))
    }
    sum += ring * Math.sin(t) * dt
  }
  return sum / Math.PI
}

const ALPHA_350 = earthAngularRadius(R_EARTH_MEAN + 350e3)
const luma = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b

describe('диск Земли: форм-фактор', () => {
  it('угловой радиус Земли совпадает с досье 05 (71,43° на 350 км, 72,75° на 300 км)', () => {
    expect(ALPHA_350 / DEG).toBeCloseTo(71.43, 2)
    expect(earthAngularRadius(R_EARTH_MEAN + 300e3) / DEG).toBeCloseTo(72.75, 1)
    expect(earthAngularRadius(R_EARTH_MEAN) / DEG).toBeCloseTo(90, 9)
    expect(earthAngularRadius(R_EARTH_MEAN * 0.5) / DEG).toBeCloseTo(90, 9)
  })

  it('замкнутая формула совпадает с численным интегралом на разных высотах', () => {
    let worst = 0
    for (const altitude of [300e3, 350e3, 420e3, 1000e3, 35786e3]) {
      const alpha = earthAngularRadius(R_EARTH_MEAN + altitude)
      for (let deg = 0; deg <= 180; deg += 2.5) {
        const c = Math.cos(deg * DEG)
        worst = Math.max(worst, Math.abs(capFormFactor(c, alpha) - numericFormFactor(c, alpha)))
      }
    }
    expect(worst).toBeLessThan(1e-6)
  })

  it('таблица досье 07 (раздел 5.1) на 0, 30, 60, 90, 120 и 150°, ноль от 161°', () => {
    const ff = (deg: number): number => capFormFactor(Math.cos(deg * DEG), ALPHA_350)
    const table: [number, number][] = [
      [0, 0.8985],
      [30, 0.784],
      [60, 0.551],
      [90, 0.301],
      [120, 0.102],
      [150, 0.006],
    ]
    for (const [deg, value] of table) expect(ff(deg), `${deg}°`).toBeCloseTo(value, 3)
    const s = Math.sin(ALPHA_350)
    expect(ff(0)).toBeCloseTo(s * s, 12)
    // Диск целиком под горизонтом площадки с β = 90° + α = 161,43°.
    expect(ff(161)).toBeLessThan(1e-5)
    expect(ff(161.5)).toBe(0)
    expect(ff(162)).toBe(0)
    expect(ff(180)).toBe(0)
    // Отношение «боком / лицом» — как в таблице досье 05 (0,336 с неравномерной шапкой).
    expect(ff(90) / ff(0)).toBeCloseTo(0.3347, 3)
  })

  it('ветви формулы сшиты без скачка и спада к нулю', () => {
    const s = Math.sin(ALPHA_350)
    for (const k2 of [2e-4, 1e-4, 5e-5]) {
      const c = Math.sqrt((1 - k2) * s * s)
      expect(Math.abs(capFormFactor(c, ALPHA_350) - numericFormFactor(c, ALPHA_350))).toBeLessThan(1e-8)
      expect(Math.abs(capFormFactor(-c, ALPHA_350) - numericFormFactor(-c, ALPHA_350))).toBeLessThan(1e-8)
    }
    let previous = Infinity
    for (let deg = 0; deg <= 180; deg += 0.25) {
      const v = capFormFactor(Math.cos(deg * DEG), ALPHA_350)
      expect(v).toBeLessThanOrEqual(previous + 1e-12)
      expect(v).toBeGreaterThanOrEqual(0)
      previous = v
    }
  })

  it('крайние угловые радиусы: нет диска — ноль, полнеба — (1 + cos β)/2', () => {
    for (let deg = 0; deg <= 180; deg += 15) {
      const c = Math.cos(deg * DEG)
      expect(capFormFactor(c, 0)).toBe(0)
      expect(capFormFactor(c, -0.1)).toBe(0)
      expect(capFormFactor(c, Math.PI / 2), `${deg}°`).toBeCloseTo((1 + c) / 2, 12)
      expect(capFormFactor(c, 2)).toBeCloseTo((1 + c) / 2, 12)
    }
  })
})

describe('диск Земли в отражениях', () => {
  it('размытие края растёт с шероховатостью: 0,004 рад у зеркала, 1,204 рад у матового', () => {
    expect(capEdgeHalfWidth(0)).toBeCloseTo(0.004, 4)
    expect(capEdgeHalfWidth(1)).toBeCloseTo(1.204, 12)
    let previous = 0
    for (let r = 0; r <= 1; r += 0.05) {
      const w = capEdgeHalfWidth(r)
      expect(w).toBeGreaterThan(previous)
      previous = w
    }
  })

  it('матовый (r = 1) видит форм-фактор, зеркало (r = 0) — диск с краем на угле α', () => {
    for (let deg = 0; deg <= 180; deg += 5) {
      const c = Math.cos(deg * DEG)
      expect(capEnvironmentFactor(c, ALPHA_350, 1)).toBeCloseTo(capFormFactor(c, ALPHA_350), 12)
    }
    const w = capEdgeHalfWidth(0)
    const mirror = (beta: number): number => capEnvironmentFactor(Math.cos(beta), ALPHA_350, 0)
    expect(mirror(0)).toBe(1)
    expect(mirror(ALPHA_350 - w * 1.01)).toBe(1)
    expect(mirror(ALPHA_350)).toBeCloseTo(0.5, 6)
    expect(mirror(ALPHA_350 + w * 1.01)).toBe(0)
    expect(mirror(Math.PI)).toBe(0)
  })

  it('при любой шероховатости картина спадает от центра диска и лежит в [0; 1]', () => {
    for (const r of [0, 0.05, 0.2, 0.35, 0.5, 0.75, 1]) {
      let previous = Infinity
      for (let deg = 0; deg <= 180; deg += 0.5) {
        const v = capEnvironmentFactor(Math.cos(deg * DEG), ALPHA_350, r)
        expect(v, `r = ${r}, ${deg}°`).toBeLessThanOrEqual(previous + 1e-12)
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(1)
        previous = v
      }
    }
  })
})

describe('узел окружения', () => {
  it('цвет света от Земли — единичной яркости и синий', () => {
    const [r, g, b] = EARTHSHINE_RGB
    expect(luma(r, g, b)).toBeCloseTo(1, 12)
    expect(b).toBeGreaterThan(g)
    expect(g).toBeGreaterThan(r)
  })

  it('до первых данных: диск на 350 км под ногами и тёмный', () => {
    const cap = new EarthCapEnvironment()
    expect(cap.angularRadius).toBeCloseTo(ALPHA_350, 12)
    expect(cap.direction.toArray()).toEqual([0, -1, 0])
    expect(cap.radiance.toArray()).toEqual([0, 0, 0])
  })

  it('все униформы в группе renderGroup, свойства меняют их значения на месте', () => {
    const cap = new EarthCapEnvironment()
    for (const u of Object.values(cap.uniforms)) expect(u.groupNode).toBe(renderGroup)
    expect(cap.direction).toBe(cap.uniforms.direction.value)
    expect(cap.radiance).toBe(cap.uniforms.radiance.value)
    cap.angularRadius = 1.2
    expect(cap.uniforms.angularRadius.value).toBe(1.2)
    expect(cap.formFactor(1)).toBeCloseTo(Math.sin(1.2) ** 2, 12)
    cap.setLuminance(1000, 0.5)
    expect(cap.radiance.r).toBeCloseTo(EARTHSHINE_RGB[0] * 500, 9)
    expect(cap.radiance.b).toBeCloseTo(EARTHSHINE_RGB[2] * 500, 9)
    cap.setLuminance(1000, 0.5, [1, 1, 1])
    expect(cap.radiance.toArray()).toEqual([500, 500, 500])
  })

  it('update берёт направление, угловой радиус и яркость в кд/м², не заменяя объекты', () => {
    const cap = new EarthCapEnvironment()
    const { direction, radiance } = cap
    const alpha = earthAngularRadius(R_EARTH_MEAN + 1000e3)
    cap.update({ direction: { x: 0, y: -3, z: 4 }, angularRadius: alpha, radiance: 11000 }, 2.5e-5)
    expect(cap.direction).toBe(direction)
    expect(cap.radiance).toBe(radiance)
    expect(cap.direction.x).toBe(0)
    expect(cap.direction.y).toBeCloseTo(-0.6, 12)
    expect(cap.direction.z).toBeCloseTo(0.8, 12)
    expect(cap.angularRadius).toBe(alpha)
    expect(luma(radiance.r, radiance.g, radiance.b)).toBeCloseTo(11000 * 2.5e-5, 12)
    cap.update({ direction: { x: 0, y: -1, z: 0 }, angularRadius: alpha, radiance: 0 }, 2.5e-5)
    expect(cap.radiance.toArray()).toEqual([0, 0, 0])
  })

  it('фону — отдельный узел на тех же униформах', () => {
    const cap = new EarthCapEnvironment()
    const background = cap.backgroundNode()
    expect(cap.node.isNode).toBe(true)
    expect(background).not.toBe(cap.node)
    expect(background.isNode).toBe(true)
  })
})
