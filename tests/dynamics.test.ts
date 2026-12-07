import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { MU_EARTH, SECONDS_PER_DAY } from '../src/core/constants'
import { julianDate } from '../src/core/time'
import { elementsFromAltitudes, keplerPeriod, meanMotion, propagate } from '../src/sim/orbit'
import { type FreeBodyState, stepFreeBody, tidalAcceleration } from '../src/sim/relative'
import { RigidBodyAttitude } from '../src/sim/rigidBody'

/** Чисто кеплерова орбита для проверок относительного движения (без векового ухода). */
function keplerOnly(altitude: number) {
  const el = elementsFromAltitudes({
    epochJd: julianDate(1984, 7, 25),
    perigeeAltitude: altitude,
    apogeeAltitude: altitude,
    inclinationDeg: 0,
  })
  const n = meanMotion(el.a)
  const position = (t: number, out = new Vector3()) => out.set(el.a * Math.cos(n * t), el.a * Math.sin(n * t), 0)
  return { el, n, position }
}

describe('приливное ускорение', () => {
  it('в центре масс равно нулю, по радиусу растягивает, поперёк сжимает', () => {
    const r = new Vector3(6.728e6, 0, 0)
    expect(tidalAcceleration(r, new Vector3(0, 0, 0)).length()).toBe(0)
    const n2 = MU_EARTH / 6.728e6 ** 3
    const radial = tidalAcceleration(r, new Vector3(100, 0, 0))
    expect(radial.x / (2 * n2 * 100)).toBeCloseTo(1, 4)
    const cross = tidalAcceleration(r, new Vector3(0, 100, 0))
    expect(cross.y / (-n2 * 100)).toBeCloseTo(1, 4)
  })
})

describe('относительное движение', () => {
  it('тело, отпущенное без относительной скорости выше станции, уходит назад, как предписывают уравнения Хилла', () => {
    const { n, position } = keplerOnly(350e3)
    // Смещение 100 м по радиусу, относительная скорость в инерциальной системе нулевая:
    // в орбитальной системе это даёт y' = −n·x0 и известное решение Клохесси — Уилтшира.
    const x0 = 100
    const body: FreeBodyState = { position: new Vector3(x0, 0, 0), velocity: new Vector3(0, 0, 0) }
    const dt = 0.5
    const steps = Math.round(1500 / dt)
    const before = new Vector3()
    const after = new Vector3()
    for (let k = 0; k < steps; k++) {
      position(k * dt, before)
      position((k + 1) * dt, after)
      stepFreeBody(body, dt, before, after)
    }
    const t = steps * dt
    // Переводим результат в орбитальную систему (поворот на угол n·t).
    const c = Math.cos(n * t)
    const s = Math.sin(n * t)
    const xLvlh = c * body.position.x + s * body.position.y
    const yLvlh = -s * body.position.x + c * body.position.y
    // Решение Клохесси — Уилтшира при x0, y0 = 0, x'0 = 0, y'0 = −n·x0 (в инерциальной системе покой):
    const vy0 = -n * x0
    const xCw = (4 - 3 * c) * x0 + (2 / n) * (1 - c) * vy0
    const yCw = 6 * (s - n * t) * x0 + ((4 * s - 3 * n * t) / n) * vy0
    expect(Math.abs(xLvlh - xCw)).toBeLessThan(0.05)
    expect(Math.abs(yLvlh - yCw)).toBeLessThan(0.05)
    // И физический смысл: тело на более высокой орбите с меньшей скоростью отстаёт.
    expect(yLvlh).toBeLessThan(0)
  })

  it('согласовано с прямым интегрированием двух орбит', () => {
    const el = elementsFromAltitudes({
      epochJd: julianDate(1985, 6, 8),
      perigeeAltitude: 356e3,
      apogeeAltitude: 356e3,
      inclinationDeg: 51.6,
      raanDeg: 30,
    })
    // Чтобы сравнение было честным, станция движется по чисто кеплеровой орбите (без векового ухода):
    const n = meanMotion(el.a)
    const s0 = propagate(el, el.epochJd)
    const h = new Vector3().crossVectors(s0.position, s0.velocity).normalize()
    const e1 = s0.position.clone().normalize()
    const e2 = new Vector3().crossVectors(h, e1)
    const stationAt = (t: number, out = new Vector3()) =>
      out
        .copy(e1)
        .multiplyScalar(el.a * Math.cos(n * t))
        .addScaledVector(e2, el.a * Math.sin(n * t))

    const rho0 = new Vector3(-250, 40, 12)
    const v0 = new Vector3(0.3, -0.05, 0.02)
    const body: FreeBodyState = { position: rho0.clone(), velocity: v0.clone() }

    // Эталон: абсолютное движение второго тела в ECI методом Рунге — Кутты четвёртого порядка
    // (его погрешность на этом интервале — доли микрометра; метод Верле для абсолютной орбиты
    // дал бы сантиметры, то есть оказался бы грубее проверяемого кода).
    const abs = { p: stationAt(0).add(rho0), v: e2.clone().multiplyScalar(el.a * n).add(v0) }
    const g = (p: Vector3) => p.clone().multiplyScalar(-MU_EARTH / p.length() ** 3)
    const rk4 = (h: number) => {
      const k1p = abs.v.clone()
      const k1v = g(abs.p)
      const k2p = abs.v.clone().addScaledVector(k1v, h / 2)
      const k2v = g(abs.p.clone().addScaledVector(k1p, h / 2))
      const k3p = abs.v.clone().addScaledVector(k2v, h / 2)
      const k3v = g(abs.p.clone().addScaledVector(k2p, h / 2))
      const k4p = abs.v.clone().addScaledVector(k3v, h)
      const k4v = g(abs.p.clone().addScaledVector(k3p, h))
      abs.p.addScaledVector(k1p, h / 6).addScaledVector(k2p, h / 3).addScaledVector(k3p, h / 3).addScaledVector(k4p, h / 6)
      abs.v.addScaledVector(k1v, h / 6).addScaledVector(k2v, h / 3).addScaledVector(k3v, h / 3).addScaledVector(k4v, h / 6)
    }

    const dt = 0.25
    const steps = 4000
    const before = new Vector3()
    const after = new Vector3()
    for (let k = 0; k < steps; k++) {
      stationAt(k * dt, before)
      stationAt((k + 1) * dt, after)
      stepFreeBody(body, dt, before, after)
      rk4(dt)
    }
    const expected = abs.p.clone().sub(stationAt(steps * dt))
    expect(body.position.distanceTo(expected)).toBeLessThan(1e-3)
  })

  it('период относительного движения равен орбитальному', () => {
    expect(keplerPeriod(6.728e6)).toBeCloseTo((2 * Math.PI) / meanMotion(6.728e6), 9)
    expect(SECONDS_PER_DAY / keplerPeriod(6.728e6)).toBeGreaterThan(15.5)
  })
})

