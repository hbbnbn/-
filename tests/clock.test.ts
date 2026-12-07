import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Rng } from '../src/core/random'
import { STEP, STEPS_PER_SECOND, SimClock, jdFromIso, julianDate } from '../src/core/time'
import { firstTransition } from '../src/sim/events'
import { AnalyticOrbit, elementsFromAltitudes, type OrbitState } from '../src/sim/orbit'
import { stepFreeBody } from '../src/sim/relative'
import { EVENT_LEAD, World, type DynamicModule, type RateLimit } from '../src/sim/world'

function makeWorld(iso = '1984-07-25T15:10:00Z'): World {
  return new World(
    new SimClock(jdFromIso(iso)),
    new AnalyticOrbit(
      elementsFromAltitudes({ epochJd: jdFromIso('1984-07-25T12:00:00Z'), perigeeAltitude: 340e3, apogeeAltitude: 360e3, inclinationDeg: 51.6, raanDeg: 140 }),
    ),
  )
}

/** Свободное тело в LIF рядом со станцией: шагает по точной приливной разности, как настоящие модули. */
class FreeBody implements DynamicModule {
  readonly name = 'free-body'
  readonly position = new Vector3()
  readonly velocity = new Vector3()
  steps = 0
  coarseCalls = 0
  coarseTime = 0
  limitValue: RateLimit | null = null
  private world: World | null = null
  private readonly before: OrbitState = { position: new Vector3(), velocity: new Vector3() }
  private readonly after: OrbitState = { position: new Vector3(), velocity: new Vector3() }

  reset(world: World): void {
    this.world = world
    this.position.set(12, -3, 0.5)
    this.velocity.set(0.01, 0.05, -0.02)
    this.steps = 0
    this.coarseCalls = 0
    this.coarseTime = 0
  }

  limit(): RateLimit | null {
    return this.limitValue
  }

  step(t: number): void {
    const world = this.world!
    world.orbit.stateAt(world.clock.jdAt(t), this.before)
    world.orbit.stateAt(world.clock.jdAt(t + STEP), this.after)
    stepFreeBody(this, STEP, this.before.position, this.after.position)
    this.steps++
  }

  coarse(_t: number, dt: number): void {
    this.coarseCalls++
    this.coarseTime += dt
  }
}

/** Доводит мир до шага `target` кадрами длительностью из `nextDt`. */
function runTo(world: World, target: number, nextDt: () => number): number {
  let frames = 0
  while (world.clock.step < target) {
    world.maxStepsPerAdvance = target - world.clock.step
    world.advance(nextDt())
    frames++
  }
  return frames
}

describe('часы модели', () => {
  it('время — целые шаги и доля следующего шага', () => {
    const clock = new SimClock(julianDate(1984, 7, 25))
    clock.rate = 100
    expect(clock.advance(0.5)).toBe(6000)
    expect(clock.t).toBe(50)
    clock.rate = 1
    expect(clock.advance(1 / 240)).toBe(0)
    expect(clock.alpha).toBe(0.5)
    expect(clock.advance(1 / 240)).toBe(1)
    expect(clock.alpha).toBe(0)
    expect(clock.step).toBe(6001)
    const jd = clock.jd
    clock.rebase()
    expect(clock.step).toBe(0)
    expect(clock.jd).toBeCloseTo(jd, 9)
  })

  it('лишние шаги отбрасываются, шаг не растёт', () => {
    const clock = new SimClock(julianDate(1984, 7, 25))
    expect(clock.advance(1, 1000, 50)).toBe(50)
    expect(clock.alpha).toBe(0)
    expect(clock.t).toBeCloseTo(50 / STEPS_PER_SECOND, 12)
  })

  it('первая смена признака находится делением пополам', () => {
    const t = firstTransition((x) => x > 3.3, 0, 10, 1, 1e-6)
    expect(t).not.toBeNull()
    expect(t!).toBeGreaterThan(3.3)
    expect(t! - 3.3).toBeLessThan(1e-6)
    expect(firstTransition((x) => x > 30, 0, 10, 1, 1e-6)).toBeNull()
  })
})

