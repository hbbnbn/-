#!/usr/bin/env node
/**
 * Журнал запросов страницы с атмосферой takram: страница не должна обращаться к чужим хостам
 * (правило 8) и не должна запрашивать файлы takram (stars.bin, stbn.bin), которых на сайте нет.
 *
 *   node vendor/takram/netcheck.cjs                      lab/sky.html, оба бэкенда
 *   node vendor/takram/netcheck.cjs --backend webgl2     один бэкенд (webgpu | webgl2 | both)
 *   node vendor/takram/netcheck.cjs --page lab/sky.html --params "t=...&earth=test"
 *
 * Поднимает сервер разработки Vite на 127.0.0.1, открывает страницу в режиме съёмки (как
 * tools/shots/shoot.cjs), пропускает запросы к 127.0.0.1 и обрывает все остальные, записывая их.
 * Печатает число запросов по хостам и список запросов к assets/.
 * Код завершения: 0 — чужих запросов и запросов к assets/takram нет, кадр готов; 1 — иначе.
 *
 * Запускает браузер с программным рендером: на общей машине — под той же блокировкой, что съёмка.
 */
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..', '..')
const WEBGPU_FLAGS = ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan']
const DEFAULT_PARAMS = 't=1984-07-25T15:20:00Z&pos=-14,9,22&tgt=-980,-250,22&q=low&earth=test&near=1&frames=1'

function parseArgs(argv) {
  const o = { backend: 'both', page: 'lab/sky.html', params: DEFAULT_PARAMS, w: 640, h: 360, timeout: 900000 }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--backend') o.backend = argv[++i]
    else if (a === '--page') o.page = argv[++i]
    else if (a === '--params') o.params = argv[++i]
    else if (a === '--timeout') o.timeout = Number(argv[++i])
    else throw new Error(`Неизвестный аргумент: ${a}`)
  }
  if (!['both', 'webgpu', 'webgl2'].includes(o.backend)) throw new Error('--backend: webgpu | webgl2 | both')
  return o
}

/** Переменные окружения, с которыми загрузчик Vulkan находит программный драйвер (как в shoot.cjs). */
function browserEnv(webgpu) {
  const env = { ...process.env }
  if (!webgpu || env.VK_DRIVER_FILES || env.VK_ICD_FILENAMES) return env
  if (env.CHROMIUM_WEBGL_RENDERER === 'swiftshader-llvm-fast' && fs.existsSync('/opt/swiftshader-llvm-fast/vk_swiftshader_icd.json')) return env
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json')
  if (fs.existsSync(icd)) env.VK_ICD_FILENAMES = icd
  return env
}

async function check(backend, base, o) {
  const webgpu = backend === 'webgpu'
  const browser = await chromium.launch({ args: webgpu ? WEBGPU_FLAGS : [], env: browserEnv(webgpu) })
  const requests = []
  try {
    const context = await browser.newContext({ viewport: { width: o.w, height: o.h }, deviceScaleFactor: 1 })
    // Все запросы проходят здесь, включая запросы потоков (workers) страницы.
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url())
      const local = url.protocol === 'data:' || url.protocol === 'blob:' || url.hostname === '127.0.0.1'
      requests.push({ url: url.href, host: url.host || url.protocol, local })
      return local ? route.continue() : route.abort('blockedbyclient')
    })
    const page = await context.newPage()
    const params = new URLSearchParams(o.params)
    params.set('shot', '1')
    params.set('ui', '0')
    params.set('backend', backend)
    params.set('w', String(o.w))
    params.set('h', String(o.h))
    const t0 = Date.now()
    await page.goto(`${base}${o.page}?${params.toString()}`, { timeout: 120000, waitUntil: 'load' })
    await page.waitForFunction('window.__done === true || !!window.__error', null, { timeout: o.timeout, polling: 200 })
    const error = await page.evaluate('window.__error || null')
    const result = await page.evaluate('window.__result || null')
    await context.close()
    return { backend, ms: Date.now() - t0, error, result, requests }
  } finally {
    await browser.close().catch(() => {})
  }
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  const { createServer } = await import('vite')
  const server = await createServer({ root: ROOT, logLevel: 'warn', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false } })
  await server.listen()
  const base = `http://127.0.0.1:${server.httpServer.address().port}/`
  let failed = false
  try {
    for (const backend of o.backend === 'both' ? ['webgl2', 'webgpu'] : [o.backend]) {
      const r = await check(backend, base, o)
      const hosts = new Map()
      for (const q of r.requests) hosts.set(q.host, (hosts.get(q.host) ?? 0) + 1)
      const foreign = r.requests.filter((q) => !q.local)
      const takram = r.requests.filter((q) => q.url.includes('/assets/takram'))
      const assets = [...new Set(r.requests.filter((q) => q.url.includes('/assets/')).map((q) => new URL(q.url).pathname))]
      const actual = r.result && r.result.backend ? r.result.backend : '?'
      console.log(`${backend} (работает ${actual}): ${r.requests.length} запросов за ${r.ms} мс`)
      for (const [host, n] of hosts) console.log(`  ${host}: ${n}`)
      console.log(`  к assets/: ${assets.length ? assets.join(', ') : 'нет'}`)
      console.log(`  к чужим хостам: ${foreign.length ? foreign.map((q) => q.url).join(', ') : 'нет'}`)
      console.log(`  к assets/takram: ${takram.length ? takram.map((q) => q.url).join(', ') : 'нет'}`)
      if (r.error) console.log(`  ошибка страницы: ${String(r.error).slice(0, 400)}`)
      if (foreign.length || takram.length || r.error || actual !== backend) failed = true
    }
  } finally {
    await server.close()
  }
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
