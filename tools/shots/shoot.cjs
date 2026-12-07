#!/usr/bin/env node
/**
 * Съёмка контрольных кадров.
 *
 *   npm run shots                         все ракурсы из views.json на обоих бэкендах
 *   npm run shots -- --smoke              только ракурсы с пометкой smoke, уменьшенный кадр
 *   npm run shots -- --view имя[,имя]     выбранные ракурсы
 *   npm run shots -- --backend webgl2     один бэкенд (webgpu | webgl2 | both)
 *   npm run shots -- --w 1280 --h 720     размер кадра
 *   npm run shots -- --params "pos=..."   произвольный ракурс без записи в views.json (имя: adhoc)
 *   npm run shots -- --params "..." --name hatch   то же с именем файла hatch.png
 *   npm run shots -- --dist               снимать собранный сайт из dist/ (иначе сервер разработки);
 *                                         сайт отдаётся из подкаталога /-/ без заголовков изоляции
 *                                         (COOP/COEP), как его отдаёт GitHub Pages
 *   npm run shots -- --dist-dir каталог   то же из другого каталога сборки
 *   npm run shots -- --out каталог        куда складывать кадры (по умолчанию tools/shots/out)
 *
 * Страница сообщает о готовности кадра через window.__done, сведения о кадре кладёт в
 * window.__result, ошибку — в window.__error (см. src/main.ts).
 *
 * Ракурсы с параметром test=<имя> — численные проверки рендера (src/checks): страница сама
 * сравнивает буфер кадра с расчётом и отдаёт отчёт; проваленная проверка считается ошибкой.
 *
 * В песочнице нет видеокарты: оба бэкенда работают на программном рендере (SwiftShader).
 * Флаги запуска для WebGPU подобраны опытом, см. docs/research/06-threejs-platform.md.
 * Браузеры запускаются строго по одному: программный рендер занимает все ядра.
 *
 * Код завершения: 0 — все кадры сняты без ошибок; 2 — есть ошибки страницы, тайм-ауты
 * или сообщения об ошибках в консоли.
 */
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')

const ROOT = path.resolve(__dirname, '..', '..')
const WEBGPU_FLAGS = ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan']
const IGNORED_CONSOLE = [
  /GL Driver Message \(OpenGL, Performance/,
  // Обе схемы глубины запрашиваются намеренно: рендерер сообщает, какую из них отбросил.
  /Logarithmic depth buffer is ignored when reversed depth buffer is enabled/,
]

function parseArgs(argv) {
  const o = { backend: 'both', w: 1280, h: 720, out: path.join(__dirname, 'out'), timeout: 600000 }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--smoke') o.smoke = true
    else if (a === '--dist') o.dist = true
    else if (a === '--dist-dir') {
      o.dist = true
      o.distDir = path.resolve(argv[++i])
    }
    else if (a === '--view') o.views = argv[++i].split(',')
    else if (a === '--backend') o.backend = argv[++i]
    else if (a === '--w') o.w = Number(argv[++i])
    else if (a === '--h') o.h = Number(argv[++i])
    else if (a === '--out') o.out = path.resolve(argv[++i])
    else if (a === '--params') o.params = argv[++i]
    else if (a === '--name') o.name = argv[++i]
    else if (a === '--page') o.page = argv[++i]
    else if (a === '--timeout') o.timeout = Number(argv[++i])
    else if (a === '--quiet') o.quiet = true
    else throw new Error(`Неизвестный аргумент: ${a}`)
  }
  if (!['both', 'webgpu', 'webgl2'].includes(o.backend)) throw new Error('--backend: webgpu | webgl2 | both')
  if (o.smoke && !argv.includes('--w')) {
    o.w = 640
    o.h = 360
  }
  return o
}

/** Переменные окружения, с которыми загрузчик Vulkan находит программный драйвер. */
function browserEnv(webgpu) {
  const env = { ...process.env }
  if (!webgpu || env.VK_DRIVER_FILES || env.VK_ICD_FILENAMES) return env
  if (env.CHROMIUM_WEBGL_RENDERER === 'swiftshader-llvm-fast' && fs.existsSync('/opt/swiftshader-llvm-fast/vk_swiftshader_icd.json')) return env
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json')
  if (fs.existsSync(icd)) env.VK_ICD_FILENAMES = icd
  return env
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.bin': 'application/octet-stream',
  '.map': 'application/json',
}

/**
 * Простой статический сервер для собранного сайта. Сайт отдаётся из подкаталога `prefix`, как на
 * GitHub Pages (https://<владелец>.github.io/<репозиторий>/), и без заголовков COOP/COEP, которых
 * Pages не ставит: так ловятся абсолютные пути к ресурсам и зависимость от SharedArrayBuffer.
 */
