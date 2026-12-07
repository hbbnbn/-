import { renderGroup } from 'three/tsl'
import { describe, expect, it } from 'vitest'
import { DEG, R_EARTH_MEAN } from '../src/core/constants'
import {
  EARTHSHINE_RGB,
  EarthCapEnvironment,
  capFormFactor,
  earthAngularRadius,
  earthCapLuminance,
  earthshineNadirFactor,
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

  it('опорные значения досье 07: 0,8985 лицом к Земле, 0,301 боком, 0,102 на 120°, 0 от 161°', () => {
    const ff = (deg: number): number => capFormFactor(Math.cos(deg * DEG), ALPHA_350)
    const s = Math.sin(ALPHA_350)
    expect(ff(0)).toBeCloseTo(s * s, 12)
    expect(ff(0)).toBeCloseTo(0.8985, 3)
    expect(ff(30)).toBeCloseTo(0.784, 3)
    expect(ff(60)).toBeCloseTo(0.551, 3)
    expect(ff(90)).toBeCloseTo(0.301, 3)
    expect(ff(120)).toBeCloseTo(0.102, 3)
    expect(ff(150)).toBeCloseTo(0.006, 3)
    // Диск целиком под горизонтом площадки с β = 90° + α = 161,43°.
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
})

describe('яркость диска Земли', () => {
  it('g(z) повторяет таблицу досье 05, раздел 6.4', () => {
    const table: [number, number, number][] = [
      [0, 0.8984, 1e-4],
      [30, 0.7781, 1e-3],
      [60, 0.4492, 1e-4],
      [75, 0.2325, 1e-3],
      [85, 0.0803, 1e-6],
      [90, 0.018, 1e-6],
      [95, 0.002, 1e-6],
      [100, 0.00023, 1e-7],
      [105, 0, 0],
      [120, 0, 0],
      [180, 0, 0],
    ]
    for (const [z, g, tolerance] of table) {
      expect(Math.abs(earthshineNadirFactor(z * DEG) - g), `z = ${z}°`).toBeLessThanOrEqual(tolerance)
    }
    let previous = Infinity
    for (let z = 0; z <= 180; z += 0.5) {
      const g = earthshineNadirFactor(z * DEG)
      expect(g).toBeLessThanOrEqual(previous)
      previous = g
    }
  })

  it('освещённость площадки, обращённой к надиру, сходится с досье 05 (0,3 % ниже 35 852 лк)', () => {
    // Таблица досье считана при E_солнца = 132 604 лк и равномерной шапке; квадратура даёт на 0,3 % меньше.
    const luminance = earthCapLuminance(0, 0.3, 132604)
    const nadirIlluminance = Math.PI * luminance * 0.9012
    expect(nadirIlluminance / 35852).toBeCloseTo(0.997, 3)
    // При 128 000 лк, Солнце в зените: L = 0,3·128 000·(0,8984/0,9012)/π.
    expect(earthCapLuminance(0)).toBeCloseTo((0.3 * 128000 * (0.8984 / 0.9012)) / Math.PI, 6)
    expect(earthCapLuminance(110 * DEG)).toBe(0)
  })

  it('цвет света от Земли — единичной яркости и синий', () => {
    const [r, g, b] = EARTHSHINE_RGB
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeCloseTo(1, 12)
    expect(b).toBeGreaterThan(g)
    expect(g).toBeGreaterThan(r)
  })
})

describe('узел окружения', () => {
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
  })

  it('фону — отдельный узел на тех же униформах', () => {
    const cap = new EarthCapEnvironment()
    const background = cap.backgroundNode()
    expect(background).not.toBe(cap.node)
    expect(background.isNode).toBe(true)
  })
})
