/**
 * Диагностический пакет для машины владельца (`?diag=1`, короткий — `?diag=quick`).
 *
 * В песочнице нет видеокарты: время кадра, рывки, компиляция шейдеров драйвером, нехватка
 * видеопамяти и набор возможностей адаптера видны только на настоящей машине. Страница проходит
 * контрольные ракурсы и стенд бюджета на каждом пресете и бэкенде и собирает один архив:
 * отчёт report.json (время кадра — среднее, 50/95/99-й процентили; время главного потока;
 * время проходов на видеокарте, где есть timestamp-query; время создания и первого кадра;
 * счётчики и память; сведения об адаптере; журнал консоли; потери устройства) и кадры PNG
 * в полном разрешении экрана. Владелец присылает архив, кадры с настоящей видеокарты
 * рассматриваются глазами.
 */

import { REVISION } from 'three/webgpu'
import { App } from '../app/app'
import { parseUrlState, type UrlState } from '../app/urlState'
import { BUDGETS, overBudget } from '../render/budgets'
import { capabilityTable } from '../render/capabilities'
import type { BackendKind } from '../render/engine'
import type { QualityName } from '../render/quality'
import VIEWS from '../../tools/shots/views.json'
import { collectEnvironment, type EnvironmentReport } from './environment'
import { buildStand, type Stand } from './stand'
import { summarize, type Summary } from './stats'
import { makeZip, type ZipEntry } from './zip'

interface ViewSpec {
  name: string
  params: string
  stand?: boolean
}

export interface ViewRun {
  view: string
  /** Интервалы между кадрами по меткам requestAnimationFrame, мс. */
  frameMs: Summary
  /** Время главного потока на подготовку и отправку кадра, мс. */
  cpuMs: Summary
  /** Время всех проходов кадра на видеокарте, мс (если адаптер умеет timestamp-query). */
  gpuMs: Summary | null
  /** Задач главного потока длиннее 50 мс за время замера. */
  longTasks: number
  triangles: number
  drawCalls: number
  memory: Record<string, number>
  overBudget: string[]
  image?: string
  stand?: { units: number; triangles: number }
  error?: string
}

export interface ConfigRun {
  requestedBackend: BackendKind
  backend: BackendKind | null
  depthMode: string | null
  quality: QualityName
  width: number
  height: number
  pixelRatio: number
  /** Создание рендерера и сцены, мс. */
  createMs: number
  /** Первый кадр с компиляцией конвейеров, мс. */
  firstFrameMs: number
  programsAfterFirstFrame: number
  timestampQuery: boolean
  views: ViewRun[]
  deviceLost: string[]
  error?: string
}

export interface DiagReport {
  kind: 'salyut7-diag'
  version: 1
  startedAt: string
  ms: number
  mode: 'full' | 'quick'
  url: string
  three: string
  environment: EnvironmentReport
  capabilities: ReturnType<typeof capabilityTable>
  budgets: typeof BUDGETS
  runs: ConfigRun[]
  console: string[]
}

const FULL_VIEWS = ['overview-day', 'overview-nadir', 'overview-limb', 'closeup-hull', 'terminator', 'night']
const QUICK_VIEWS = ['overview-day', 'closeup-hull', 'night']

function viewList(mode: 'full' | 'quick'): ViewSpec[] {
  const names = mode === 'full' ? FULL_VIEWS : QUICK_VIEWS
  const all = VIEWS as { name: string; params: string }[]
  const out: ViewSpec[] = names.map((name) => {
    const v = all.find((x) => x.name === name)
    if (!v) throw new Error(`Ракурса ${name} нет в tools/shots/views.json`)
    return { name: v.name, params: v.params }
  })
  const overview = all.find((x) => x.name === 'overview-day')
  out.push({ name: 'stand', params: overview?.params ?? '', stand: true })
  return out
}

const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve))

/** Ожидаемые сообщения, которые в отчёт не попадают. */
const BENIGN_CONSOLE = [
  // Обе схемы глубины запрашиваются намеренно, рендерер сообщает, какую отбросил (досье 06).
  /Logarithmic depth buffer is ignored when reversed depth buffer is enabled/,
]

