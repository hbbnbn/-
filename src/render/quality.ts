/**
 * Уровни качества: что включено и с какими размерами на каждом уровне.
 *
 * Уровень выбирается в настройках или параметром адреса `q`. Числа — исходная расстановка;
 * уточняются замерами на настоящих видеокартах (в песочнице видеокарты нет).
 */

export type QualityName = 'low' | 'medium' | 'high' | 'ultra'

/**
 * Тени от Солнца (src/render/sunShadow.ts): каскады, подогнанные к виду, и карта всего комплекса.
 *
 * Карта стоит 8 байт на тексель: глубина и цветовой буфер, который r187 заводит рядом (решение Р11),
 * поэтому 2048² — 32 МБ, 4096² — 128 МБ. Каскад полезен, пока его тексель мельче текселя карты
 * комплекса: при камере с полем зрения 50° и кадре 16:9 сторона каскада, кончающегося на глубине b,
 * около 1,9·b, то есть тексель 2048² — 0,93 мм на каждый метр b. Карта комплекса при радиусе 18 м
 * даёт 17,6 мм (2048²) и 8,8 мм (4096²); каскады дальше 12 и 4 м соответственно ничего не добавляют.
 */
export interface SunShadowPreset {
  /** Дальние границы каскадов по глубине вида, м, по возрастанию; дальше — карта всего комплекса. */
  splits: readonly number[]
  /** Сторона карты каскада, текселей. */
  cascadeSize: number
  /** Сторона карты всего комплекса, текселей. */
  stationSize: number
  /** Выборок на пиксель: поиск заслонок и фильтр полутени (от их числа зависит и предельный радиус ядра). */
  blockerSamples: number
  filterSamples: number
}

export interface QualityPreset {
  /** Число выборок сглаживания сценового прохода (MSAA); 1 — без сглаживания. */
  samples: number
  /** Тени от Солнца. */
  shadow: SunShadowPreset
  /** Ореол вокруг ярких источников (рассеяние в оптике). */
  bloom: boolean
  /** Верхняя граница отношения пикселей экрана к пикселям CSS. */
  maxPixelRatio: number
}

export const QUALITY: Readonly<Record<QualityName, QualityPreset>> = {
  // Один каскад до 3 м (тексель 2,8 мм) и комплекс 17,6 мм: две карты, 64 МБ; на общем плане
  // каскад пуст и не рисуется, остаётся один проход теней.
  low: {
    samples: 1,
    shadow: { splits: [3], cascadeSize: 2048, stationSize: 2048, blockerSamples: 8, filterSamples: 16 },
    bloom: false,
    maxPixelRatio: 1,
  },
  // Тексель не крупнее пикселя кадра 1080p до 12 м: 1,1 / 3,7 / 11 мм, дальше 17,6 мм; 128 МБ.
  medium: {
    samples: 4,
    shadow: { splits: [1.2, 4, 12], cascadeSize: 2048, stationSize: 2048, blockerSamples: 12, filterSamples: 24 },
    bloom: true,
    maxPixelRatio: 1.5,
  },
  // Комплекс 4096² (8,8 мм) мельче каскада 4–12 м, поэтому каскадов два: 1,1 / 3,7 / 8,8 мм; 192 МБ.
  high: {
    samples: 4,
    shadow: { splits: [1.2, 4], cascadeSize: 2048, stationSize: 4096, blockerSamples: 16, filterSamples: 32 },
    bloom: true,
    maxPixelRatio: 2,
  },
  // Под кадр 4K: 0,56 / 1,9 / 5,6 / 8,8 мм; четыре карты 4096², 512 МБ (как прежняя одна 8192²).
  ultra: {
    samples: 4,
    shadow: { splits: [1.2, 4, 12], cascadeSize: 4096, stationSize: 4096, blockerSamples: 16, filterSamples: 32 },
    bloom: true,
    maxPixelRatio: 2,
  },
}
