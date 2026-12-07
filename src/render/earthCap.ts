/**
 * Свет от Земли: окружение «шапка Земли» (досье 07, раздел 5; досье 05, раздел 6.4; досье 08, раздел 5).
 *
 * С орбиты Земля — диск углового радиуса α = arcsin(R/(R+h)) (71,43° на высоте 350 км). Здесь он
 * считается диском одинаковой яркости L, остальное небо чёрное. Узел отдаёт эту картину материалам
 * Standard и Physical через `scene.environmentNode`: и рассеянную часть, и отражения, от матовых
 * до зеркальных. Lambert и Phong окружение сцены не читают: им свет от Земли не достаётся.
 *
 *   рассеянная часть  освещённость от диска E = π·L·FF(β), β — угол между нормалью и направлением
 *                     на центр Земли, FF — доля диска с весом косинуса (форм-фактор, замкнутая
 *                     формула И. Килеса). FF = sin²α·cos β, пока диск целиком над горизонтом
 *                     площадки (β ≤ 90° − α), ноль, когда целиком под ним (β ≥ 90° + α, 161,43°
 *                     на 350 км), между ними — формула частично видимого диска. Матовая площадка
 *                     альбедо ρ лицом к Земле: ρ·L·sin²α (0,8986 на 350 км), боком: ρ·L·0,3007.
 *   отражения         направление выборки и шероховатость r приходят из контекста three.js.
 *                     Зеркало видит диск с краем точно на угле α; с ростом r край размывается
 *                     (полуширина w = 1,2·r^1,25 + 0,004 рад) и картина переходит в FF по направлению
 *                     выборки (доля smoothstep(0,2; 1; r)). Подгонка — по PMREM той же сцены
 *                     в лаборатории досье 07: разница 0,3–1,5 из 255 от матового до зеркального.
 *
 * Чего здесь нет: яркость диска одна на весь диск (у терминатора освещённая часть шапки ярче
 * тёмной: досье 05, раздел 6.4, боком при z = 60° — 0,378 вместо 0,336 от надира); станция
 * не заслоняет Землю сама себе (это дело затенения в экранном пространстве и запечённой
 * видимости неба, PROMPT 7.2); атмосфера и лимб не светятся отдельно.
 *
 * Яркость L считает модель света от Земли (src/space/earthshine.ts): кд/м² по альбедо под станцией
 * и зенитному углу Солнца. Сюда она приходит умноженной на экспозицию кадра, как силы источников
 * в движке (src/render/engine.ts), в цвете света от Земли.
 *
 * Подключение:
 *   - узел присваивается `scene.environmentNode` один раз, до первого кадра: присваивание
 *     пересобирает все материалы (досье 07, раздел 8.3); дальше меняются только числа —
 *     `direction`, `angularRadius`, `radiance` (или `update`, `setLuminance`);
 *   - все униформы — в группе `renderGroup`: обычная униформа внутри окружения сцены замерзает
 *     после первого кадра (досье 07, раздел 5.3); проверка `test=earthcap` это ловит;
 *   - фону нужен свой узел (`backgroundNode()`): общий с окружением узел замерзает в окружении.
 */

import { Color, type Node, type NodeBuilder, Vector3 } from 'three/webgpu'
import { Fn, If, PI, acos, atan, float, max, mix, normalWorld, renderGroup, smoothstep, uniform } from 'three/tsl'
import { R_EARTH_MEAN } from '../core/constants'

type F = Node<'float'>
type V3 = Node<'vec3'>

/** Подгонка размытия края под PMREM (досье 07, раздел 5): w = BLUR_K·r^BLUR_P + BLUR_MIN, рад. */
const BLUR_K = 1.2
const BLUR_P = 1.25
const BLUR_MIN = 0.004
/** Доля рассеянной картины в отражении: от 0 при r = BLEND_FROM до 1 при r = BLEND_TO. */
const BLEND_FROM = 0.2
const BLEND_TO = 1
/**
 * Порог ветви частичной видимости: k² = 1 − cos²β/sin²α. Ниже порога диск целиком над горизонтом
 * площадки или целиком под ним; скачок между ветвями на пороге — меньше 10⁻⁸.
 */
const PARTIAL = 1e-4
/** Нижняя граница шероховатости в формуле размытия: степень нуля в шейдере не определена. */
const MIN_ROUGHNESS = 1e-4
/**
 * Пределы углового радиуса в шейдере, рад: при α = 0 и α = 90° в формуле деление на ноль
 * (бесконечность в WGSL не определена). Настоящие значения — 60–73°.
 */