/** Перехват предупреждений и ошибок консоли в отчёт. */
function captureConsole(): string[] {
  const lines: string[] = []
  for (const level of ['warn', 'error'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      const text = args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ')
      if (!BENIGN_CONSOLE.some((re) => re.test(text))) lines.push(`[${level}] ${text}`.slice(0, 1000))
      original(...args)
    }
  }
  window.addEventListener('error', (e) => lines.push(`[pageerror] ${e.message}`))
  window.addEventListener('unhandledrejection', (e) => lines.push(`[rejection] ${String(e.reason)}`))
  return lines
}

class Panel {
  readonly root = document.createElement('div')
  private readonly status = document.createElement('p')
  private readonly bar = document.createElement('div')

  constructor() {
    this.root.className = 'diag-panel'
    const h = document.createElement('h1')
    h.textContent = 'Диагностика видеокарты'
    const progress = document.createElement('div')
    progress.className = 'diag-progress'
    progress.append(this.bar)
    this.status.className = 'diag-status'
    this.root.append(h, this.status, progress)
    document.body.appendChild(this.root)
  }

  progress(text: string, done: number, total: number): void {
    this.status.textContent = text
    this.bar.style.width = `${Math.round((100 * done) / Math.max(1, total))}%`
  }

  finish(report: DiagReport, zip: Uint8Array): void {
    this.root.classList.add('diag-done')
    this.progress(`Готово за ${Math.round(report.ms / 1000)} с.`, 1, 1)
    const table = document.createElement('table')
    table.className = 'diag-table'
    table.innerHTML =
      '<thead><tr><th>Бэкенд</th><th>Пресет</th><th>Ракурс</th><th>к/с</th><th>95 %, мс</th><th>99 %, мс</th><th>Видеокарта, мс</th><th>Поток, мс</th><th>Вызовы</th><th>Треуг., тыс.</th><th>Память, МБ</th></tr></thead>'
    const body = document.createElement('tbody')
    for (const run of report.runs) {
      for (const v of run.views) {
        const tr = document.createElement('tr')
        const fps = v.frameMs.mean > 0 ? (1000 / v.frameMs.mean).toFixed(1) : '—'
        const cells = [
          run.backend ?? run.requestedBackend,
          run.quality,
          v.view,
          fps,
          v.frameMs.p95.toFixed(1),
          v.frameMs.p99.toFixed(1),
          v.gpuMs ? v.gpuMs.mean.toFixed(2) : '—',
          v.cpuMs.mean.toFixed(2),
          String(v.drawCalls),
          String(Math.round(v.triangles / 1000)),
          String(Math.round((v.memory.total ?? 0) / 1048576)),
        ]
        for (const c of cells) {
          const td = document.createElement('td')
          td.textContent = c
          tr.append(td)
        }
        if (v.error || v.overBudget.length > 0) tr.className = 'diag-warn'
        body.append(tr)
      }
      if (run.error || run.deviceLost.length > 0) {
        const tr = document.createElement('tr')
        tr.className = 'diag-warn'
        const td = document.createElement('td')
        td.colSpan = 11
        td.textContent = `${run.requestedBackend} ${run.quality}: ${run.error ?? ''} ${run.deviceLost.join('; ')}`
        tr.append(td)
        body.append(tr)
      }
    }
    table.append(body)

    const actions = document.createElement('div')
    actions.className = 'diag-actions'
    const download = document.createElement('a')
    const stamp = report.startedAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-')
    download.href = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }))
    download.download = `salyut7-diag-${stamp}.zip`
    download.textContent = `Скачать архив (${(zip.length / 1048576).toFixed(1)} МБ)`
    download.className = 'diag-button'
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'diag-button'
    copy.textContent = 'Скопировать отчёт'
    copy.addEventListener('click', () => {
      const text = JSON.stringify(report)
      navigator.clipboard.writeText(text).then(
        () => (copy.textContent = 'Отчёт скопирован'),
        () => {
          const area = document.createElement('textarea')
          area.value = text
          this.root.append(area)
          area.select()
          copy.textContent = 'Выделите текст и скопируйте вручную'
        },
      )
    })
    actions.append(download, copy)
    const hint = document.createElement('p')
    hint.className = 'diag-hint'
    hint.textContent =
      'Пришлите архив (или скопированный отчёт и несколько кадров из архива). Кадры сняты в полном разрешении экрана; по ним проверяется картинка с настоящей видеокарты.'
    this.root.append(table, actions, hint)
  }
}

function freshCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.id = 'view'
  const old = document.getElementById('view')
  if (old) old.replaceWith(canvas)
  else document.body.prepend(canvas)
  return canvas
}

/**
 * Замеряются ли проходы на видеокарте. На WebGPU three.js включает замер, только если адаптер
 * объявляет timestamp-query; на WebGL2 флаг остаётся включённым и без расширения
 * EXT_disjoint_timer_query_webgl2, поэтому расширение проверяется отдельно.
 */
function timestampsAvailable(app: App): boolean {
  const backend = app.engine.renderer.backend as { trackTimestamp?: boolean; isWebGLBackend?: boolean; disjoint?: unknown }
  if (backend.trackTimestamp !== true) return false
  return backend.isWebGLBackend === true ? Boolean(backend.disjoint) : true
}

function memorySnapshot(app: App): Record<string, number> {
  const m = app.engine.renderer.info.memory as unknown as Record<string, number>
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(m)) if (typeof v === 'number') out[k] = v
  return out
}

async function measureView(
  app: App,
  spec: ViewSpec,
  config: { quality: QualityName; frames: number; capture: boolean; prefix: string },
  files: ZipEntry[],
  lost: () => boolean,
): Promise<ViewRun> {
  const view = parseUrlState(`?${spec.params}`)
  let stand: Stand | null = null
  if (spec.stand) {
    stand = buildStand(BUDGETS[config.quality])
    app.engine.stationRoot.add(stand.group)
    // Облако стенда шире станции: карта теней всего комплекса должна накрыть и его.
    app.engine.fitShadowArea(app.world.stationCom)
  }
  try {
    app.applyView(view)
    const warm = Math.min(20, config.frames)
    for (let i = 0; i < warm && !lost(); i++) {
      await nextFrame()
      app.frame(0)
    }

    let longTasks = 0
    let observer: PerformanceObserver | null = null
    try {
      observer = new PerformanceObserver((list) => (longTasks += list.getEntries().length))
      observer.observe({ type: 'longtask', buffered: false })
    } catch {
      observer = null
    }
    const intervals: number[] = []
    const cpu: number[] = []
    let prev = await nextFrame()
    app.frame(0)
    for (let i = 0; i < config.frames && !lost(); i++) {
      const now = await nextFrame()
      intervals.push(now - prev)
      prev = now
      const c0 = performance.now()
      app.frame(0)
      cpu.push(performance.now() - c0)
    }
    observer?.disconnect()
    const triangles = app.engine.stats.triangles
    const drawCalls = app.engine.stats.drawCalls

    // Время на видеокарте: после каждого кадра метки разрешаются отдельно, поэтому этот замер
    // идёт после замера частоты кадров и на неё не влияет.
    let gpu: number[] | null = null
    const renderer = app.engine.renderer
    if (timestampsAvailable(app) && !lost()) {
      gpu = []
      await renderer.resolveTimestampsAsync('render')
      for (let i = 0; i < Math.min(30, config.frames) && !lost(); i++) {
        await nextFrame()
        app.frame(0)
        const ms = await renderer.resolveTimestampsAsync('render')
        if (typeof ms === 'number' && ms > 0) gpu.push(ms)
      }
    }

    let image: string | undefined
    if (config.capture && !lost()) {
      await nextFrame()
      app.frame(0)
      // Снимок холста берётся в той же задаче, что и отрисовка: потом буфер уже отдан на экран.
      const blob = await new Promise<Blob | null>((resolve) => app.canvas.toBlob(resolve, 'image/png'))
      if (blob) {
        image = `frames/${config.prefix}-${spec.name}.png`
        files.push({ name: image, data: new Uint8Array(await blob.arrayBuffer()) })
      }
    }

    const memory = memorySnapshot(app)
    const geometry = (memory.attributesSize ?? 0) + (memory.indexAttributesSize ?? 0)
    return {
      view: spec.name,
      frameMs: summarize(intervals),
      cpuMs: summarize(cpu),
      gpuMs: gpu && gpu.length > 0 ? summarize(gpu) : null,
      longTasks,
      triangles,
      drawCalls,
      memory,
      overBudget: overBudget(
        { triangles, drawCalls, memoryTotal: memory.total ?? 0, memoryGeometry: geometry, programs: memory.programs ?? 0 },
        BUDGETS[config.quality],
      ),
      ...(image ? { image } : {}),
      ...(stand ? { stand: { units: stand.units, triangles: stand.triangles } } : {}),
    }
  } finally {
    if (stand) {
      stand.dispose()
      app.engine.fitShadowArea(app.world.stationCom)
    }
  }
}

