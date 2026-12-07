/**
 * Свет от Земли: окружение «шапка Земли» (досье 07, раздел 5; досье 05, раздел 6.4).
 *
 * С орбиты Земля — диск углового радиуса α = arcsin(R/(R+h)) (71,43° на высоте 350 км). Здесь он
 * считается диском одинаковой яркости L, остальное небо чёрное. Узел отдаёт эту картину материалам
 * Standard и Physical через `scene.environmentNode`: и рассеянную часть, и отражения, от матовых
 * до зеркальных. Lambert и Phong окружение сцены не читают: им свет от Земли не достаётся.
 *
 *   рассеянная часть  освещённость от диска E = π·L·FF(β), β — угол между нормалью и направлением
 *                     на центр Земли, FF — доля видимого диска (форм-фактор, замкнутая формула
 *                     И. Килеса). FF = sin²α·cos β, пока диск целиком над горизонтом площадки
 *                     (β ≤ 90° − α), ноль, когда целиком под ним (β ≥ 90° + α, 161,4° на 350 км),
 *                     между ними — формула частично видимого диска. Матовая площадка альбедо ρ
 *                     лицом к Земле: ρ·L·sin²α (sin²α = 0,8986 на 350 км); боком: ρ·L·0,3007.
 *   отражения         направление выборки и шероховатость r приходят из контекста three.js.
 *                     Зеркало видит диск с краем точно на угле α; с ростом r край размывается
 *                     (полуширина w = 1,2·r^1,25 + 0,004 рад) и картина переходит в FF по направлению
 *                     выборки (доля smoothstep(0,2; 1; r)). Подгонка — по PMREM той же сцены
 *                     в лаборатории досье 07: разница 0,3–1,5 из 255 от матового до зеркального.
 *
 * Яркость диска по досье 05, раздел 6.4: L = ρ·E_солнца·(g(z)/F)/π, где z — зенитный угол Солнца
 * в подспутниковой точке, g(z) — нормированная освещённость горизонтальной площадки (таблица
 * на 340 км, с хвостом до z ≈ 105°), F = (R/(R+h))² = 0,9012 на той же высоте. Отношение g/F —
 * средний косинус освещения по видимой шапке; от высоты в пределах 300–420 км почти не зависит.
 *
 * Подключение:
 *   - узел присваивается `scene.environmentNode` один раз: присваивание пересобирает все
 *     материалы (досье 07, раздел 8.3); дальше каждый кадр меняются только числа — `direction`,
 *     `angularRadius`, `radiance` (или `setLuminance`);
 *   - все униформы — в группе `renderGroup`: обычная униформа внутри окружения сцены замерзает
 *     после первого кадра (досье 07, раздел 5.3);
 *   - фону нужен свой узел (`backgroundNode()`): общий с окружением узел замерзает в окружении.
 */

import { Color, type Node, type NodeBuilder, Vector3 } from 'three/webgpu'
import { Fn, If, PI, acos, atan, float, max, mix, normalWorld, renderGroup, smoothstep, uniform } from 'three/tsl'
import { R_EARTH_MEAN } from '../core/constants'
import { SUN_ILLUMINANCE } from './exposure'

type F = Node<'float'>
type V3 = Node<'vec3'>

/** Подгонка размытия края под PMREM (досье 07, раздел 5): w = BLUR_K·r^BLUR_P + BLUR_MIN, рад. */
const BLUR_K = 1.2
const BLUR_P = 1.25
const BLUR_MIN = 0.004
/** Доля рассеянной картины: от 0 при r = BLEND_FROM до 1 при r = BLEND_TO. */
const BLEND_FROM = 0.2
const BLEND_TO = 1
/**
 * Порог ветви частичной видимости: k² = 1 − cos²β/sin²α. Ниже порога диск целиком над горизонтом
 * площадки или целиком под ним; разрыв между ветвями на пороге — около 10⁻¹⁰.
 */
const PARTIAL = 1e-4
/** Нижняя граница шероховатости в формуле размытия: степень нуля в шейдере не определена. */
const MIN_ROUGHNESS = 1e-4

/** Высота орбиты по умолчанию, м: до первого кадра с данными мира. */
const DEFAULT_ALTITUDE = 350e3

