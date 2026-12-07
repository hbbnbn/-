/**
 * Цепочка кадра: сцена в буфер с плавающей точкой → ореол ярких источников → тональная кривая и sRGB.
 *
 * Сцена всегда рисуется в промежуточный буфер: так обратная глубина получает буфер глубины с
 * плавающей точкой и на WebGL2 (досье 06, раздел 3.4). Тональная кривая и перевод в sRGB
 * выполняются рендерером на выходе цепочки.
 */

import type { Camera, Scene, WebGPURenderer } from 'three/webgpu'
import { DataUtils, FloatType, HalfFloatType, RenderPipeline } from 'three/webgpu'
import { context, min, pass, vec4 } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'

export interface PostOptions {
  /** Число выборок сглаживания сценового прохода. */
  samples: number
  bloom: boolean
}

/**
 * Параметры ореола. Яркости сцены уже умножены на экспозицию, белая матовая поверхность на Солнце
 * даёт около единицы; порог чуть выше, чтобы светились только блики, Солнце и пересвеченные участки.
 */
export const BLOOM = { strength: 0.04, radius: 0.7, threshold: 1.6 } as const

/**
 * Верхний предел яркости в буфере сцены (в единицах после предэкспозиции, где белая поверхность
 * на Солнце — около единицы). Диск Солнца и блики от него на гладком металле в сотни тысяч раз
 * ярче; без ограничения половинная точность буфера (предел 65 504) переполняется, а бесконечность
 * превращается в ореоле в неисчезающие квадраты. Предел применяется к выходу каждого материала
 * до записи в буфер.
 */
export const LUMINANCE_LIMIT = 1e4

export class FramePipeline {
  readonly pipeline: RenderPipeline
  /** Проход сцены: его цель хранит линейную яркость кадра до ореола и тональной кривой. */
  readonly scenePass: ReturnType<typeof pass>
  /** Узел ореола или null, если ореол выключен. */
  readonly bloomNode: ReturnType<typeof bloom> | null

  constructor(renderer: WebGPURenderer, scene: Scene, camera: Camera, options: PostOptions) {
    this.pipeline = new RenderPipeline(renderer)
    const scenePass = pass(scene, camera, { samples: Math.max(1, options.samples) > 1 ? options.samples : 0 })
    // Ограничение яркости на выходе каждого материала внутри прохода сцены (включая фон).
    // Действует на основной выход материала; если проходу сцены понадобятся дополнительные выходы
    // (MRT), выход 'output' нужно будет ограничивать отдельно: при MRT three.js пишет в него
    // значение до этого крючка.
    scenePass.contextNode = context({
      getOutput: (output: ReturnType<typeof vec4>) => vec4(min(output.rgb, LUMINANCE_LIMIT), output.a),
    })
    this.scenePass = scenePass
    const color = scenePass.getTextureNode('output')
    if (options.bloom) {
      this.bloomNode = bloom(color, BLOOM.strength, BLOOM.radius, BLOOM.threshold)
      this.pipeline.outputNode = color.add(this.bloomNode)
    } else {
      this.bloomNode = null
      this.pipeline.outputNode = color
    }
  }

  render(): void {
    this.pipeline.render()
  }

  /**
   * Читает линейные значения буфера сцены (до ореола и тональной кривой) в прямоугольнике,
   * заданном от левого верхнего угла кадра в пикселях буфера. Возвращает RGBA построчно сверху
   * вниз. Нужен для численных проверок рендера; вызывать после `render()`.
   */
  async readLinear(renderer: WebGPURenderer, x: number, yTop: number, width = 1, height = 1): Promise<Float32Array> {
    const target = this.scenePass.renderTarget
    // На WebGL2 строки текстуры идут снизу вверх, на WebGPU — сверху вниз.
    const bottomUp = (renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend === true
    const y = bottomUp ? target.height - yTop - height : yTop
    const raw = await renderer.readRenderTargetPixelsAsync(target, x, y, width, height)
    const type = target.texture.type
    const out = new Float32Array(width * height * 4)
    for (let row = 0; row < height; row++) {
      const srcRow = bottomUp ? height - 1 - row : row
      for (let i = 0; i < width * 4; i++) {
        const v = (raw as ArrayLike<number>)[srcRow * width * 4 + i] ?? Number.NaN
        out[row * width * 4 + i] = type === HalfFloatType ? DataUtils.fromHalfFloat(v) : type === FloatType ? v : v / 255
      }
    }
    return out
  }

  dispose(): void {
    this.pipeline.dispose()
  }
}