describe('шаги динамики', () => {
  it('состояние на шаге n не зависит от нарезки кадров (бит в бит)', () => {
    const target = 900
    const even = makeWorld()
    const ragged = makeWorld()
    const a = new FreeBody()
    const b = new FreeBody()
    even.addDynamic(a)
    ragged.addDynamic(b)
    const rng = new Rng('frames')
    const framesEven = runTo(even, target, () => 1 / 60)
    const framesRagged = runTo(ragged, target, () => 0.001 + (rng.uint32() / 2 ** 32) * 0.05)
    expect(framesEven).not.toBe(framesRagged)
    expect(a.steps).toBe(target)
    expect(b.steps).toBe(target)
    expect(Object.is(a.position.x, b.position.x) && Object.is(a.position.y, b.position.y) && Object.is(a.position.z, b.position.z)).toBe(true)
    expect(Object.is(a.velocity.x, b.velocity.x) && Object.is(a.velocity.y, b.velocity.y) && Object.is(a.velocity.z, b.velocity.z)).toBe(true)
    // Часы обоих на шаге 900; доля следующего шага у каждого своя — от последнего кадра.
    expect(even.clock.step).toBe(target)
    expect(ragged.clock.step).toBe(target)
    // Тело действительно двигалось.
    expect(a.position.distanceTo(new Vector3(12, -3, 0.5))).toBeGreaterThan(0.1)
  })

  it('модуль в контакте ограничивает ускорение, интерфейс получает причину', () => {
    const world = makeWorld()
    const body = new FreeBody()
    world.addDynamic(body)
    body.limitValue = { rate: 1, reason: 'test.contact' }
    world.clock.rate = 1000
    world.advance(0.5)
    expect(world.clock.t).toBeCloseTo(0.5, 9)
    expect(world.effectiveRate).toBeCloseTo(1, 9)
    expect(world.limitReason).toBe('test.contact')
    expect(body.steps).toBe(60)
  })

  it('бюджет шагов на кадр снижает ускорение, а не увеличивает шаг', () => {
    const world = makeWorld()
    const body = new FreeBody()
    world.addDynamic(body)
    world.maxStepsPerAdvance = 10
    world.clock.rate = 10
    world.advance(0.1)
    expect(world.clock.step).toBe(10)
    expect(world.clock.alpha).toBe(0)
    expect(body.steps).toBe(10)
    expect(world.limitReason).toBe('rate.limit.budget')
    expect(world.effectiveRate).toBeCloseTo(10 / STEPS_PER_SECOND / 0.1, 9)
  })

  it('выше 10× динамика шагает крупно, без основных шагов', () => {
    const world = makeWorld()
    const body = new FreeBody()
    world.addDynamic(body)
    world.clock.rate = 1000
    world.advance(0.1)
    expect(body.steps).toBe(0)
    expect(body.coarseCalls).toBe(1)
    expect(body.coarseTime).toBeCloseTo(100, 9)
    expect(world.clock.t).toBeCloseTo(100, 9)
  })

  it('переход на дату — не прокрутка: динамика берётся заново', () => {
    const world = makeWorld()
    const body = new FreeBody()
    world.addDynamic(body)
    world.advance(0.5)
    expect(body.steps).toBe(60)
    world.jumpTo(jdFromIso('1985-06-08T08:00:00Z'))
    expect(world.clock.step).toBe(0)
    expect(world.clock.alpha).toBe(0)
    expect(body.steps).toBe(0)
    expect(body.position.toArray()).toEqual([12, -3, 0.5])
  })
})

describe('«до события»', () => {
  it('встаёт за EVENT_LEAD секунд до восхода и сбрасывает ускорение', () => {
    const world = makeWorld()
    // Ночь: минута после ближайшего захода.
    let event = world.nextLightEvent(0, 12000)
    expect(event).not.toBeNull()
    if (event!.kind === 'sunrise') event = world.nextLightEvent(event!.t, 12000)
    expect(event!.kind).toBe('sunset')
    world.jumpTo(world.clock.jdAt(event!.t + 60))
    expect(world.sunVisibility).toBe(0)

    world.clock.rate = 10
    world.seekEvent()
    expect(world.seeking).toBe(true)
    let frames = 0
    while (world.seeking && frames < 100000) {
      world.advance(1 / 60)
      frames++
    }
    expect(world.seeking).toBe(false)
    expect(world.lastEvent?.kind).toBe('sunrise')
    expect(world.clock.rate).toBe(1)
    const sunrise = world.lastEvent!.t
    expect(world.clock.t).toBeCloseTo(sunrise - EVENT_LEAD, 6)
    // Тень Земли длится больше получаса: на ускорении 1000× это меньше 3 с реального времени.
    expect(frames).toBeLessThan(200)

    world.advance(EVENT_LEAD - 0.01)
    expect(world.sunVisibility).toBe(0)
    world.advance(0.02)
    expect(world.sunVisibility).toBeGreaterThan(0)
  })

  it('повторное нажатие отменяет поиск', () => {
    const world = makeWorld()
    world.seekEvent()
    world.seekEvent()
    expect(world.seeking).toBe(false)
  })
})
