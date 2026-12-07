import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { DEFAULT_STATE, formatUrlState, parseUrlState } from '../src/app/urlState'
import { DEG, R_EARTH_MEAN } from '../src/core/constants'
import { SimClock, jdFromIso } from '../src/core/time'
import { CameraRig } from '../src/modes/cameraRig'
import { ExposureAdapter, ev100FromCamera, ev100FromLuminance, exposureFromEv100 } from '../src/render/exposure'
import { AnalyticOrbit, elementsFromAltitudes } from '../src/sim/orbit'
import { World, makeFramePose } from '../src/sim/world'
import { allKeys, tableFor } from '../src/ui/i18n'

function makeWorld(iso = '1984-07-25T15:10:00Z'): World {
  return new World(
    new SimClock(jdFromIso(iso)),
    new AnalyticOrbit(
      elementsFromAltitudes({ epochJd: jdFromIso('1984-07-25T12:00:00Z'), perigeeAltitude: 340e3, apogeeAltitude: 360e3, inclinationDeg: 51.6, raanDeg: 140 }),
    ),
  )
}

describe('состояние в адресе страницы', () => {
  it('пустая строка даёт значения по умолчанию', () => {
    expect(parseUrlState('')).toEqual(DEFAULT_STATE)
    expect(formatUrlState(DEFAULT_STATE)).toBe('')
  })

  it('разбор и сборка взаимно обратны', () => {
    const state = parseUrlState('?t=1985-06-08T08:00:00Z&frame=lvlh&pos=1.5,-2,3&tgt=0,0,0&up=1,0,0&fov=30&ev=12.5&backend=webgl2&q=low&lang=en&shot=1&w=640&h=360&ui=0&rate=10')
    expect(state.frame).toBe('lvlh')
    expect(state.pos).toEqual([1.5, -2, 3])
    expect(state.ev).toBe(12.5)
    expect(state.shot).toBe(true)
    expect(state.ui).toBe(false)
    expect(parseUrlState(formatUrlState(state))).toEqual(state)
  })

  it('неверные значения заменяются значениями по умолчанию', () => {
    const state = parseUrlState('?t=вчера&frame=mars&pos=1,2&fov=abc&backend=metal&q=epic&lang=de&ev=bright')
    expect(state.t).toBe(DEFAULT_STATE.t)
    expect(state.frame).toBe(DEFAULT_STATE.frame)
    expect(state.pos).toEqual(DEFAULT_STATE.pos)
    expect(state.fov).toBe(DEFAULT_STATE.fov)
    expect(state.backend).toBe('auto')
    expect(state.q).toBe(DEFAULT_STATE.q)
    expect(state.lang).toBe('ru')
    expect(state.ev).toBe(14)
  })

  it('служебные параметры: вырезка 1:1, проверки, диагностика', () => {
    const state = parseUrlState('?crop=3840,2160,1600,900&w=640&h=360&test=photometry&diag=quick&frames=30')
    expect(state.crop).toEqual([3840, 2160, 1600, 900])
    expect(state.test).toBe('photometry')
    expect(state.diag).toBe('quick')
    expect(state.frames).toBe(30)
    expect(parseUrlState(formatUrlState(state))).toEqual(state)
    // Вырезка за пределами кадра, неполная или нечисловая — отбрасывается.
    expect(parseUrlState('?crop=3840,2160,4000,10').crop).toBeNull()
    expect(parseUrlState('?crop=3840,2160,10').crop).toBeNull()
    expect(parseUrlState('?crop=a,b,c,d').crop).toBeNull()
    expect(parseUrlState('?test=../../etc').test).toBe('')
    expect(parseUrlState('?diag=all').diag).toBe('')
  })

  it('схема глубины: по умолчанию auto, depth=log запрашивает только логарифмическую', () => {
    expect(DEFAULT_STATE.depth).toBe('auto')
    const state = parseUrlState('?depth=log&backend=webgl2&test=shadows')
    expect(state.depth).toBe('log')
    expect(formatUrlState(state)).toContain('depth=log')
    expect(parseUrlState(formatUrlState(state))).toEqual(state)
    expect(parseUrlState('?depth=auto').depth).toBe('auto')
    expect(formatUrlState(parseUrlState('?depth=auto'))).toBe('')
    expect(parseUrlState('?depth=reversed').depth).toBe('auto')
  })

  it('значения ограничены разумными пределами', () => {
    const state = parseUrlState('?fov=500&rate=-3&w=5&h=99999')
    expect(state.fov).toBe(150)
    expect(state.rate).toBe(0)
    expect(state.w).toBe(16)
    expect(state.h).toBe(16384)
  })
})

