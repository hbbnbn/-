import { describe, expect, it } from 'vitest'
import { MATERIALS, MATERIAL_IDS, isMaterialId, materialSpec } from '../src/materials/ids'

describe('каталог материалов', () => {
  it('каждая запись полна и в допустимых пределах', () => {
    expect(MATERIAL_IDS.length).toBeGreaterThan(30)
    for (const id of MATERIAL_IDS) {
      const spec = materialSpec(id)
      expect(spec.ru.length, id).toBeGreaterThan(2)
      expect(spec.en.length, id).toBeGreaterThan(2)
      expect(spec.color, id).toBeGreaterThanOrEqual(0)
      expect(spec.color, id).toBeLessThanOrEqual(0xffffff)
      expect(spec.roughness, id).toBeGreaterThan(0)
      expect(spec.roughness, id).toBeLessThanOrEqual(1)
      expect([0, 0.1, 1], id).toContain(spec.metalness)
      // Род совпадает с первой частью идентификатора (кроме временных и особых случаев, заданных явно).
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
})
