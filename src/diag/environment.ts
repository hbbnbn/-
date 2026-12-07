/**
 * Сведения о браузере и видеокарте для диагностического отчёта: что за адаптер, какие у него
 * необязательные возможности и пределы. Программный адаптер песочницы объявляет сразу все
 * форматы сжатия; настольные видеокарты — нет, поэтому отчёт с настоящей машины обязателен.
 */

export interface WebGpuReport {
  vendor: string
  architecture: string
  device: string
  description: string
  isFallbackAdapter: boolean
  features: string[]
  limits: Record<string, number>
  preferredFormat: string
}

export interface WebGl2Report {
  vendor: string
  renderer: string
  unmaskedVendor: string
  unmaskedRenderer: string
  maxTextureSize: number
  maxSamples: number
  maxRenderbufferSize: number
  extensions: string[]
}

export interface EnvironmentReport {
  userAgent: string
  platform: string
  hardwareConcurrency: number
  deviceMemoryGb: number | null
  devicePixelRatio: number
  screen: { width: number; height: number }
  viewport: { width: number; height: number }
  crossOriginIsolated: boolean
  webgpu: WebGpuReport | { error: string }
  webgl2: WebGl2Report | { error: string }
}

interface GpuLike {
  requestAdapter(options?: { powerPreference?: string }): Promise<AdapterLike | null>
  getPreferredCanvasFormat(): string
}
interface AdapterLike {
  info?: { vendor?: string; architecture?: string; device?: string; description?: string }
  isFallbackAdapter?: boolean
  features: Iterable<string>
  limits: Record<string, unknown>
}

async function probeWebGpu(): Promise<WebGpuReport | { error: string }> {
  const gpu = (navigator as unknown as { gpu?: GpuLike }).gpu
  if (!gpu) return { error: 'navigator.gpu отсутствует' }
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) return { error: 'адаптер не выдан' }
    const limits: Record<string, number> = {}
    for (const key in adapter.limits) {
      const value = adapter.limits[key]
      if (typeof value === 'number') limits[key] = value
    }
    const info = adapter.info ?? {}
    return {
      vendor: info.vendor ?? '',
      architecture: info.architecture ?? '',
      device: info.device ?? '',
      description: info.description ?? '',
      isFallbackAdapter: adapter.isFallbackAdapter === true,
      features: [...adapter.features].sort(),
      limits,
      preferredFormat: gpu.getPreferredCanvasFormat(),
    }
  } catch (error) {
    return { error: String(error) }
  }
}

function probeWebGl2(): WebGl2Report | { error: string } {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { powerPreference: 'high-performance' })
  if (!gl) return { error: 'контекст WebGL2 не создан' }
  try {
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    const report: WebGl2Report = {
      vendor: String(gl.getParameter(gl.VENDOR)),
      renderer: String(gl.getParameter(gl.RENDERER)),
      unmaskedVendor: debug ? String(gl.getParameter(debug.UNMASKED_VENDOR_WEBGL)) : '',
      unmaskedRenderer: debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : '',
      maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
      maxSamples: Number(gl.getParameter(gl.MAX_SAMPLES)),
      maxRenderbufferSize: Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)),
      extensions: (gl.getSupportedExtensions() ?? []).sort(),
    }
    return report
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

export async function collectEnvironment(): Promise<EnvironmentReport> {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { platform?: string } }
  return {
    userAgent: navigator.userAgent,
    platform: nav.userAgentData?.platform ?? navigator.platform ?? '',
    hardwareConcurrency: navigator.hardwareConcurrency ?? 0,
    deviceMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    devicePixelRatio: window.devicePixelRatio || 1,
    screen: { width: screen.width, height: screen.height },
    viewport: { width: window.innerWidth, height: window.innerHeight },
    crossOriginIsolated: window.crossOriginIsolated === true,
    webgpu: await probeWebGpu(),
    webgl2: probeWebGl2(),
  }
}
