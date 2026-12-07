/**
 * Сообщение о неустранимой ошибке поверх страницы: заголовок, подсказка, подробности и,
 * если есть, кнопка действия (например, перезапуска).
 */

export interface FatalAction {
  label: string
  run: () => void
}

export function showFatal(title: string, hint: string, details?: string, action?: FatalAction): HTMLElement {
  document.querySelector('.fatal')?.remove()
  const box = document.createElement('div')
  box.className = 'fatal'
  box.setAttribute('role', 'alert')
  const h = document.createElement('h1')
  h.textContent = title
  const p = document.createElement('p')
  p.textContent = hint
  box.append(h, p)
  if (action) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'fatal-action'
    button.textContent = action.label
    button.addEventListener('click', action.run)
    box.append(button)
  }
  if (details) {
    const pre = document.createElement('pre')
    pre.textContent = details
    box.append(pre)
  }
  document.body.appendChild(box)
  return box
}
