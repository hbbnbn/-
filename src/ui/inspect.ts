/**
 * Осмотр деталей: подсказка с названием при наведении и карточка паспорта по щелчку.
 *
 * Карточка показывает то, что записано в паспорте детали: название, назначение, насколько
 * достоверны сведения и насколько точно деталь воспроизведена, по каким досье она построена.
 */

import type { App } from '../app/app'
import type { CraftView } from '../craft/assembly'
import type { PartDef } from '../craft/part'
import { getLang, t } from './i18n'

/** Сколько курсор должен простоять на месте, прежде чем появится подсказка, мс. */
const HOVER_DWELL = 160
/** Смещение указателя, после которого нажатие считается перетаскиванием, пикселей. */
const CLICK_SLOP = 5

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  parent.appendChild(node)
  return node
}

export interface Selection {
  view: CraftView
  index: number
  part: PartDef
}

export class Inspector {
  private readonly tip: HTMLDivElement
  private readonly card: HTMLDivElement
  private hoverTimer = 0
  private down: { x: number; y: number; time: number } | null = null
  private selected: Selection | null = null
  private on = true
  private readonly abort = new AbortController()

  constructor(private readonly app: App) {
    this.tip = el('div', 'inspect-tip', document.body)
    this.card = el('div', 'hud-panel inspect-card', document.body)
    this.tip.hidden = true
    this.card.hidden = true

    const canvas = app.canvas
    const options = { signal: this.abort.signal }
    canvas.addEventListener('pointermove', (e) => this.onMove(e), options)
    canvas.addEventListener('pointerleave', () => this.hideTip(), options)
    canvas.addEventListener('pointerdown', (e) => this.onDown(e), options)
    canvas.addEventListener('pointerup', (e) => this.onUp(e), options)
    canvas.addEventListener('wheel', () => this.hideTip(), { ...options, passive: true })
  }

  get enabled(): boolean {
    return this.on
  }

  set enabled(value: boolean) {
    this.on = value
    if (!value) {
      this.hideTip()
      this.select(null)
    }
  }

  get selection(): Selection | null {
    return this.selected
  }

  /** Закрывает карточку и снимает подсветку. */
  close(): void {
    this.select(null)
  }

  dispose(): void {
    this.abort.abort()
    this.select(null)
    this.tip.remove()
    this.card.remove()
  }

  private hideTip(): void {
    window.clearTimeout(this.hoverTimer)
    this.tip.hidden = true
  }

  private onMove(e: PointerEvent): void {
    this.hideTip()
    if (!this.on || e.buttons !== 0) return
    const x = e.offsetX
    const y = e.offsetY
    this.hoverTimer = window.setTimeout(() => {
      void this.app.pickPart(x, y).then((hit) => {
        if (!hit || !this.on) return
        this.tip.textContent = hit.part.name[getLang()]
        this.tip.style.left = `${x + 14}px`
        this.tip.style.top = `${y + 16}px`
        this.tip.hidden = false
      })
    }, HOVER_DWELL)
  }

  private onDown(e: PointerEvent): void {
    this.hideTip()
    this.down = e.button === 0 ? { x: e.offsetX, y: e.offsetY, time: performance.now() } : null
  }

  private onUp(e: PointerEvent): void {
    const down = this.down
    this.down = null
    if (!this.on || !down || e.button !== 0) return
    if (Math.hypot(e.offsetX - down.x, e.offsetY - down.y) > CLICK_SLOP) return
    if (performance.now() - down.time > 500) return
    void this.app.pickPart(e.offsetX, e.offsetY).then((hit) => this.select(hit))
  }

  private select(selection: Selection | null): void {
    if (this.selected && this.selected.view !== selection?.view) this.selected.view.highlight(null)
    this.selected = selection
    if (!selection) {
      this.card.hidden = true
      return
    }
    selection.view.highlight(selection.index)
    this.fill(selection.part)
    this.card.hidden = false
  }

  private fill(part: PartDef): void {
    const lang = getLang()
    const card = this.card
    card.replaceChildren()

    const close = el('button', 'inspect-close', card, '×')
    close.type = 'button'
    close.title = t('inspect.close')
    close.addEventListener('click', () => this.select(null))

    el('div', 'hud-title', card, part.name[lang])
    el('div', 'inspect-id', card, part.id)
    if (part.about) el('p', 'inspect-about', card, part.about[lang])

    const row = (label: string, value: string) => {
      const line = el('div', 'hud-row', card)
      el('span', 'hud-label', line, label)
      el('span', 'hud-value', line, value)
    }
    row(t('inspect.fidelity'), t(`inspect.fidelity.${part.fidelity}`))
    row(t('inspect.confidence'), t(`inspect.confidence.${part.confidence}`))

    el('div', 'inspect-heading', card, t('inspect.sources'))
    if (part.sources.length === 0) {
      el('div', 'inspect-source', card, t('inspect.sources.none'))
    } else {
      for (const source of part.sources) {
        const text = source.section
          ? t('inspect.source.section', { dossier: source.dossier, section: source.section })
          : t('inspect.source', { dossier: source.dossier })
        el('div', 'inspect-source', card, source.note ? `${text} — ${source.note}` : text)
      }
    }
  }
}
