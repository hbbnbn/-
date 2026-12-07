/**
 * Уровни качества: что включено и с какими размерами на каждом уровне.
 *
 * Уровень выбирается в настройках или параметром адреса `q`. Числа — исходная расстановка;
 * уточняются замерами на настоящих видеокартах (в песочнице видеокарты нет).
 */

export type QualityName = 'low' | 'medium' | 'high' | 'ultra'

export interface QualityPreset {
  /** Число выборок сглаживания сценового прохода (MSAA); 1 — без сглаживания. */
  samples: number
  /** Размер теневой карты Солнца, пикселей. */
  shadowMapSize: number
  /** Ореол вокруг ярких источников (рассеяние в оптике). */
  bloom: boolean
  /** Верхняя граница отношения пикселей экрана к пикселям CSS. */
  maxPixelRatio: number
}

export const QUALITY: Readonly<Record<QualityName, QualityPreset>> = {
  low: { samples: 1, shadowMapSize: 2048, bloom: false, maxPixelRatio: 1 },
  medium: { samples: 4, shadowMapSize: 2048, bloom: true, maxPixelRatio: 1.5 },
  high: { samples: 4, shadowMapSize: 4096, bloom: true, maxPixelRatio: 2 },
  ultra: { samples: 4, shadowMapSize: 8192, bloom: true, maxPixelRatio: 2 },
}
