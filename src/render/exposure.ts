/**
 * Экспозиция в фотографических единицах.
 *
 * Свет в сцене задаётся в физических величинах (люксы, кд/м²). Перед шейдингом все источники
 * умножаются на множитель экспозиции, чтобы значения в буфере кадра были порядка единицы:
 * физические яркости (десятки тысяч кд/м², у солнечного диска — миллиарды) не помещаются
 * в буфер половинной точности.
 *
 * Соглашение (ISO 12232, как в «Moving Frostbite to PBR»):
 *   яркость, дающая единицу в буфере:  L_max = 1,2 · 2^EV100
 *   экспозиция по средней яркости:      EV100 = log2(L_avg · 100 / 12,5)
 */

/** Множитель, на который умножается яркость (кд/м²), чтобы получить значение в буфере кадра. */
export function exposureFromEv100(ev100: number): number {
  return 1 / (1.2 * 2 ** ev100)
}

/** EV100, при котором средняя яркость `luminance` (кд/м²) попадает в средне-серый. */
export function ev100FromLuminance(luminance: number): number {
  return Math.log2((Math.max(luminance, 1e-9) * 100) / 12.5)
}

/** EV100 по настройкам камеры: диафрагменное число, выдержка в секундах, светочувствительность ISO. */
export function ev100FromCamera(aperture: number, shutterSeconds: number, iso: number): number {
  return Math.log2((aperture * aperture) / shutterSeconds) - Math.log2(iso / 100)
}

/** Освещённость от Солнца над атмосферой на расстоянии 1 а. е., лк. Уточняется по досье 05. */
export const SUN_ILLUMINANCE = 128000

/**
 * Плавная адаптация экспозиции: значение движется к цели с постоянной времени, как зрачок или
 * автомат камеры. Скорости в ступенях в секунду; к свету адаптация быстрее, чем к темноте.
 */
export class ExposureAdapter {
  ev: number
  /** Скорость адаптации к более яркой сцене, 1/с. */
  speedUp = 3.0
  /** Скорость адаптации к более тёмной сцене, 1/с. */
  speedDown = 1.2

  constructor(initialEv: number) {
    this.ev = initialEv
  }

  /** Сдвигает текущую экспозицию к целевой. При `dt <= 0` или `snap` устанавливает сразу. */
  update(targetEv: number, dt: number, snap = false): number {
    if (snap || dt <= 0 || !Number.isFinite(this.ev)) {
      this.ev = targetEv
      return this.ev
    }
    const speed = targetEv > this.ev ? this.speedUp : this.speedDown
    this.ev += (targetEv - this.ev) * (1 - Math.exp(-speed * dt))
    return this.ev
  }
}
