/**
 * Стенд материалов, три света: Солнце, диск Земли и лампа салона.
 *
 * Переключение — только яркостью и направлением, никогда `visible`, `castShadow`, добавлением света
 * и сменой `scene.environmentNode` после первого кадра: каждое из этого пересобирает все материалы,
 * 1–1,5 с на каждый (досье 07, раздел 8.3). Поэтому всё создаётся здесь, до первого кадра.
 *
 *   Солнце   `engine.sunLight` (лк × экспозиция), направление — положением.
 *   Земля    окружение «шапка Земли» (src/render/earthCap.ts): направление на центр, угловой радиус
 *            340 км, яркость диска ρ·E·(g/F)/π, цвет — EARTHSHINE_RGB.
 *   Салон    одна точечная лампа (кд, закон обратных квадратов), цвет D50 ≈ 5000 К, 200 лк под ней.
 */

import { type DirectionalLight, type Light, type Object3D, PointLight } from 'three/webgpu'
import { setMaterialExposure } from '../materials/library'
import { EarthCapEnvironment } from '../render/earthCap'
import type { Engine } from '../render/engine'
import { SUN_ILLUMINANCE } from '../render/exposure'
import type { BenchLight } from './materialsLayout'
import { INTERIOR_LUX, INTERIOR_RGB, LAMP_HEIGHT, type Vec3, earthAlpha, earthRadiance, lampIntensity } from './materialsPhotometry'

/** Куда направлены источники и на какой высоте лампа. */
export interface RigAim {
  /** Единичный вектор на Солнце. */
  sun: Vec3
  /** Единичный вектор на центр Земли. */
  earth: Vec3
  /** Положение лампы, м. */
  lamp: Vec3
}

export class LightRig {
  readonly cap: EarthCapEnvironment
  readonly sun: DirectionalLight
  readonly lamp: PointLight
  private lampHeight = LAMP_HEIGHT

  constructor(engine: Engine) {
    const { scene } = engine
    // Прочие источники движка гасятся и прячутся до первого кадра: свет только свой.
    scene.traverse((object: Object3D) => {
      const light = object as Light
      if (light.isLight && light !== engine.sunLight) {
        light.intensity = 0
        light.visible = false
      }
    })
    this.sun = engine.sunLight
    this.sun.castShadow = false
    this.sun.intensity = 0
    this.sun.target.position.set(0, 0, 0)

    // Если движок уже ведёт своё окружение Земли, берём его: второе присвоение пересобрало бы материалы.
    const own = (engine as unknown as { earthCap?: EarthCapEnvironment }).earthCap
    this.cap = own ?? new EarthCapEnvironment()
    if (!own) scene.environmentNode = this.cap.node
    this.cap.angularRadius = earthAlpha()
    this.cap.setLuminance(0, 1)

    this.lamp = new PointLight(0xffffff, 0, 0, 2)
    this.lamp.color.setRGB(INTERIOR_RGB[0], INTERIOR_RGB[1], INTERIOR_RGB[2])
    this.lamp.castShadow = false
    this.lamp.position.set(0, 0, LAMP_HEIGHT)
    scene.add(this.lamp)
  }

  /** Всё погашено (яркости ноль), экспозиция `k` для светящихся материалов. */
  dark(k: number): void {
    setMaterialExposure(k)
    this.sun.intensity = 0
    this.cap.setLuminance(0, k)
    this.lamp.intensity = 0
  }

  /**
   * Горит один свет `mode`, остальные погашены; `k` — множитель экспозиции кадра, `aim` — направления.
   * Лампа стоит в `aim.lamp`, а её сила подобрана так, чтобы под ней было INTERIOR_LUX лк.
   */
  light(mode: BenchLight, k: number, aim: RigAim): void {
    this.dark(k)
    const [sx, sy, sz] = aim.sun
    this.sun.position.set(sx * 10, sy * 10, sz * 10)
    this.cap.direction.set(aim.earth[0], aim.earth[1], aim.earth[2]).normalize()
    this.lamp.position.set(aim.lamp[0], aim.lamp[1], aim.lamp[2])
    this.lampHeight = Math.max(1e-3, aim.lamp[2])
    if (mode === 'sun') this.sun.intensity = SUN_ILLUMINANCE * k
    else if (mode === 'earth') this.cap.setLuminance(earthRadiance(), k)
    else this.lamp.intensity = lampIntensity(INTERIOR_LUX, this.lampHeight) * k
  }
}