function serveDist(dir, prefix = '/-/') {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (!urlPath.startsWith(prefix)) {
        res.writeHead(404).end('outside site prefix')
        return
      }
      let file = path.normalize(path.join(dir, urlPath.slice(prefix.length)))
      if (!file.startsWith(dir)) {
        res.writeHead(403).end()
        return
      }
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
      fs.readFile(file, (err, data) => {
        if (err) {
          res.writeHead(404).end('not found')
          return
        }
        res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' })
        res.end(data)
      })
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      resolve({ url: `http://127.0.0.1:${server.address().port}${prefix}`, close: () => new Promise((r) => server.close(r)) })
    })
  })
}

async function serveDev() {
  const { createServer } = await import('vite')
  const server = await createServer({ root: ROOT, logLevel: 'warn', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false } })
  await server.listen()
  const address = server.httpServer.address()
  return { url: `http://127.0.0.1:${address.port}/`, close: () => server.close() }
}

async function shootBackend(backend, views, base, o, report) {
  const webgpu = backend === 'webgpu'
  const browser = await chromium.launch({ args: webgpu ? WEBGPU_FLAGS : [], env: browserEnv(webgpu) })
  try {
    for (const view of views) {
      // Окно браузера — ровно по кадру ракурса, чтобы снимок страницы совпадал с холстом.
      const context = await browser.newContext({ viewport: { width: view.w || o.w, height: view.h || o.h }, deviceScaleFactor: 1 })
      const page = await context.newPage()
      const entry = { view: view.name, backend, console: [] }
      page.on('console', (m) => {
        const type = m.type()
        if (type !== 'error' && type !== 'warning') return
        const text = m.text()
        // Сообщения драйвера программного рендера о производительности к странице не относятся.
        if (IGNORED_CONSOLE.some((re) => re.test(text))) return
        entry.console.push(`[${type}] ${text}`.slice(0, 600))
      })
      page.on('pageerror', (e) => entry.console.push(`[pageerror] ${e.message}`.slice(0, 600)))
      page.on('crash', () => {
        entry.crashed = true
      })
      const params = new URLSearchParams(view.params || '')
      params.set('shot', '1')
      params.set('ui', '0')
      params.set('backend', backend)
      params.set('w', String(view.w || o.w))
      params.set('h', String(view.h || o.h))
      const url = `${base}${view.page || o.page || ''}?${params.toString().replace(/%2C/g, ',').replace(/%3A/g, ':')}`
      entry.url = url
      const t0 = Date.now()
      try {
        await page.goto(url, { timeout: 120000, waitUntil: 'load' })
        await page.waitForFunction('window.__done === true || !!window.__error', null, { timeout: o.timeout, polling: 100 })
      } catch (e) {
        entry.timeout = true
        entry.console.push(`[harness] ${String(e.message || e).slice(0, 300)}`)
      }
      entry.ms = Date.now() - t0
      entry.error = await page.evaluate('window.__error || null').catch((e) => String(e))
      entry.result = await page.evaluate('window.__result || null').catch(() => null)
      const file = path.join(o.out, backend, `${view.name}.png`)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      try {
        await page.screenshot({ path: file, timeout: 120000 })
        entry.file = path.relative(ROOT, file)
      } catch (e) {
        entry.console.push(`[harness] screenshot: ${String(e.message || e).slice(0, 300)}`)
      }
      if (entry.result && entry.result.backend && entry.result.backend !== backend) {
        entry.console.push(`[harness] запрошен ${backend}, работает ${entry.result.backend}`)
        entry.backendMismatch = true
      }
      if (entry.result && entry.result.check && entry.result.pass !== true) entry.checkFailed = true
      report.shots.push(entry)
      const bad = entry.error || entry.timeout || entry.crashed || entry.backendMismatch || entry.checkFailed || entry.console.length > 0
      if (!o.quiet) {
        const r = entry.result
        const stats = !r
          ? 'нет данных'
          : r.check
            ? `проверка ${r.check}: ${r.items.filter((i) => i.pass).length}/${r.items.filter((i) => !i.informational || i.pass).length}`
            : `${Math.round((r.triangles || 0) / 1000)}k tri, ${r.drawCalls} calls`
        console.log(`${bad ? '✗' : '✓'} ${backend.padEnd(6)} ${view.name.padEnd(28)} ${String(entry.ms).padStart(6)} мс  ${stats}`)
        if (r && r.check) {
          for (const i of r.items) {
            const tol =
              typeof i.minimum === 'number'
                ? `не меньше ${i.minimum}`
                : i.relative
                  ? `±${+(i.tolerance * 100).toFixed(2)} %`
                  : `±${+i.tolerance.toPrecision(4)}`
            const mark = i.pass ? '✓' : i.informational ? 'i' : '✗'
            console.log(`    ${mark} ${i.name.padEnd(16)} ожидалось ${i.expected.toPrecision(5)}, получено ${Number(i.measured).toPrecision(5)} (${tol})  ${i.about}`)
          }
        }
        for (const line of entry.console) console.log(`    ${line}`)
        if (entry.error) console.log(`    [error] ${String(entry.error).slice(0, 800)}`)
      }
      await context.close()
    }
  } finally {
    await browser.close().catch(() => {})
  }
}