export async function runDiagnostics(state: UrlState): Promise<DiagReport> {
  const t0 = performance.now()
  const startedAt = new Date().toISOString()
  const consoleLines = captureConsole()
  const mode = state.diag === 'quick' ? 'quick' : 'full'
  const panel = new Panel()
  panel.progress('Сведения об адаптере…', 0, 1)
  const environment = await collectEnvironment()

  const hasWebGpu = !('error' in environment.webgpu)
  const backends: BackendKind[] =
    state.backend === 'auto' ? (mode === 'quick' ? [hasWebGpu ? 'webgpu' : 'webgl2'] : hasWebGpu ? ['webgpu', 'webgl2'] : ['webgl2']) : [state.backend]
  const qualities: QualityName[] = mode === 'quick' ? ['high'] : ['low', 'medium', 'high', 'ultra']
  const views = viewList(mode)
  const files: ZipEntry[] = []
  const runs: ConfigRun[] = []
  const total = backends.length * qualities.length * views.length
  let done = 0

  for (const backend of backends) {
    for (const quality of qualities) {
      const run: ConfigRun = {
        requestedBackend: backend,
        backend: null,
        depthMode: null,
        quality,
        width: 0,
        height: 0,
        pixelRatio: 0,
        createMs: 0,
        firstFrameMs: 0,
        programsAfterFirstFrame: 0,
        timestampQuery: false,
        views: [],
        deviceLost: [],
      }
      runs.push(run)
      let app: App | null = null
      try {
        panel.progress(`${backend}, ${quality}: создание сцены…`, done, total)
        const canvas = freshCanvas()
        const c0 = performance.now()
        app = await App.create(canvas, { ...state, q: quality, backend, shot: true, ui: false, rate: 0, diag: '' }, { trackTimestamp: true })
        run.createMs = Math.round(performance.now() - c0)
        const renderer = app.engine.renderer
        renderer.onDeviceLost = (info) => run.deviceLost.push(`${info.message}${info.reason ? ` (${info.reason})` : ''}`)
        run.backend = app.engine.backend
        run.depthMode = app.engine.depthMode
        run.timestampQuery = timestampsAvailable(app)
        const f0 = performance.now()
        app.frame(0)
        await app.engine.finish()
        run.firstFrameMs = Math.round(performance.now() - f0)
        run.programsAfterFirstFrame = (renderer.info.memory as unknown as { programs?: number }).programs ?? 0
        run.width = canvas.width
        run.height = canvas.height
        run.pixelRatio = renderer.getPixelRatio()

        for (const spec of views) {
          panel.progress(`${backend}, ${quality}: ${spec.name}…`, done, total)
          try {
            const capture = quality === 'high' || (quality === 'low' && spec.stand !== true && spec.name === 'overview-day')
            run.views.push(
              await measureView(app, spec, { quality, frames: state.frames, capture, prefix: `${backend}-${quality}` }, files, () => run.deviceLost.length > 0),
            )
          } catch (error) {
            run.views.push({
              view: spec.name,
              frameMs: summarize([]),
              cpuMs: summarize([]),
              gpuMs: null,
              longTasks: 0,
              triangles: 0,
              drawCalls: 0,
              memory: {},
              overBudget: [],
              error: String(error instanceof Error ? error.message : error),
            })
          }
          done++
          if (run.deviceLost.length > 0) break
        }
      } catch (error) {
        run.error = String(error instanceof Error ? error.message : error)
      } finally {
        app?.dispose()
      }
    }
  }

  const report: DiagReport = {
    kind: 'salyut7-diag',
    version: 1,
    startedAt,
    ms: Math.round(performance.now() - t0),
    mode,
    url: location.href,
    three: REVISION,
    environment,
    capabilities: capabilityTable(),
    budgets: BUDGETS,
    runs,
    console: consoleLines,
  }
  files.unshift({ name: 'report.json', data: new TextEncoder().encode(JSON.stringify(report, null, 1)) })
  const zip = makeZip(files, new Date())
  panel.finish(report, zip)
  return report
}
