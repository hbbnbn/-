/**
 * Точка входа. Разбирает состояние из адреса страницы, запускает приложение и сообщает о готовности
 * кадра тем, кто снимает страницу автоматически (см. tools/shots):
 *   window.__done   — кадр готов;
 *   window.__result — сведения о кадре;
 *   window.__error  — текст ошибки, если запуск не удался.
 */

import { App, type ShotResult } from './app/app'
import type { CheckReport } from './checks'

/** Итог диагностики для съёмочного стенда (сам отчёт — в архиве на странице). */
interface DiagSummary {
  diag: true
  runs: number
  errors: number
  ms: number
}
import { parseUrlState } from './app/urlState'
import { showFatal } from './ui/fatal'
import { setLang, t } from './ui/i18n'
import './ui/style.css'

declare global {
  interface Window {
    __done?: boolean
    __result?: ShotResult | CheckReport | DiagSummary | null
    __error?: string
    __app?: App
  }
}

function fail(error: unknown): void {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error)
  console.error(error)
  window.__error = message
  showFatal(t('error.title'), t('error.hint'), message)
}

window.addEventListener('error', (e) => {
  window.__error ??= String(e.message)
})
window.addEventListener('unhandledrejection', (e) => {
  const reason: unknown = e.reason
  window.__error ??= reason instanceof Error ? `${reason.message}\n${reason.stack ?? ''}` : String(reason)
})

async function main(): Promise<void> {
  const state = parseUrlState(window.location.search)
  setLang(state.lang)
  document.documentElement.lang = state.lang
  document.title = t('app.title')

  const canvas = document.getElementById('view')
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Не найден холст #view')

  if (state.diag !== '') {
    // Диагностический пакет для машины владельца: свои прогоны, архив с отчётом и кадрами.
    const { runDiagnostics } = await import('./diag')
    document.getElementById('loading')?.remove()
    const report = await runDiagnostics(state)
    const errors = report.runs.reduce((n, r) => n + (r.error ? 1 : 0) + r.deviceLost.length + r.views.filter((v) => v.error).length, 0)
    window.__result = { diag: true, runs: report.runs.length, errors, ms: report.ms }
    window.__done = true
    return
  }

  if (state.test !== '') {
    // Проверочная страница рендера: своя сцена, отчёт вместо кадра приложения.
    const { runCheck } = await import('./checks')
    document.getElementById('loading')?.remove()
    window.__result = await runCheck(state.test, canvas, state)
    window.__done = true
    return
  }

  const app = await App.create(canvas, state)
  window.__app = app
  document.getElementById('loading')?.remove()

  if (state.shot) {
    window.__result = await app.shoot()
    window.__done = true
  } else {
    app.start()
  }
}

main().catch(fail)