describe('вращение твёрдого тела', () => {
  it('свободное вращение сохраняет энергию и кинетический момент', () => {
    const body = new RigidBodyAttitude()
    // Вытянутое несимметричное тело, порядок величин как у станции с кораблём.
    body.setPrincipalInertia(6.0e4, 4.4e5, 4.6e5)
    body.angularVelocity.set(0.004, 0.0052, -0.003)
    const e0 = body.rotationalEnergy()
    const l0 = body.angularMomentumInertial()
    const dt = 0.5
    for (let k = 0; k < 20000; k++) body.step(dt)
    expect(body.rotationalEnergy() / e0).toBeCloseTo(1, 8)
    const l1 = body.angularMomentumInertial()
    expect(l1.distanceTo(l0) / l0.length()).toBeLessThan(1e-6)
    expect(body.orientation.length()).toBeCloseTo(1, 12)
  })

  it('вращение вокруг промежуточной оси неустойчиво (эффект Джанибекова)', () => {
    const body = new RigidBodyAttitude()
    body.setPrincipalInertia(1, 2, 3)
    body.angularVelocity.set(1e-4, 1, 1e-4)
    let minWy = 1
    for (let k = 0; k < 40000; k++) {
      body.step(0.005)
      minWy = Math.min(minWy, body.angularVelocity.y)
    }
    // Тело периодически переворачивается: проекция угловой скорости на промежуточную ось меняет знак.
    expect(minWy).toBeLessThan(-0.9)
  })

  it('вращение вокруг осей наибольшего и наименьшего момента устойчиво', () => {
    for (const axis of [0, 2] as const) {
      const body = new RigidBodyAttitude()
      body.setPrincipalInertia(1, 2, 3)
      const w = [1e-4, 1e-4, 1e-4]
      w[axis] = 1
      body.angularVelocity.set(w[0]!, w[1]!, w[2]!)
      let minMain = 1
      for (let k = 0; k < 40000; k++) {
        body.step(0.005)
        minMain = Math.min(minMain, body.angularVelocity.getComponent(axis))
      }
      expect(minMain).toBeGreaterThan(0.999)
    }
  })

  it('постоянный момент вокруг главной оси даёт равноускоренное вращение', () => {
    const body = new RigidBodyAttitude()
    body.setPrincipalInertia(10, 20, 30)
    const torque = new Vector3(0, 0, 3)
    for (let k = 0; k < 1000; k++) body.step(0.01, torque)
    // ω = τ·t / I = 3·10 / 30 = 1 рад/с; угол = τ·t² / (2I) = 5 рад.
    expect(body.angularVelocity.z).toBeCloseTo(1, 9)
    const angle = 2 * Math.acos(Math.abs(body.orientation.w))
    const expected = 5 % (2 * Math.PI)
    const wrapped = Math.min(expected, 2 * Math.PI - expected)
    expect(angle).toBeCloseTo(wrapped, 6)
  })
})