describe('строки интерфейса', () => {
  it('каждая строка есть на обоих языках и не пуста', () => {
    const ru = tableFor('ru')
    const en = tableFor('en')
    for (const key of allKeys()) {
      expect(ru[key], key).toBeTruthy()
      expect(en[key], key).toBeTruthy()
    }
    expect(Object.keys(en).sort()).toEqual(Object.keys(ru).sort())
  })
})

describe('экспозиция', () => {
  it('правило «солнечно — 16»: f/16, 1/100 с, ISO 100 даёт EV 14,6', () => {
    expect(ev100FromCamera(16, 1 / 100, 100)).toBeCloseTo(14.64, 2)
  })

  it('белая поверхность на Солнце при EV 15 близка к единице', () => {
    const luminance = (128000 * 0.8) / Math.PI
    expect(luminance * exposureFromEv100(15)).toBeGreaterThan(0.6)
    expect(luminance * exposureFromEv100(15)).toBeLessThan(1.0)
  })

  it('экспозиция по средней яркости делает её средне-серой', () => {
    const luminance = 4000
    const value = luminance * exposureFromEv100(ev100FromLuminance(luminance))
    expect(value).toBeCloseTo(12.5 / 120, 6)
  })

  it('адаптация сходится к цели, к свету быстрее', () => {
    const up = new ExposureAdapter(5)
    const down = new ExposureAdapter(15)
    for (let i = 0; i < 30; i++) {
      up.update(15, 1 / 60)
      down.update(5, 1 / 60)
    }
    expect(15 - up.ev).toBeLessThan(down.ev - 5)
    for (let i = 0; i < 2000; i++) {
      up.update(15, 1 / 60)
      down.update(5, 1 / 60)
    }
    expect(up.ev).toBeCloseTo(15, 3)
    expect(down.ev).toBeCloseTo(5, 3)
  })
})

describe('мир', () => {
  it('высота станции в заданных пределах, направление на Солнце единичное', () => {
    const world = makeWorld()
    expect(world.altitude).toBeGreaterThan(325e3)
    expect(world.altitude).toBeLessThan(385e3)
    expect(world.sunDirection.length()).toBeCloseTo(1, 12)
    expect(world.station.position.length()).toBeGreaterThan(R_EARTH_MEAN)
  })

  it('в орбитальной ориентации ось Y станции смотрит в зенит, ось X — против движения', () => {
    const world = makeWorld()
    const x = new Vector3(1, 0, 0).applyQuaternion(world.stationAttitude)
    const y = new Vector3(0, 1, 0).applyQuaternion(world.stationAttitude)
    const z = new Vector3(0, 0, 1).applyQuaternion(world.stationAttitude)
    const up = world.station.position.clone().normalize()
    const forward = world.station.velocity.clone().normalize()
    expect(y.dot(up)).toBeCloseTo(1, 9)
    // Орбита почти круговая: скорость почти совпадает с трансверсалью.
    expect(x.dot(forward)).toBeLessThan(-0.9999)
    expect(new Vector3().crossVectors(x, y).dot(z)).toBeCloseTo(1, 9)
  })

  it('за виток станция делает один оборот относительно звёзд в орбитальной ориентации', () => {
    const world = makeWorld()
    const q0 = world.stationAttitude.clone()
    world.clock.rate = 1
    world.advance(600)
    const angle = 2 * Math.acos(Math.min(1, Math.abs(q0.dot(world.stationAttitude))))
    // 600 с при периоде около 91,5 мин — около 39°.
    expect(angle / DEG).toBeGreaterThan(37)
    expect(angle / DEG).toBeLessThan(41)
  })

  it('начало связанной системы отстоит от центра масс на длину вектора центра масс', () => {
    const world = makeWorld()
    world.stationCom.set(7.2, 0.1, -0.05)
    const pose = world.framePose('station', makeFramePose())
    expect(pose.origin.length()).toBeCloseTo(world.stationCom.length(), 9)
    // Точка центра масс, заданная в SF, попадает в начало LIF.
    const com = world.stationCom.clone().applyQuaternion(pose.rotation).add(pose.origin)
    expect(com.length()).toBeLessThan(1e-9)
  })
})