/**
 * Нормированная освещённость горизонтальной площадки g(z) = E/(ρ·E_солнца) на высоте 340 км
 * (досье 05, раздел 6.4): зенитный угол Солнца в подспутниковой точке, градусы → g.
 * До 75° g = 0,8984·cos z; дальше — таблица.
 */
const NADIR_TABLE: readonly (readonly [number, number])[] = [
  [75, 0.2325],
  [85, 0.0803],
  [90, 0.018],
  [95, 0.002],
  [100, 0.00023],
  [105, 0],
]
const NADIR_ZENITH = 0.8984
/** Видимая доля полусферы F = (R/(R+h))² на 340 км: делитель в L = ρ·E·(g/F)/π. */
const NADIR_VIEW_FACTOR = 0.9012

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

/**
 * Форм-фактор диска углового радиуса `alpha` для площадки, нормаль которой составляет с направлением
 * на центр диска угол с косинусом `cosBeta`: доля освещённости, E = π·L·FF. Замкнутая формула
 * (И. Килес, «sphere ambient occlusion»), сверена с численным интегралом в tests/earthcap.test.ts.
 */
export function capFormFactor(cosBeta: number, alpha: number): number {
  const s = Math.sin(alpha)
  const h2 = 1 / (s * s)
  const nl = Math.min(1, Math.max(-1, cosBeta))
  const k2 = 1 - h2 * nl * nl
  if (k2 <= PARTIAL) return Math.max(0, nl) / h2
  const c = Math.min(1, Math.max(-1, -nl * Math.sqrt((h2 - 1) / (1 - nl * nl))))
  const a = nl * Math.acos(c) - Math.sqrt(k2 * (h2 - 1))
  return Math.max(0, (a / h2 + Math.atan(Math.sqrt(k2 / (h2 - 1)))) / Math.PI)
}

/** g(z) из досье 05, раздел 6.4: освещённость площадки, обращённой к надиру, на единицу ρ·E_солнца. */
export function earthshineNadirFactor(sunZenith: number): number {
  const z = (Math.abs(sunZenith) * 180) / Math.PI
  const first = NADIR_TABLE[0]!
  if (z <= first[0]) return NADIR_ZENITH * Math.cos(Math.abs(sunZenith))
  for (let i = 1; i < NADIR_TABLE.length; i++) {
    const [z1, g1] = NADIR_TABLE[i]!
    if (z <= z1) {
      const [z0, g0] = NADIR_TABLE[i - 1]!
      return g0 + ((g1 - g0) * (z - z0)) / (z1 - z0)
    }
  }
  return 0
}

/**
 * Яркость диска Земли, кд/м²: L = ρ·E_солнца·(g(z)/F)/π. `sunZenith` — зенитный угол Солнца
 * в подспутниковой точке, рад; `albedo` — отражательная способность на верхней границе атмосферы
 * (0,3 — средняя по Земле; позже — по карте под станцией, досье 05).
 */
export function earthCapLuminance(sunZenith: number, albedo = 0.3, sunIlluminance = SUN_ILLUMINANCE): number {
  return (albedo * sunIlluminance * (earthshineNadirFactor(sunZenith) / NADIR_VIEW_FACTOR)) / Math.PI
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
  getUV?: (textureNode: null, builder: NodeBuilder) => V3
  getTextureLevel?: (textureNode: null) => F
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

  /** Яркость диска `luminance` (кд/м²) с цветом света от Земли, умноженная на экспозицию. */
  setLuminance(luminance: number, exposure: number): void {
    const k = luminance * exposure
    this.radiance.setRGB(EARTHSHINE_RGB[0] * k, EARTHSHINE_RGB[1] * k, EARTHSHINE_RGB[2] * k)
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
    // Тип задан заранее: иначе three.js может вызвать функцию, спрашивая тип узла вне контекста
    // окружения, и запомнить результат без направления выборки.
    const { direction, angularRadius: alpha, radiance } = this.uniforms
    return Fn((builder: NodeBuilder) => {
      const context = builder.context as EnvironmentContext
      const sampled = context.getUV ? context.getUV(null, builder) : normalWorld
      const roughness = context.getTextureLevel ? float(context.getTextureLevel(null)) : float(1)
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
