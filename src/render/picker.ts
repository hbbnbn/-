/**
 * Выбор детали указателем.
 *
 * Под курсором рисуется один пиксель сцены особым материалом, который вместо цвета пишет номер
 * объекта, номер детали внутри него и расстояние до поверхности. Так выбор точен до пикселя,
 * не зависит от числа треугольников и одинаково работает для слитой геометрии и для экземпляров.
 *
 * Объект становится выбираемым после `makePickable`; у его геометрии должен быть атрибут
 * `partIndex` (на вершину или на экземпляр).
 */

import {
  FloatType,
  NearestFilter,
  NodeMaterial,
  PerspectiveCamera,
  RenderTarget,
  type Object3D,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu'
import { attribute, positionView, uniform, vec4 } from 'three/tsl'

/** Слой, на котором лежат выбираемые объекты (в дополнение к основному слою 0). */
export const PICK_LAYER = 1

let nextId = 1
const pickables = new Map<number, Object3D>()

/** Делает объект выбираемым. Номер хранится в `userData.pickId`. */
export function makePickable(object: Object3D): void {
  const id = nextId++
  object.userData.pickId = id
  object.layers.enable(PICK_LAYER)
  pickables.set(id, object)
}

/** Снимает объект с учёта (вызывается при удалении геометрии). */
export function releasePickable(object: Object3D): void {
  const id = object.userData.pickId as number | undefined
  if (id !== undefined) pickables.delete(id)
}

export interface PickHit {
  object: Object3D
  /** Номер детали в построенной геометрии аппарата. */
  partIndex: number
  /** Расстояние от камеры до поверхности, м. */
  distance: number
}

export class Picker {
  private readonly target = new RenderTarget(1, 1, { type: FloatType, magFilter: NearestFilter, minFilter: NearestFilter })
  private readonly camera = new PerspectiveCamera()
  private readonly material = new NodeMaterial()
  private busy = false

  constructor(
    private readonly renderer: WebGPURenderer,
    private readonly scene: Scene,
  ) {
    const id = uniform(0).onObjectUpdate(({ object }) => ((object as Object3D | null)?.userData.pickId as number | undefined) ?? 0)
    this.material.outputNode = vec4(id, attribute('partIndex', 'float'), positionView.length(), 1)
    this.material.lights = false
    this.material.fog = false
    this.camera.layers.set(PICK_LAYER)
    this.camera.matrixAutoUpdate = false
  }

  /**
   * Что находится под точкой кадра (x, y) в пикселях холста CSS; (0, 0) — левый верхний угол.
   * `width` и `height` — размер холста в тех же единицах. Пока идёт предыдущий запрос, новый отклоняется (null).
   */
  async pick(view: PerspectiveCamera, x: number, y: number, width: number, height: number): Promise<PickHit | null> {
    if (this.busy || width <= 0 || height <= 0) return null
    this.busy = true
    try {
      const { renderer, scene, camera } = this
      camera.fov = view.fov
      camera.aspect = view.aspect
      camera.near = view.near
      camera.far = view.far
      camera.setViewOffset(width, height, Math.floor(x), Math.floor(y), 1, 1)
      camera.updateProjectionMatrix()
      view.updateMatrixWorld()
      camera.matrixWorld.copy(view.matrixWorld)
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert()

      const previous = {
        target: renderer.getRenderTarget(),
        override: scene.overrideMaterial,
        background: scene.background,
        backgroundNode: scene.backgroundNode,
      }
      scene.overrideMaterial = this.material
      scene.background = null
      scene.backgroundNode = null
      renderer.setRenderTarget(this.target)
      try {
        renderer.render(scene, camera)
      } finally {
        renderer.setRenderTarget(previous.target)
        scene.overrideMaterial = previous.override
        scene.background = previous.background
        scene.backgroundNode = previous.backgroundNode
      }

      const pixel = (await renderer.readRenderTargetPixelsAsync(this.target, 0, 0, 1, 1)) as Float32Array
      const id = Math.round(pixel[0] ?? 0)
      const object = pickables.get(id)
      if (!object) return null
      return { object, partIndex: Math.round(pixel[1] ?? 0), distance: pixel[2] ?? 0 }
    } finally {
      this.busy = false
    }
  }

  dispose(): void {
    this.target.dispose()
    this.material.dispose()
  }
}