const ALPHA_MIN = 1e-3
const ALPHA_MAX = Math.PI / 2 - 1e-3

/** Высота орбиты по умолчанию, м: до первого кадра с данными мира. */
const DEFAULT_ALTITUDE = 350e3

/**
 * Цвет света от Земли, линейные RGB с единичной яркостью по Rec. 709. Лабораторное допущение
 * (0,80; 1,00; 1,25) из досье 08, раздел 5 [D]: на снимке STS-63 грани, обращённые к Земле,
 * ещё синее (хроматичность 17,5/35,3/47,2 %), и цвет зависит от облачности.
 */
export const EARTHSHINE_RGB: readonly [number, number, number] = (() => {
  const [r, g, b] = [0.8, 1.0, 1.25]
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return [r / y, g / y, b / y] as const
})()

/** Угловой радиус Земли с расстояния `distance` от её центра, рад. */
export function earthAngularRadius(distance: number, radius = R_EARTH_MEAN): number {
  return Math.asin(Math.min(1, radius / Math.max(distance, radius)))
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x))
}

function smoothstepJs(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * Форм-фактор диска углового радиуса `alpha` для площадки, нормаль которой составляет с направлением
 * на центр диска угол с косинусом `cosBeta`: доля освещённости, E = π·L·FF. Замкнутая формула
 * (И. Килес, «sphere ambient occlusion»), сверена с численным интегралом в tests/earthcap.test.ts.
 */
export function capFormFactor(cosBeta: number, alpha: number): number {
  const s = Math.sin(clamp(alpha, 0, Math.PI / 2))
  if (s <= 0) return 0
  const h2 = 1 / (s * s)
  const nl = clamp(cosBeta, -1, 1)
  const k2 = 1 - h2 * nl * nl
  if (k2 <= PARTIAL) return Math.max(0, nl) / h2
  const c = clamp(-nl * Math.sqrt((h2 - 1) / (1 - nl * nl)), -1, 1)
  const a = nl * Math.acos(c) - Math.sqrt(k2 * (h2 - 1))
  return Math.max(0, (a / h2 + Math.atan(Math.sqrt(k2 / (h2 - 1)))) / Math.PI)
}

/** Полуширина размытия края диска в отражении при шероховатости `roughness`, рад. */
export function capEdgeHalfWidth(roughness: number): number {
  return BLUR_K * Math.max(roughness, MIN_ROUGHNESS) ** BLUR_P + BLUR_MIN
}

/**
 * То же, что считает узел, на единицу яркости диска: что видит направление выборки с косинусом
 * `cosBeta` к центру диска при шероховатости `roughness`. Для проверок и тестов; при r ≥ 1 —
 * форм-фактор, при r → 0 — диск с краем на угле α.
 */
export function capEnvironmentFactor(cosBeta: number, alpha: number, roughness: number): number {
  const a = clamp(alpha, ALPHA_MIN, ALPHA_MAX)
  const beta = Math.acos(clamp(cosBeta, -1, 1))
  const w = capEdgeHalfWidth(roughness)
  const sharp = 1 - smoothstepJs(a - w, a + w, beta)
  const t = smoothstepJs(BLEND_FROM, BLEND_TO, roughness)
  return sharp + (capFormFactor(cosBeta, a) - sharp) * t
}

/** Форм-фактор диска в шейдере: та же формула, что в `capFormFactor`. */
function formFactorNode(cosBeta: F, alpha: F): F {
  const s = alpha.sin()
  const h2 = s.mul(s).reciprocal()
  const nl = cosBeta.clamp(-1, 1)
  const k2 = float(1).sub(h2.mul(nl).mul(nl))
  const ff = max(nl, 0).div(h2).toVar()
  If(k2.greaterThan(PARTIAL), () => {
    const h1 = h2.sub(1)
    const c = nl.negate().mul(h1.div(float(1).sub(nl.mul(nl))).sqrt()).clamp(-1, 1)
    const a = nl.mul(acos(c)).sub(k2.mul(h1).sqrt())
    ff.assign(max(a.div(h2).add(atan(k2.div(h1).sqrt())).div(PI), 0))
  })
  return ff
}

/** Контекст, который three.js передаёт узлу окружения или фона. */
interface EnvironmentContext {
  /**
   * Направление выборки в осях сцены. В окружении материала — вектор отражения или нормаль (vec3);
   * в фоне — поворот фона, умноженный на направление (vec4 с w = 1).
   */
  getUV?: (textureNode: null, builder: NodeBuilder) => Node<'vec3'> | Node<'vec4'>
  /** Шероховатость: в отражениях — шероховатость материала, в освещённости — 1, в фоне — размытие фона. */
  getTextureLevel?: (textureNode: null) => F
}

/** Что даёт модель света от Земли: направление на центр, угловой радиус, яркость диска. */
export interface EarthCapState {
  /** Единичный вектор от станции к центру Земли в осях сцены. */
  direction: { x: number; y: number; z: number }
  /** Угловой радиус диска Земли, рад. */
  angularRadius: number
  /** Яркость диска, кд/м², без экспозиции. */
  radiance: number
}

export class EarthCapEnvironment {
  /** Униформы узла, все в группе `renderGroup`; для других узлов, которым нужна та же картина. */
  readonly uniforms = {
    direction: uniform(new Vector3(0, -1, 0)).setGroup(renderGroup),
    angularRadius: uniform(earthAngularRadius(R_EARTH_MEAN + DEFAULT_ALTITUDE)).setGroup(renderGroup),
    radiance: uniform(new Color(0, 0, 0)).setGroup(renderGroup),
  }

  /**
   * Направление на центр Земли, единичный вектор в осях сцены. Это значение униформы: менять
   * на месте (`copy`, `set`), не заменять объект.
   */
  readonly direction: Vector3 = this.uniforms.direction.value
  /** Яркость диска: линейные RGB, кд/м², уже умноженные на экспозицию. Менять на месте. */
  readonly radiance: Color = this.uniforms.radiance.value

  /** Узел окружения: присваивается `scene.environmentNode` один раз. */
  readonly node: V3 = this.build()

  /** Угловой радиус диска Земли, рад. */
  get angularRadius(): number {
    return this.uniforms.angularRadius.value
  }

  set angularRadius(value: number) {
    this.uniforms.angularRadius.value = value
  }

  /**
   * Яркость диска `luminance` (кд/м²) в цвете `rgb` (линейные RGB единичной яркости, по умолчанию —
   * цвет света от Земли), умноженная на экспозицию `exposure`.
   */
  setLuminance(luminance: number, exposure: number, rgb: readonly [number, number, number] = EARTHSHINE_RGB): void {
    const k = luminance * exposure
    this.radiance.setRGB(rgb[0] * k, rgb[1] * k, rgb[2] * k)
  }

  /** Всё сразу из модели света от Земли; `exposure` — множитель экспозиции кадра. */
  update(state: EarthCapState, exposure: number): void {
    this.direction.set(state.direction.x, state.direction.y, state.direction.z).normalize()
    this.angularRadius = state.angularRadius
    this.setLuminance(state.radiance, exposure)
  }

  /** Форм-фактор диска при текущем угловом радиусе (см. `capFormFactor`). */
  formFactor(cosBeta: number): number {
    return capFormFactor(cosBeta, this.uniforms.angularRadius.value)
  }

  /**
   * Тот же диск для `scene.backgroundNode` (для проверок и отладки): отдельный узел на тех же
   * униформах — общий с окружением узел в окружении замерзает (досье 07, раздел 5.3).
   */
  backgroundNode(): V3 {
    return this.build()
  }

  private build(): V3 {
    const { direction, angularRadius, radiance } = this.uniforms
    // Тип задан заранее: иначе three.js может вызвать функцию, спрашивая тип узла вне контекста
    // окружения, и запомнить результат без направления выборки.
    return Fn((builder: NodeBuilder) => {
      const context = builder.context as EnvironmentContext
      // У фона направление приходит как vec4 (w = 1): без отбрасывания w нормировка и скалярное
      // произведение испорчены, и диск заливает почти всё небо.
      const sampled = context.getUV ? (context.getUV(null, builder) as Node<'vec4'>).xyz : normalWorld
      const roughness = context.getTextureLevel ? float(context.getTextureLevel(null)) : float(1)
      const alpha = angularRadius.clamp(ALPHA_MIN, ALPHA_MAX)
      const cosBeta = sampled.normalize().dot(direction.normalize()).clamp(-1, 1)
      const beta = acos(cosBeta)
      const w = roughness.max(MIN_ROUGHNESS).pow(BLUR_P).mul(BLUR_K).add(BLUR_MIN)
      const sharp = smoothstep(alpha.sub(w), alpha.add(w), beta).oneMinus()
      const diffuse = formFactorNode(cosBeta, alpha)
      const t = smoothstep(BLEND_FROM, BLEND_TO, roughness)
      return radiance.mul(mix(sharp, diffuse, t)) as V3
    }, 'vec3')()
  }
}
