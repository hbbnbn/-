/**
 * Детерминированная случайность.
 *
 * Вся случайность в проекте идёт отсюда и засевается от идентификатора детали:
 * один и тот же код обязан давать один и тот же кадр, иначе контрольные кадры нельзя сравнивать.
 * Math.random в коде моделей и симуляции не используется.
 */

/** 32-битный хеш строки (FNV-1a с финальным перемешиванием). */
export function hashString(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

/** Смешать два 32-битных значения в одно. */
export function hashCombine(a: number, b: number): number {
  let h = (a ^ (b + 0x9e3779b9 + (a << 6) + (a >>> 2))) >>> 0
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 12
  h = Math.imul(h, 0x297a2d39)
  h ^= h >>> 15
  return h >>> 0
}

/** Генератор псевдослучайных чисел sfc32: быстрый, с хорошим качеством, состояние 128 бит. */
export class Rng {
  private a: number
  private b: number
  private c: number
  private d: number

  constructor(seed: number | string, salt = 0) {
    const s = typeof seed === 'string' ? hashString(seed) : seed >>> 0
    this.a = hashCombine(s, 0x9e3779b9)
    this.b = hashCombine(s, salt >>> 0)
    this.c = hashCombine(this.a, this.b)
    this.d = 1
    for (let i = 0; i < 12; i++) this.uint32()
  }

  /** Целое в диапазоне [0, 2³²). */
  uint32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0
    this.d = (this.d + 1) | 0
    this.a = this.b ^ (this.b >>> 9)
    this.b = (this.c + (this.c << 3)) | 0
    this.c = (this.c << 21) | (this.c >>> 11)
    this.c = (this.c + t) | 0
    return t >>> 0
  }

  /** Число в диапазоне [0, 1). */
  float(): number {
    return this.uint32() / 4294967296
  }

  /** Число в диапазоне [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.float()
  }

  /** Симметричный разброс: число в диапазоне [−amplitude, amplitude). */
  jitter(amplitude: number): number {
    return (this.float() * 2 - 1) * amplitude
  }

  /** Целое в диапазоне [0, n). */
  int(n: number): number {
    return Math.floor(this.float() * n)
  }

  /** Истина с вероятностью p. */
  chance(p: number): boolean {
    return this.float() < p
  }

  /** Нормальное распределение (преобразование Бокса — Мюллера). */
  normal(mean = 0, sigma = 1): number {
    const u = 1 - this.float()
    const v = this.float()
    return mean + sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick: пустой список')
    return items[this.int(items.length)] as T
  }

  /** Дочерний генератор с независимой последовательностью. */
  fork(label: string | number): Rng {
    const salt = typeof label === 'string' ? hashString(label) : label >>> 0
    return new Rng(this.uint32(), salt)
  }
}

/** Генератор для детали по её идентификатору. */
export function rngFor(partId: string, salt = 0): Rng {
  return new Rng(partId, salt)
}
