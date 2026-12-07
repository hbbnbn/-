/**
 * Численные проверки рендера.
 *
 * Глазом по кадру не отличить ошибку в 20 % яркости, неправильную экспозицию или пропавшее
 * ограничение яркости, а на программном рендере песочницы — тем более. Поэтому у рендера есть
 * проверочные страницы: они строят сцену с заранее рассчитанным ответом, читают линейный буфер
 * сцены и сравнивают числа с расчётом. Открываются адресом `?test=<имя>`; съёмочный стенд
 * (tools/shots) снимает их вместе с обычными ракурсами и считает провал проверки ошибкой.
 */

import type { UrlState } from '../app/urlState'
import type { BackendKind, DepthMode } from '../render/engine'
import { runEarthcap } from './earthcap'
import { runPhotometry } from './photometry'
import { runShadows } from './shadows'

export interface CheckItem {
  /** Короткий идентификатор, например `card.normal`. */
  name: string
  /** Что проверяется, по-русски. */
  about: string
  expected: number
  measured: number
  /** Допуск: доля от ожидаемого (`relative`) либо абсолютная величина. */
  tolerance: number
  relative: boolean
  /**
   * Нижняя граница вместо допуска: пункт проходит, если измеренное не меньше её (ожидаемое —
   * справочное физическое значение). Тогда `tolerance` не используется.
   */
  minimum?: number
  pass: boolean
  /** Справочный пункт: выводится в отчёт, но в итог проверки не входит (возможность ещё не сделана). */
  informational?: boolean
}

export interface CheckReport {
  check: string
  backend: BackendKind
  depthMode: DepthMode
  width: number
  height: number
  items: CheckItem[]
  pass: boolean
  /** Время выполнения, мс. */
  ms: number
}

/** Сравнивает измеренное значение с ожидаемым. */
export function compare(name: string, about: string, expected: number, measured: number, tolerance: number, relative: boolean): CheckItem {
  const error = Math.abs(measured - expected)
  const limit = relative ? tolerance * Math.abs(expected) : tolerance
  return { name, about, expected, measured, tolerance, relative, pass: Number.isFinite(measured) && error <= limit }
}

/** Пункт с нижней границей: измеренное должно быть не меньше `minimum`; `expected` — справочное значение. */
export function atLeast(name: string, about: string, expected: number, measured: number, minimum: number): CheckItem {
  return { name, about, expected, measured, tolerance: 0, relative: false, minimum, pass: Number.isFinite(measured) && measured >= minimum }
}

const CHECKS: Record<string, (canvas: HTMLCanvasElement, state: UrlState) => Promise<CheckReport>> = {
  earthcap: runEarthcap,
  materials: (canvas, state) => import('./materials').then((m) => m.runMaterials(canvas, state)),
  photometry: runPhotometry,
  shadows: runShadows,
}

export async function runCheck(name: string, canvas: HTMLCanvasElement, state: UrlState): Promise<CheckReport> {
  const run = CHECKS[name]
  if (!run) throw new Error(`Нет такой проверки: ${name}. Есть: ${Object.keys(CHECKS).join(', ')}`)
  return run(canvas, state)
}