/** Сравнение двух кадров силами браузера (без дополнительных зависимостей). */
async function diffShots(pairs) {
  if (pairs.length === 0) return []
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent('<canvas id="c"></canvas>')
    const out = []
    for (const pair of pairs) {
      const a = fs.readFileSync(pair.a).toString('base64')
      const b = fs.readFileSync(pair.b).toString('base64')
      const d = await page.evaluate(
        async ([a64, b64]) => {
          const load = (s) =>
            new Promise((resolve, reject) => {
              const img = new Image()
              img.onload = () => resolve(img)
              img.onerror = reject
              img.src = `data:image/png;base64,${s}`
            })
          const [ia, ib] = await Promise.all([load(a64), load(b64)])
          if (ia.width !== ib.width || ia.height !== ib.height) return { sizeMismatch: true }
          const grab = (img) => {
            const c = document.createElement('canvas')
            c.width = img.width
            c.height = img.height
            const g = c.getContext('2d', { willReadFrequently: true })
            g.drawImage(img, 0, 0)
            return g.getImageData(0, 0, img.width, img.height).data
          }
          const da = grab(ia)
          const db = grab(ib)
          let sum = 0
          let above = 0
          let max = 0
          for (let i = 0; i < da.length; i += 4) {
            const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]))
            sum += d
            if (d > 8) above++
            if (d > max) max = d
          }
          const n = da.length / 4
          return { meanAbs: +(sum / n).toFixed(3), pctAbove8: +((100 * above) / n).toFixed(3), max }
        },
        [a, b],
      )
      out.push({ view: pair.view, ...d })
    }
    return out
  } finally {
    await browser.close().catch(() => {})
  }
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  let views
  if (o.params !== undefined) {
    views = [{ name: o.name || 'adhoc', params: o.params }]
  } else {
    views = JSON.parse(fs.readFileSync(path.join(__dirname, 'views.json'), 'utf8'))
    if (o.views) {
      const missing = o.views.filter((n) => !views.some((v) => v.name === n))
      if (missing.length > 0) throw new Error(`Нет таких ракурсов: ${missing.join(', ')}`)
      views = views.filter((v) => o.views.includes(v.name))
    } else if (o.smoke) views = views.filter((v) => v.smoke)
  }
  if (views.length === 0) throw new Error('Нет ракурсов для съёмки')

  const server = o.dist ? await serveDist(o.distDir || path.join(ROOT, 'dist')) : await serveDev()
  const backends = o.backend === 'both' ? ['webgl2', 'webgpu'] : [o.backend]
  const report = { startedAt: new Date().toISOString(), width: o.w, height: o.h, source: o.dist ? 'dist' : 'dev', shots: [], diffs: [] }
  try {
    for (const backend of backends) await shootBackend(backend, views, server.url, o, report)
  } finally {
    await server.close()
  }

  if (backends.length === 2) {
    const pairs = views
      .map((v) => ({ view: v.name, a: path.join(o.out, 'webgl2', `${v.name}.png`), b: path.join(o.out, 'webgpu', `${v.name}.png`) }))
      .filter((p) => fs.existsSync(p.a) && fs.existsSync(p.b))
    report.diffs = await diffShots(pairs)
    if (!o.quiet) {
      for (const d of report.diffs) {
        console.log(`≈ ${d.view.padEnd(28)} расхождение бэкендов: среднее ${d.meanAbs}, доля пикселей >8: ${d.pctAbove8}%, максимум ${d.max}`)
      }
    }
  }

  fs.mkdirSync(o.out, { recursive: true })
  fs.writeFileSync(path.join(o.out, 'report.json'), JSON.stringify(report, null, 1))
  const failed = report.shots.filter((s) => s.error || s.timeout || s.crashed || s.backendMismatch || s.checkFailed || s.console.length > 0)
  if (!o.quiet) console.log(`Кадров: ${report.shots.length}, с замечаниями: ${failed.length}. Отчёт: ${path.relative(ROOT, path.join(o.out, 'report.json'))}`)
  process.exit(failed.length > 0 ? 2 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
