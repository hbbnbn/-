/**
 * Сдержанная индикация поверх кадра: время, высота, точка под станцией, освещение, сведения о рендере.
 * Обычный DOM поверх холста; убирается клавишей H.
 */

import type { App } from '../app/app'
import { RAD } from '../core/constants'
import { isoFromJd } from '../core/time'
import { eciToEcef, geodeticFromEcef } from '../sim/frames'
import { getLang, t, type StringKey } from './i18n'
import { hasFlag } from '../sim/timeline'
import { Vector3 } from 'three'

const _ecef = new Vector3()

/** Ускорение для индикации: целые без дробной части, малые — с одним-двумя знаками. */
function formatRate(rate: number): string {
  if (rate >= 10) return String(Math.round(rate))
  if (rate >= 1) return String(Math.round(rate * 10) / 10)
  return String(Math.round(rate * 100) / 100)
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  parent.appendChild(node)
  return node
}

export class Hud {
  private readonly root: HTMLDivElement
  private readonly rows = new Map<string, HTMLSpanElement>()
  private readonly rowElements = new Map<string, HTMLDivElement>()
  private lastUpdate = 0

  constructor(private readonly app: App) {
    this.root = el('div', 'hud', document.body)

    const info = el('div', 'hud-panel hud-info', this.root)
    const title = el('div', 'hud-title', info)
    title.textContent = t('app.title')
    for (const key of ['time', 'complex', 'eva', 'altitude', 'position', 'light', 'exposure', 'rate', 'backend', 'frame'] as const) {
      const row = el('div', 'hud-row', info)
      this.rowElements.set(key, row)
      const label = el('span', 'hud-label', row)
      label.textContent = t(`hud.${key}`)
      this.rows.set(key, el('span', 'hud-value', row))
    }

    const help = el('div', 'hud-panel hud-help', this.root)
    const helpTitle = el('div', 'hud-title', help)
    helpTitle.textContent = t('help.title')
    for (const key of ['orbit', 'look', 'pan', 'zoom', 'fly', 'time', 'inspect', 'hide'] as const) {
      const row = el('div', 'hud-row', help)
      row.textContent = t(`help.${key}`)
    }
  }

  toggle(): void {
    this.root.classList.toggle('hud-hidden')
  }

  private set(key: string, value: string): void {
    const node = this.rows.get(key)
    if (node && node.textContent !== value) node.textContent = value
  }

  /**
   * Ускорение времени: запрошенное; при поиске события — куда идём; если фактическое ниже запрошенного —
   * оба и причина; после посадки на событие — что и когда произойдёт.
   */
  private rateText(): string {
    const { world } = this.app
    if (this.app.paused) return t('hud.rate.paused')
    const effective = `×${formatRate(world.effectiveRate)}`
    if (world.seeking) return `${effective} → ${t('hud.rate.seek')}`
    const requested = `×${formatRate(world.clock.rate)}`
    const event = world.lastEvent
    if (event && world.clock.t < event.t + 10) {
      const at = isoFromJd(world.clock.jdAt(event.t)).slice(11, 19)
      return `${requested} · ${t(event.kind === 'sunrise' ? 'event.sunrise' : 'event.sunset')} ${at}`
    }
    if (world.limitReason && world.effectiveRate < world.clock.rate * 0.95) {
      return `${effective} ${t('hud.rate.of')} ${requested} · ${t(world.limitReason as StringKey)}`
    }
    return requested
  }

  /** Состав комплекса по ленте времени: что стоит на переднем и заднем узлах; станция без питания. */
  private complexText(): string {
    const { world } = this.app
    const lang = getLang()
    const free = t('hud.port.free')
    const text = t('hud.complex.value', {
      front: world.complex.front?.name[lang] ?? free,
      aft: world.complex.aft?.name[lang] ?? free,
    })
    return hasFlag(world.flagMask, 'power.off') ? `${text} · ${t('hud.complex.dead')}` : text
  }

  update(): void {
    const now = performance.now()
    if (now - this.lastUpdate < 200) return
    this.lastUpdate = now

    const { world, engine } = this.app
    const jd = world.clock.jd
    this.set('time', isoFromJd(jd).replace('T', ' ').replace(/\.\d+Z$/, '').replace('Z', ''))
    this.set('complex', this.complexText())
    const eva = world.complex.eva
    const evaRow = this.rowElements.get('eva')
    if (evaRow) evaRow.hidden = eva === null
    if (eva) this.set('eva', t('hud.eva.value', { n: eva.n, crew: eva.crew[getLang()] }))
    this.set('altitude', `${(world.altitude / 1000).toFixed(1)} ${t('unit.km')}`)

    const geo = geodeticFromEcef(eciToEcef(world.station.position, jd, _ecef))
    const lat = geo.latitude * RAD
    const lon = geo.longitude * RAD
    this.set(
      'position',
      `${Math.abs(lat).toFixed(1)}° ${t(lat >= 0 ? 'lat.n' : 'lat.s')}, ${Math.abs(lon).toFixed(1)}° ${t(lon >= 0 ? 'lon.e' : 'lon.w')}`,
    )

    const lit = world.sunVisibility
    this.set('light', t(lit >= 0.999 ? 'hud.light.sun' : lit <= 0.001 ? 'hud.light.shadow' : 'hud.light.penumbra'))
    this.set('exposure', `EV ${engine.ev100.toFixed(1)}`)
    this.set('rate', this.rateText())
    this.set('backend', engine.backend === 'webgpu' ? 'WebGPU' : 'WebGL2')
    this.set(
      'frame',
      `${engine.stats.frameMs.toFixed(1)} ${t('unit.ms')} · ${(engine.stats.triangles / 1000).toFixed(0)}k △ · ${engine.stats.drawCalls}`,
    )
  }
}
