/**
 * Бюджеты кадра, памяти и загрузки по пресетам качества (PROMPT.md, раздел 14).
 *
 * Счётчики — за кадр целиком, во всех проходах (сцена, карты теней, служебные проходы):
 * каждый проход повторяет вызовы отрисовки, и бюджет, посчитанный только по основному проходу,
 * ничего не говорит о времени кадра. Память — по учёту three.js (`renderer.info.memory`), байты.
 * Переполнение видеопамяти на настоящей карте ошибки не даёт: частота кадров падает до единиц
 * или теряется устройство. Поэтому расход проверяется числом в отчёте каждого контрольного кадра.
 */

import type { QualityName } from './quality'

export interface FrameBudget {
  /** Треугольников за кадр во всех проходах. */
  triangles: number
  /** Вызовов отрисовки за кадр во всех проходах. */
  drawCalls: number
  /** Память видеокарты всего, байты. */
  memoryTotal: number
  /** В том числе геометрия (вершинные и индексные буферы), байты. */
  memoryGeometry: number
  /** Шейдерных программ (конвейеров) всего. */
  programs: number
}

const MB = 1024 * 1024
const GB = 1024 * MB

export const BUDGETS: Record<QualityName, FrameBudget> = {
  ultra: { triangles: 12e6, drawCalls: 2000, memoryTotal: 4 * GB, memoryGeometry: 1 * GB, programs: 240 },
  high: { triangles: 6e6, drawCalls: 1500, memoryTotal: 2.5 * GB, memoryGeometry: 0.6 * GB, programs: 240 },
  medium: { triangles: 2e6, drawCalls: 1000, memoryTotal: 1.2 * GB, memoryGeometry: 0.3 * GB, programs: 200 },
  low: { triangles: 0.7e6, drawCalls: 600, memoryTotal: 0.5 * GB, memoryGeometry: 0.12 * GB, programs: 160 },
}

/** Бюджет для VR (два глаза, 72–90 кадров в секунду). */
export const VR_BUDGET: FrameBudget = { triangles: 3e6, drawCalls: 1000, memoryTotal: 1.5 * GB, memoryGeometry: 0.3 * GB, programs: 200 }

export interface BudgetUse {
  triangles: number
  drawCalls: number
  memoryTotal: number
  memoryGeometry: number
  programs: number
}

/** Какие статьи бюджета превышены: список строк вида «треугольники: 7,1 млн из 6 млн». */
export function overBudget(use: BudgetUse, budget: FrameBudget): string[] {
  const out: string[] = []
  const check = (what: string, value: number, limit: number, unit: (v: number) => string): void => {
    if (value > limit) out.push(`${what}: ${unit(value)} из ${unit(limit)}`)
  }
  const mln = (v: number): string => `${(v / 1e6).toFixed(2)} млн`
  const n = (v: number): string => String(Math.round(v))
  const mb = (v: number): string => `${Math.round(v / MB)} МБ`
  check('треугольники', use.triangles, budget.triangles, mln)
  check('вызовы отрисовки', use.drawCalls, budget.drawCalls, n)
  check('память видеокарты', use.memoryTotal, budget.memoryTotal, mb)
  check('память геометрии', use.memoryGeometry, budget.memoryGeometry, mb)
  check('шейдерные программы', use.programs, budget.programs, n)
  return out
}
