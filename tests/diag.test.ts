import { describe, expect, it } from 'vitest'
import { crc32, makeZip } from '../src/diag/zip'
import { percentile, summarize } from '../src/diag/stats'

/** Минимальный разбор архива по центральному каталогу — чтобы проверить, что он читается. */
function readZip(bytes: Uint8Array): { name: string; data: Uint8Array; crc: number }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const endAt = bytes.length - 22
  expect(view.getUint32(endAt, true)).toBe(0x06054b50)
  const count = view.getUint16(endAt + 10, true)
  let p = view.getUint32(endAt + 16, true)
  const decoder = new TextDecoder()
  const out: { name: string; data: Uint8Array; crc: number }[] = []
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50)
    const crc = view.getUint32(p + 16, true)
    const size = view.getUint32(p + 20, true)
    const nameLength = view.getUint16(p + 28, true)
    const localAt = view.getUint32(p + 42, true)
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLength))
    expect(view.getUint32(localAt, true)).toBe(0x04034b50)
    const localName = view.getUint16(localAt + 26, true)
    const dataAt = localAt + 30 + localName + view.getUint16(localAt + 28, true)
    out.push({ name, data: bytes.subarray(dataAt, dataAt + size), crc })
    p += 46 + nameLength
  }
  return out
}

describe('архив диагностики', () => {
  it('CRC-32 совпадает с контрольным значением', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array(0))).toBe(0)
  })

  it('архив читается обратно: имена в UTF-8, данные и контрольные суммы', () => {
    const entries = [
      { name: 'report.json', data: new TextEncoder().encode('{"ok":true}') },
      { name: 'кадры/обзор.png', data: new Uint8Array([137, 80, 78, 71, 0, 255]) },
      { name: 'empty.txt', data: new Uint8Array(0) },
    ]
    const zip = makeZip(entries, new Date(1984, 6, 25, 15, 20, 0))
    const back = readZip(zip)
    expect(back.map((e) => e.name)).toEqual(entries.map((e) => e.name))
    for (let i = 0; i < entries.length; i++) {
      expect(Array.from(back[i]!.data)).toEqual(Array.from(entries[i]!.data))
      expect(back[i]!.crc).toBe(crc32(entries[i]!.data))
    }
  })
})

describe('сводка измерений', () => {
  it('процентили по ближайшему рангу', () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1)
    expect(percentile(v, 50)).toBe(50)
    expect(percentile(v, 95)).toBe(95)
    expect(percentile(v, 99)).toBe(99)
    expect(percentile(v, 100)).toBe(100)
    expect(percentile([7], 99)).toBe(7)
  })

  it('пустой ряд и нечисла не ломают сводку', () => {
    const s = summarize([Number.NaN, 2, 4, Number.POSITIVE_INFINITY])
    expect(s.n).toBe(2)
    expect(s.mean).toBe(3)
    expect(summarize([]).n).toBe(0)
  })
})
