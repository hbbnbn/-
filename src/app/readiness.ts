/**
 * Учёт отложенной работы для режима съёмки.
 *
 * В рендере многое выполняется не сразу: генерация геометрии в фоновых потоках, запекание текстур,
 * загрузка плиток Земли, съёмка карты окружения по частям, компиляция конвейеров. Кадр для проверки
 * можно снимать только тогда, когда вся такая работа закончена, иначе он зависит от того, что
 * успело догрузиться. Каждая подсистема сообщает о начале и конце своей работы здесь.
 */

export class Readiness {
  private readonly pending = new Map<number, string>()
  private next = 1
  private waiters: (() => void)[] = []

  /** Отмечает начало работы; возвращает функцию, которую нужно вызвать по её окончании. */
  begin(label: string): () => void {
    const id = this.next++
    this.pending.set(id, label)
    let done = false
    return () => {
      if (done) return
      done = true
      this.pending.delete(id)
      if (this.pending.size === 0) {
        const waiters = this.waiters
        this.waiters = []
        for (const resolve of waiters) resolve()
      }
    }
  }

  /** Отмечает работу, представленную обещанием. */
  track<T>(label: string, promise: Promise<T>): Promise<T> {
    const end = this.begin(label)
    return promise.finally(end)
  }

  /** Названия незаконченных работ. */
  get labels(): string[] {
    return [...this.pending.values()]
  }

  get idle(): boolean {
    return this.pending.size === 0
  }

  /**
   * Ждёт, пока вся работа закончится. По истечении `timeoutMs` отклоняется с перечнем того,
   * что не закончилось.
   */
  whenIdle(timeoutMs: number): Promise<void> {
    if (this.idle) return Promise.resolve()
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== finish)
        reject(new Error(`Не дождались окончания работ: ${this.labels.join(', ')}`))
      }, timeoutMs)
      const finish = (): void => {
        clearTimeout(timer)
        resolve()
      }
      this.waiters.push(finish)
    })
  }
}
