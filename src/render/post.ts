/**
 * Цепочка кадра: сцена в буфер с плавающей точкой → ореол ярких источников → тональная кривая и sRGB.
 *
 * Сцена всегда рисуется в промежуточный буфер: так обратная глубина получает буфер глубины с
 * плавающей точкой и на WebGL2 (досье 06, раздел 3.4). Тональная кривая и перевод в sRGB
 * выполняются рендерером на выходе цепочки.
 */

import type { Camera, Scene, WebGPURenderer } from 'three/webgpu'
import { RenderPipeline } from 'three/webgpu'
import { pass } from 'three/tsl'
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

export class FramePipeline {
  readonly pipeline: RenderPipeline
  /** Узел ореола или null, если ореол выключен. */
  readonly bloomNode: ReturnType<typeof bloom> | null

  constructor(renderer: WebGPURenderer, scene: Scene, camera: Camera, options: PostOptions) {
    this.pipeline = new RenderPipeline(renderer)
    const scenePass = pass(scene, camera, { samples: Math.max(1, options.samples) > 1 ? options.samples : 0 })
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

  dispose(): void {
    this.pipeline.dispose()
  }
}
