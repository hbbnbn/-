/**
 * События модели, на которые можно встать часами: восход и заход Солнца для станции.
 *
 * Событие — смена логического признака по модельному времени. Признаки берутся из слоя по расписанию
 * (орбита, Солнце), который вычисляется на любой момент напрямую, поэтому момент события находится
 * делением отрезка пополам с любой нужной точностью, а не ловится шагами кадра.
 */

/** Восход — над лимбом Земли показался край солнечного диска; заход — исчез последний край. */
export type EventKind = 'sunrise' | 'sunset'

export interface SimEvent {
  kind: EventKind
  /** Секунды модельного времени от эпохи часов. */
  t: number
}

/**
 * Первая смена признака на отрезке (from, to]. Отрезок просматривается кусками не длиннее `chunk` секунд
 * (признак не должен меняться дважды внутри куска), смена уточняется делением пополам до `tolerance`.
 * Возвращает первый момент, где признак уже другой, или null, если смены нет.
 */
export function firstTransition(
  predicate: (t: number) => boolean,
  from: number,
  to: number,
  chunk: number,
  tolerance: number,
): number | null {
  if (!(to > from)) return null
  const initial = predicate(from)
  let lo = from
  while (lo < to) {
    const hi = Math.min(to, lo + chunk)
    if (predicate(hi) !== initial) {
      let a = lo
      let b = hi
      while (b - a > tolerance) {
        const mid = (a + b) / 2
        if (predicate(mid) === initial) a = mid
        else b = mid
      }
      return b
    }
    lo = hi
  }
  return null
}
