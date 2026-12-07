/** Сводка ряда измерений: среднее и процентили (по ближайшему рангу). */

export interface Summary {
  n: number
  mean: number
  p50: number
  p95: number
  p99: number
  max: number
}

export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Number.NaN
  const rank = Math.ceil((p / 100) * sorted.length)
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? Number.NaN
}

export function summarize(values: readonly number[]): Summary {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  const n = sorted.length
  const round = (v: number): number => Math.round(v * 1000) / 1000
  return {
    n,
    mean: round(n > 0 ? sorted.reduce((s, v) => s + v, 0) / n : Number.NaN),
    p50: round(percentile(sorted, 50)),
    p95: round(percentile(sorted, 95)),
    p99: round(percentile(sorted, 99)),
    max: round(n > 0 ? (sorted[n - 1] ?? Number.NaN) : Number.NaN),
  }
}
