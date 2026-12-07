import type { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { MATERIALS, MATERIAL_IDS, type MaterialId, type MaterialScales, type MaterialSpec, isMaterialId, materialSpec } from '../src/materials/ids'
import { disposeMaterials, getMaterial } from '../src/materials/library'

/** Яркость по Rec. 709 из линейных значений. */
function lin(c: number): number {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const channels = (hex: number): [number, number, number] => [lin((hex >> 16) & 255), lin((hex >> 8) & 255), lin(hex & 255)]
const luma = (hex: number): number => {
  const [r, g, b] = channels(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const spec = (id: string): MaterialSpec => materialSpec(id as MaterialId)
const hex6 = (n: number): string => n.toString(16).padStart(6, '0')

/** Идентификаторы, существовавшие до правки по досье 08: их нельзя ни переименовывать, ни удалять (на них ссылаются детали). */
const EXISTING_IDS = [
  'mock.hull', 'mock.solar', 'mock.metal', 'mock.dark',
  'paint.white', 'paint.white.gloss', 'paint.grey.light', 'paint.grey.dark', 'paint.black', 'paint.red', 'paint.orange', 'paint.yellow', 'paint.green',
  'metal.aluminium', 'metal.aluminium.matte', 'metal.anodized.gold', 'metal.anodized.black', 'metal.steel', 'metal.titanium', 'metal.nozzle', 'metal.copper', 'metal.brass',
  'blanket.green', 'blanket.grey', 'blanket.grey.dark', 'blanket.white', 'blanket.black', 'blanket.foil',
  'solar.cells', 'solar.cells.gaas', 'solar.back',
  'glass.porthole', 'glass.lens',
  'fabric.white', 'fabric.beige',
  'polymer.rubber', 'polymer.black', 'polymer.white', 'polymer.cable.white', 'polymer.cable.black',
  'composite.terracotta',
  'light.white', 'light.red', 'light.green',
] as const

/** Дробная металличность допустима только там, где её обосновывает досье (металлизированная ткань, стекло над элементами у макетов). */
const FRACTIONAL_METALNESS: Record<string, number> = {
  'mock.solar': 0.1,
  'solar.cells.gaas': 0.1, // §11: «keep»
  'blanket.grey': 0.5, // §11: 1984 г., диапазон §3 0,4–0,6
  'blanket.silver.crinkle': 0.5,
  'blanket.grey.aged': 0.4, // тусклый край того же диапазона
}

type Rough = number | readonly [number, number]
interface Row {
  color: number
  rough: Rough
  metal: number
  sheen?: number
  sheenColor?: number
  sheenRoughness?: number
  clearcoat?: number
  clearcoatRoughness?: number
  anisotropy?: number
}

/** Строки «Corrected» и «Missing materials» досье 08, §11 (набраны отдельно от кода каталога); диапазон шероховатости — [от, до]. */
const DOSSIER: Record<string, Row> = {
  'paint.white': { color: 0xe6e4dc, rough: [0.6, 0.75], metal: 0 },
  'paint.white.stained': { color: 0xbdb795, rough: 0.7, metal: 0 }, // белая × a8a48a·1,25
  'paint.black': { color: 0x2a2b2e, rough: [0.6, 0.8], metal: 0 },
  'paint.red.faded': { color: 0x9a5a5a, rough: 0.6, metal: 0 }, // цвет — §11; шероховатость 0,5 + 0,1 на старение (§4) [D]
  'metal.aluminium': { color: 0xdcdddf, rough: [0.25, 0.4], metal: 1 },
  'metal.aluminium.matte': { color: 0xc4c6c8, rough: [0.45, 0.6], metal: 1 },
  'metal.anodized.white': { color: 0xcfd0cc, rough: 0.5, metal: 0 },
  'metal.anodized.black': { color: 0x232426, rough: 0.45, metal: 0 },
  'metal.steel': { color: 0xb8babc, rough: 0.3, metal: 1 },
  'metal.titanium': { color: 0xb5b0a8, rough: 0.45, metal: 1 },
  'metal.nozzle': { color: 0xb8babc, rough: 0.4, metal: 1 },
  'metal.nozzle.inner': { color: 0x3a3430, rough: 0.6, metal: 0 },
  'metal.copper': { color: 0xc98a62, rough: [0.35, 0.5], metal: 1, anisotropy: 0.3 },
  'metal.hatch.copper': { color: 0xc98a62, rough: 0.4, metal: 1, anisotropy: 0.3 },
  'metal.brass': { color: 0xd8c48a, rough: 0.4, metal: 1 },
  'harness.gold.braid': { color: 0xc59a45, rough: 0.4, metal: 1, anisotropy: 0.6 },
  'blanket.green': { color: 0x5b7d6b, rough: 0.7, metal: 0, sheen: 0.6, sheenColor: 0xdfe8e2, sheenRoughness: 0.35 },
  'blanket.grey': { color: 0xa8a9a4, rough: 0.4, metal: 0.5 },
  'blanket.silver.crinkle': { color: 0xa8a9a4, rough: 0.4, metal: 0.5 },
  'blanket.grey.dark': { color: 0x2c2e31, rough: 0.6, metal: 0, sheen: 0.5, sheenColor: 0x9aa0a8 },
  'blanket.charcoal.sheen': { color: 0x2c2e31, rough: 0.6, metal: 0, sheen: 0.5, sheenColor: 0x9aa0a8 },
  'blanket.white': { color: 0xdcd8c8, rough: 0.85, metal: 0, sheen: 0.4 },
  'blanket.glasscloth.aged': { color: 0xcfc8b2, rough: 0.85, metal: 0, sheen: 0.4 },
  'solar.cells': { color: 0x131d45, rough: 0.3, metal: 0, clearcoat: 1, clearcoatRoughness: 0.02 },
  'solar.back': { color: 0xddd5bd, rough: 0.9, metal: 0 },
  'solar.back.striped': { color: 0xddd5bd, rough: 0.9, metal: 0 },
  'glass.porthole': { color: 0x0b0f0d, rough: 0.02, metal: 0, clearcoat: 1 },
  'glass.porthole.green': { color: 0x0b0f0d, rough: 0.02, metal: 0, clearcoat: 1 },
  'fabric.white': { color: 0xd9d2c0, rough: 0.85, metal: 0, sheen: 0.3 },
  'fabric.orlan': { color: 0xd9d2c0, rough: 0.85, metal: 0, sheen: 0.3 },
  'fabric.orlan.stripe.red': { color: 0xb02a22, rough: 0.85, metal: 0 },
  'fabric.orlan.band.blue': { color: 0x2f4f9a, rough: 0.85, metal: 0 },
  'helmet.white.scuffed': { color: 0xe8e6df, rough: 0.4, metal: 0, clearcoat: 0.5 },
  'visor.gold': { color: 0xffd27a, rough: 0.05, metal: 1 },
  'composite.terracotta': { color: 0xb2764b, rough: [0.75, 0.85], metal: 0 },
  'composite.terracotta.aged': { color: 0x8c5a36, rough: 0.8, metal: 0 },
  'decal.soot': { color: 0x2a2420, rough: 0.9, metal: 0 },
}

/** Записи с пометкой «keep» в §11: значения остаются прежними. */
const KEPT: Record<string, readonly [color: number, roughness: number, metalness: number]> = {
  'mock.hull': [0xb9b6ad, 0.75, 0],
  'mock.solar': [0x14203a, 0.25, 0.1],
  'mock.metal': [0x9a9da3, 0.4, 1],
  'mock.dark': [0x1b1c1e, 0.6, 0],
  'paint.grey.light': [0xa9acae, 0.6, 0],
  'paint.grey.dark': [0x3c3f42, 0.65, 0],
  'paint.red': [0xb3241c, 0.5, 0],
  'paint.orange': [0xd9621a, 0.5, 0],
  'paint.yellow': [0xd6a81e, 0.5, 0],
  'paint.green': [0x3f6a4a, 0.55, 0],
  'metal.anodized.gold': [0xc08a2e, 0.4, 1],
  'blanket.black': [0x1c221f, 0.8, 0],
  'blanket.foil': [0xc8c4b8, 0.3, 1],
  'solar.cells.gaas': [0x10141f, 0.2, 0.1],
  'glass.lens': [0x0a0c12, 0.03, 0],
  'fabric.beige': [0xb8ab90, 0.9, 0],
  'polymer.rubber': [0x121212, 0.85, 0],
  'polymer.black': [0x16171a, 0.5, 0],
  'polymer.white': [0xd8d6cf, 0.5, 0],
  'polymer.cable.white': [0xcfcdc5, 0.8, 0],
  'polymer.cable.black': [0x1a1a1c, 0.6, 0],
  'light.white': [0xfff4e0, 0.3, 0],
  'light.red': [0xff2a1a, 0.3, 0],
  'light.green': [0x2aff4a, 0.3, 0],
}

function insideRough(value: number, rough: Rough): boolean {
  return typeof rough === 'number' ? Math.abs(value - rough) < 1e-9 : value >= rough[0] && value <= rough[1]
}

describe('каталог материалов', () => {
  it('каждая запись полна и в допустимых пределах', () => {
    expect(MATERIAL_IDS.length).toBeGreaterThan(60)
    for (const id of MATERIAL_IDS) {
      const spec = materialSpec(id)
      expect(spec.ru.length, id).toBeGreaterThan(2)
      expect(spec.en.length, id).toBeGreaterThan(2)
      expect(spec.color, id).toBeGreaterThanOrEqual(0)
      expect(spec.color, id).toBeLessThanOrEqual(0xffffff)
      expect(spec.roughness, id).toBeGreaterThan(0)
      expect(spec.roughness, id).toBeLessThanOrEqual(1)
      // Металличность — любое число от 0 до 1, но дробное только там, где его обосновывает досье (список выше).
      expect(spec.metalness, id).toBeGreaterThanOrEqual(0)
      expect(spec.metalness, id).toBeLessThanOrEqual(1)
      if (spec.metalness > 0 && spec.metalness < 1) expect(FRACTIONAL_METALNESS[id], `${id}: дробная металличность без обоснования`).toBe(spec.metalness)
      // Идентификатор — `<род>.<вид>[.<уточнение>]`; род идентификатора может быть шире рода рецепта (harness, helmet, visor).
      expect(id.split('.').length, id).toBeGreaterThanOrEqual(2)
      if (spec.kind === 'light') expect(spec.luminance, id).toBeGreaterThan(0)
      else expect(spec.luminance, id).toBeUndefined()
    }
  })

  it('названия на каждом языке не повторяются', () => {
    for (const lang of ['ru', 'en'] as const) {
      const names = MATERIAL_IDS.map((id) => MATERIALS[id][lang])
      expect(new Set(names).size, lang).toBe(names.length)
    }
  })

  it('проверка идентификатора', () => {
    expect(isMaterialId('paint.white')).toBe(true)
    expect(isMaterialId('toString')).toBe(false)
    expect(isMaterialId('paint.unknown')).toBe(false)
  })

  it('прежние идентификаторы на месте: детали ссылаются на них', () => {
    for (const id of EXISTING_IDS) expect(isMaterialId(id), id).toBe(true)
  })

  it('исправленные значения совпадают с досье 08, §11', () => {
    for (const [id, row] of Object.entries(DOSSIER)) {
      expect(isMaterialId(id), `${id}: нет в каталоге`).toBe(true)
      const s = spec(id)
      expect(hex6(s.color), `${id}: цвет`).toBe(hex6(row.color))
      expect(insideRough(s.roughness, row.rough), `${id}: шероховатость ${s.roughness} вне ${JSON.stringify(row.rough)}`).toBe(true)
      expect(s.metalness, `${id}: металличность`).toBe(row.metal)
      if (Array.isArray(row.rough)) expect(s.roughnessRange, `${id}: диапазон шероховатости`).toEqual(row.rough)
      if (row.sheen !== undefined) expect(s.sheen, `${id}: блеск ворса`).toBe(row.sheen)
      if (row.sheenColor !== undefined) expect(hex6(s.sheenColor ?? -1), `${id}: цвет блеска`).toBe(hex6(row.sheenColor))
      if (row.sheenRoughness !== undefined) expect(s.sheenRoughness, `${id}: шероховатость блеска`).toBe(row.sheenRoughness)
      if (row.clearcoat !== undefined) expect(s.clearcoat, `${id}: покрытие`).toBe(row.clearcoat)
      if (row.clearcoatRoughness !== undefined) expect(s.clearcoatRoughness, `${id}: шероховатость покрытия`).toBe(row.clearcoatRoughness)
      if (row.anisotropy !== undefined) expect(s.anisotropy, `${id}: анизотропия`).toBe(row.anisotropy)
    }
  })

  it('записи «keep» остались прежними', () => {
    for (const [id, [color, roughness, metalness]] of Object.entries(KEPT)) {
      const s = spec(id)
      expect(hex6(s.color), `${id}: цвет`).toBe(hex6(color))
      expect(s.roughness, `${id}: шероховатость`).toBe(roughness)
      expect(s.metalness, `${id}: металличность`).toBe(metalness)
    }
    expect(spec('paint.white.gloss').roughness, 'совет §11: не ниже 0,35').toBeGreaterThanOrEqual(0.35)
    expect(hex6(spec('paint.white.gloss').color)).toBe('eeeeea')
    expect(spec('light.white').luminance).toBe(4000)
    expect(spec('light.red').luminance).toBe(1500)
    expect(spec('light.green').luminance).toBe(1500)
  })

  it('ключевые числа: терракота b2764b, зелёная ткань 5b7d6b, белая эмаль e6e4dc, чёрная 2a2b2e, чёрное анодирование — диэлектрик', () => {
    expect(hex6(spec('composite.terracotta').color)).toBe('b2764b')
    expect(hex6(spec('blanket.green').color)).toBe('5b7d6b')
    expect(hex6(spec('paint.white').color)).toBe('e6e4dc')
    expect(hex6(spec('paint.black').color)).toBe('2a2b2e')
    expect(spec('metal.anodized.black').metalness).toBe(0)
    expect(hex6(spec('metal.anodized.black').color)).toBe('232426')
    // Было: terracotta 8a4a32 (слишком тёмная и красная), белая e9e8e2, чёрная 101113 (≈0,5 % отражения).
    expect(spec('composite.terracotta').color).not.toBe(0x8a4a32)
  })

  it('отношения яркостей по досье 08, §2: белая 0,78, терракота 0,23, зелёная ткань 0,18', () => {
    const white = luma(spec('paint.white').color)
    const terracotta = luma(spec('composite.terracotta').color)
    const teal = luma(spec('blanket.green').color)
    expect(white).toBeGreaterThan(0.76)
    expect(white).toBeLessThan(0.8)
    expect(terracotta).toBeGreaterThan(0.22)
    expect(terracotta).toBeLessThan(0.24)
    expect(teal).toBeGreaterThan(0.17)
    expect(teal).toBeLessThan(0.19)
    // Лабораторная сцена досье: терракота к белой 0,295; измеренное на отпечатках 0,32–0,39 завышено контрастом печати.
    expect(terracotta / white).toBeGreaterThan(0.28)
    expect(terracotta / white).toBeLessThan(0.31)
    // Чёрная эмаль отражает заметно больше прежней (101113 ≈ 0,5 %), но темнее терракоты на порядок.
    expect(luma(spec('paint.black').color)).toBeGreaterThan(luma(0x101113) * 3)
    expect(luma(spec('paint.black').color)).toBeLessThan(terracotta / 5)
    // Яркость элементов на снимке #21 — 0,015.
    expect(luma(spec('solar.cells').color)).toBeGreaterThan(0.012)
    expect(luma(spec('solar.cells').color)).toBeLessThan(0.018)
  })

  it('пятно на белой эмали: 0,58–0,70 от чистой, синий слабее', () => {
    const [wr, wg, wb] = channels(spec('paint.white').color)
    const [sr, sg, sb] = channels(spec('paint.white.stained').color)
    const ratio = luma(spec('paint.white.stained').color) / luma(spec('paint.white').color)
    const [lo, hi] = spec('paint.white').stain!.tone
    expect(ratio).toBeGreaterThanOrEqual(lo)
    expect(ratio).toBeLessThanOrEqual(hi)
    expect(sb / wb).toBeLessThan((sg / wg) * 0.85)
    expect(sr / wr).toBeGreaterThan(sg / wg)
    expect(spec('paint.white').stain).toEqual({ tone: [0.58, 0.7], blue: 0.75 })
  })

  it('состаренные варианты темнее свежих', () => {
    expect(luma(spec('composite.terracotta.aged').color)).toBeLessThan(luma(spec('composite.terracotta').color) * 0.8)
    expect(luma(spec('blanket.glasscloth.aged').color)).toBeLessThan(luma(spec('blanket.white').color))
    expect(luma(spec('paint.white.stained').color)).toBeLessThan(luma(spec('paint.white').color))
    expect(luma(spec('paint.red.faded').color)).toBeLessThan(luma(spec('paint.red').color) * 1.5)
    // Сажа не светлее 0,35 от чистой белой поверхности (§4).
    expect(luma(spec('decal.soot').color)).toBeLessThan(0.35 * luma(spec('paint.white').color))
  })

  it('эпохи ЭВТИ переходного отсека: запуск → выцветание 1982 → серебристая 1984 → тусклая 1985', () => {
    const launch = spec('blanket.green')
    const faded = spec('blanket.green.faded')
    const silver = spec('blanket.silver.crinkle')
    const aged = spec('blanket.grey.aged')
    expect(launch.era).toContain('19.04.1982')
    expect(faded.era).toContain('30.07.1982')
    expect(silver.era).toContain('25.07.1984')
    expect(aged.era).toContain('1985')
    // Зелёная светлеет и сереет, серебристая светлее всех, тусклая 1985 г. темнее серебристой и теплее (красный > синий).
    expect(luma(faded.color)).toBeGreaterThan(luma(launch.color))
    expect(luma(silver.color)).toBeGreaterThan(luma(faded.color))
    expect(luma(aged.color)).toBeLessThan(luma(silver.color))
    const [r, , b] = channels(aged.color)
    expect(r).toBeGreaterThan(b)
    // Зелёный и выцветший — не металл; серебристая — частично металлическая; тусклая блестит слабее (грубее, менее металлическая).
    expect(launch.metalness).toBe(0)
    expect(faded.metalness).toBe(0)
    expect(silver.metalness).toBeGreaterThan(0)
    expect(aged.roughness).toBeGreaterThanOrEqual(silver.roughness)
    expect(aged.metalness).toBeLessThanOrEqual(silver.metalness)
    // Тот же ряд на кормовом днище и тёмной ткани «Союза Т»: у них свои записи, а не перекрашенные.
    expect(spec('blanket.charcoal.sheen').era).toContain('Союз Т')
  })

  it('материалы только «Мира» не заведены: вне объёма 1982–1986', () => {
    expect(isMaterialId('tape.frame.rusty')).toBe(false)
    expect(isMaterialId('decal.silicone.brown')).toBe(false)
  })

  it('покрытия-диэлектрики имеют нулевую металличность, металлы — единичную', () => {
    for (const id of ['metal.anodized.black', 'metal.anodized.white', 'metal.nozzle.inner', 'solar.cells', 'glass.porthole', 'glass.porthole.green', 'decal.soot']) {
      expect(spec(id).metalness, id).toBe(0)
    }
    for (const id of ['metal.aluminium', 'metal.aluminium.matte', 'metal.steel', 'metal.titanium', 'metal.nozzle', 'metal.copper', 'metal.hatch.copper', 'metal.brass', 'metal.anodized.gold', 'harness.gold.braid', 'visor.gold', 'blanket.foil']) {
      expect(spec(id).metalness, id).toBe(1)
    }
  })

  it('необязательные поля в допустимых пределах и согласованы между собой', () => {
    const unit = (x: number | undefined, name: string, id: string): void => {
      if (x === undefined) return
      expect(x, `${id}: ${name}`).toBeGreaterThanOrEqual(0)
      expect(x, `${id}: ${name}`).toBeLessThanOrEqual(1)
    }
    const span = (s: readonly [number, number] | undefined, name: string, id: string, max: number): void => {
      if (s === undefined) return
      expect(s[0], `${id}: ${name} от`).toBeGreaterThan(0)
      expect(s[0], `${id}: ${name} порядок`).toBeLessThanOrEqual(s[1])
      expect(s[1], `${id}: ${name} до`).toBeLessThanOrEqual(max)
    }
    const colour = (c: number | undefined, name: string, id: string): void => {
      if (c === undefined) return
      expect(c, `${id}: ${name}`).toBeGreaterThanOrEqual(0)
      expect(c, `${id}: ${name}`).toBeLessThanOrEqual(0xffffff)
    }
    for (const id of MATERIAL_IDS) {
      const s = materialSpec(id)
      unit(s.sheen, 'sheen', id)
      unit(s.clearcoat, 'clearcoat', id)
      unit(s.clearcoatRoughness, 'clearcoatRoughness', id)
      unit(s.anisotropy, 'anisotropy', id)
      if (s.sheenRoughness !== undefined) {
        expect(s.sheenRoughness, `${id}: sheenRoughness`).toBeGreaterThan(0)
        expect(s.sheenRoughness, `${id}: sheenRoughness`).toBeLessThanOrEqual(1)
      }
      // Зависимые поля не бывают без главного.
      if (s.sheenColor !== undefined || s.sheenRoughness !== undefined) expect(s.sheen ?? 0, `${id}: цвет блеска без блеска`).toBeGreaterThan(0)
      if (s.clearcoatRoughness !== undefined) expect(s.clearcoat ?? 0, `${id}: шероховатость покрытия без покрытия`).toBeGreaterThan(0)
      if (s.anisotropyRotation !== undefined) expect(s.anisotropy ?? 0, `${id}: поворот анизотропии без анизотропии`).toBeGreaterThan(0)
      colour(s.sheenColor, 'sheenColor', id)
      colour(s.color2, 'color2', id)
      if (s.tint) {
        colour(s.tint[0], 'tint[0]', id)
        colour(s.tint[1], 'tint[1]', id)
      }
      if (s.roughnessRange) {
        span(s.roughnessRange, 'roughnessRange', id, 1)
        expect(s.roughness, `${id}: шероховатость вне своего диапазона`).toBeGreaterThanOrEqual(s.roughnessRange[0])
        expect(s.roughness, `${id}: шероховатость вне своего диапазона`).toBeLessThanOrEqual(s.roughnessRange[1])
      }
      span(s.tilt, 'tilt', id, 0.1)
      if (s.stain) {
        span(s.stain.tone, 'stain.tone', id, 1)
        expect(s.stain.blue, `${id}: stain.blue`).toBeGreaterThan(0)
        expect(s.stain.blue, `${id}: stain.blue`).toBeLessThanOrEqual(1)
      }
      // Масштабы — в метрах: от долей миллиметра до полуметра и до сетки панелей.
      const scales: MaterialScales = s.scales ?? {}
      for (const [name, value] of Object.entries(scales)) {
        const v = value as readonly [number, number]
        if (name === 'cellSize') {
          expect(v[0], `${id}: ${name}`).toBeGreaterThan(v[1])
          expect(v[1], `${id}: ${name}`).toBeGreaterThan(0.001)
        } else span(v, `scales.${name}`, id, 0.6)
      }
    }
  })

  it('размеры подробностей из столбца «Detail scale» переведены в метры', () => {
    expect(spec('blanket.green').scales).toEqual({ wrinkle: [0.01, 0.03], sag: [0.2, 0.5], seam: [0.026, 0.026] })
    expect(spec('blanket.silver.crinkle').scales?.wrinkle).toEqual([0.005, 0.02])
    expect(spec('blanket.white').scales).toEqual({ ripstop: [0.005, 0.01], quilt: [0.08, 0.15], stitch: [0.002, 0.004] })
    expect(spec('composite.terracotta').scales?.grid).toEqual([0.4, 0.55])
    expect(spec('glass.porthole').scales?.rim).toEqual([0.01, 0.02])
    expect(spec('harness.gold.braid').scales?.braid).toEqual([0.001, 0.002])
    expect(spec('metal.aluminium').scales?.toolMark).toEqual([0.0001, 0.001])
    expect(spec('solar.cells').scales).toEqual({ cellSize: [0.04, 0.02], cellGap: [0.001, 0.001], finger: [0.0016, 0.0016] })
    expect(spec('fabric.orlan').scales).toEqual({ weave: [0.001, 0.001], fold: [0.01, 0.05] })
    expect(spec('visor.gold').scales?.scuff).toEqual([0.001, 0.02])
  })

  it('солнечные элементы: цвет — среднее крайних по линейному свету, наклон стекла 0,5–1° в радианах', () => {
    const s = spec('solar.cells')
    expect(s.tint).toEqual([0x0a1638, 0x1a2350])
    const [a, b] = [channels(s.tint![0]), channels(s.tint![1])]
    const mean = channels(s.color)
    for (let i = 0; i < 3; i++) {
      expect(mean[i]!).toBeGreaterThan(Math.min(a[i]!, b[i]!))
      expect(mean[i]!).toBeLessThan(Math.max(a[i]!, b[i]!))
      expect(mean[i]!).toBeCloseTo((a[i]! + b[i]!) / 2, 3)
    }
    expect(s.tilt![0]).toBeCloseTo((0.5 * Math.PI) / 180, 12)
    expect(s.tilt![1]).toBeCloseTo((1 * Math.PI) / 180, 12)
    expect(s.metalness, 'стекло над элементами — диэлектрик (§11)').toBe(0)
    expect(s.clearcoat).toBe(1)
    expect(s.clearcoatRoughness).toBe(0.02)
  })

  it('полосатая тыльная сторона дополнительных панелей несёт второй цвет', () => {
    expect(hex6(spec('solar.back.striped').color2!)).toBe('c8b894')
    expect(spec('solar.back.striped').era).toContain('1985')
  })
})

describe('библиотека: поля каталога доходят до материала', () => {
  const physical = (id: MaterialId): MeshPhysicalNodeMaterial => getMaterial(id) as MeshPhysicalNodeMaterial

  it('основные числа и цвет совпадают с паспортом у каждой записи', () => {
    for (const id of MATERIAL_IDS) {
      const m = physical(id)
      const s = materialSpec(id)
      expect(m.name, id).toBe(id)
      expect(m.roughness, id).toBe(s.roughness)
      expect(m.metalness, id).toBe(s.metalness)
      expect(m.color.getHexString(), id).toBe(hex6(s.color))
    }
  })

  it('блеск ворса: сила, цвет, шероховатость; без цвета — нейтральный белый', () => {
    const green = physical('blanket.green')
    expect(green.sheen).toBe(0.6)
    expect(green.sheenColor.getHexString()).toBe('dfe8e2')
    expect(green.sheenRoughness).toBe(0.35)
    const charcoal = physical('blanket.charcoal.sheen')
    expect(charcoal.sheen).toBe(0.5)
    expect(charcoal.sheenColor.getHexString()).toBe('9aa0a8')
    const cloth = physical('blanket.white')
    expect(cloth.sheen).toBe(0.4)
    expect(cloth.sheenColor.getHexString()).toBe('ffffff')
    expect(physical('blanket.silver.crinkle').sheen).toBe(0.2)
    expect(physical('fabric.orlan').sheen).toBe(0.3)
  })

  it('прозрачное покрытие: у элементов и стекла из паспорта, у остальных умолчание рода', () => {
    const cells = physical('solar.cells')
    expect(cells.clearcoat).toBe(1)
    expect(cells.clearcoatRoughness).toBe(0.02)
    // Запись «keep» без своих полей сохраняет умолчание рода (0,08).
    expect(physical('solar.cells.gaas').clearcoatRoughness).toBe(0.08)
    expect(physical('glass.porthole').clearcoat).toBe(1)
    expect(physical('glass.porthole.green').clearcoatRoughness).toBe(0.02)
    const helmet = physical('helmet.white.scuffed')
    expect(helmet.clearcoat).toBe(0.5)
    expect(helmet.clearcoatRoughness).toBe(0.15)
    expect(physical('metal.steel').clearcoat).toBe(0)
  })

  it('анизотропия: только у записей, где её задаёт досье; поворот библиотека берёт из паспорта', () => {
    expect(physical('metal.copper').anisotropy).toBe(0.3)
    expect(physical('metal.hatch.copper').anisotropy).toBe(0.3)
    expect(physical('metal.nozzle').anisotropy).toBe(0.3)
    expect(physical('harness.gold.braid').anisotropy).toBe(0.6)
    expect(physical('metal.anodized.gold').anisotropy).toBe(0)
    expect(physical('metal.steel').anisotropy).toBe(0)
    for (const id of ['metal.copper', 'metal.hatch.copper', 'metal.nozzle', 'harness.gold.braid'] as const) {
      // Блик растянут вдоль направления анизотропии: у штриховки по окружности и у оплётки это V развёртки, 90° от U.
      expect(materialSpec(id).anisotropyRotation, id).toBeCloseTo(Math.PI / 2, 12)
      expect(physical(id).anisotropyRotation, id).toBe(materialSpec(id).anisotropyRotation)
    }
  })

  it('светящиеся материалы по-прежнему получают свечение', () => {
    const lamp = physical('light.white')
    expect(lamp.emissive.getHexString()).toBe('fff4e0')
    expect(lamp.emissiveIntensity).toBeGreaterThan(0)
  })

  it('освобождение материалов не падает', () => {
    disposeMaterials()
    expect(physical('paint.white').name).toBe('paint.white')
  })
})