describe('камера', () => {
  it('lookAt направляет ось взгляда на цель', () => {
    const rig = new CameraRig()
    rig.position.set(-14, 9, 22)
    const target = new Vector3(7.5, 0, 0)
    rig.lookAt(target, new Vector3(0, 1, 0))
    const expected = target.clone().sub(rig.position).normalize()
    expect(rig.forward(new Vector3()).dot(expected)).toBeCloseTo(1, 12)
  })

  it('смена системы отсчёта не меняет положение и поворот камеры в LIF', () => {
    const world = makeWorld()
    world.stationCom.set(7.2, 0, 0)
    const rig = new CameraRig()
    rig.position.set(3, -4, 12)
    rig.lookAt(new Vector3(7, 0, 0), new Vector3(0, 1, 0))
    rig.resolve(world)
    const p0 = rig.lifPosition.clone()
    const q0 = rig.lifOrientation.clone()
    for (const frame of ['inertial', 'lvlh', 'station'] as const) {
      rig.setFrame(frame, world)
      rig.resolve(world)
      expect(rig.lifPosition.distanceTo(p0)).toBeLessThan(1e-9)
      expect(Math.abs(rig.lifOrientation.dot(q0))).toBeCloseTo(1, 12)
    }
  })

  it('облёт сохраняет расстояние до точки внимания и направление на неё', () => {
    const rig = new CameraRig()
    rig.position.set(0, 0, 10)
    const pivot = new Vector3(1, 2, 3)
    rig.lookAt(pivot, new Vector3(0, 1, 0))
    const distance = rig.position.distanceTo(pivot)
    rig.orbit(pivot, 0.7, -0.4)
    rig.orbit(pivot, -1.3, 0.9)
    expect(rig.position.distanceTo(pivot)).toBeCloseTo(distance, 9)
    const toPivot = pivot.clone().sub(rig.position).normalize()
    expect(rig.forward(new Vector3()).dot(toPivot)).toBeCloseTo(1, 9)
    expect(new Quaternion().copy(rig.orientation).length()).toBeCloseTo(1, 12)
  })
})

describe('слежение батарей за Солнцем', () => {
  it('после поворота нормаль панели совпадает с проекцией направления на Солнце', async () => {
    const { trackingAngle, trackedIncidence } = await import('../src/sim/solarTracking')
    const axis = new Vector3(0, 1, 0)
    const normal0 = new Vector3(0, 0, 1)
    for (const sun of [new Vector3(1, 0.3, 0.2), new Vector3(-0.4, -0.8, 0.1), new Vector3(0.1, 0.2, -1), new Vector3(0, 0, 1)]) {
      sun.normalize()
      const angle = trackingAngle(axis, normal0, sun)
      const normal = normal0.clone().applyAxisAngle(axis, angle)
      expect(normal.dot(sun)).toBeCloseTo(trackedIncidence(axis, sun), 9)
    }
    expect(trackingAngle(axis, normal0, new Vector3(0, 1, 0), 0.5)).toBe(0.5)
  })
})
