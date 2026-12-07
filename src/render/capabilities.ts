/**
 * Таблица возможностей рендера: что работает в каждом сочетании пресета и бэкенда.
 *
 * Бэкенд — не уровень качества: на общем подмножестве WebGPU и WebGL2 дают одну и ту же
 * картинку (досье 06). WebGPU — основной путь на машине владельца; WebGL2 — там, где WebGPU нет
 * (VR, браузеры и драйверы без WebGPU). Всё наполнение (геометрия, материалы, свет Солнца
 * и Земли, интерьер, подписи) и пресет «Низкий» обязаны работать на обоих бэкендах; возможности
 * высоких пресетов могут быть только на WebGPU, если здесь для WebGL2 честно записано «нет» или
 * названа упрощённая замена. Запись `planned` — возможность ещё не сделана, но её место
 * в таблице уже определено.
 */

import type { BackendKind } from './engine'
import type { QualityName } from './quality'

export type SupportLevel = 'full' | 'fallback' | 'none'

export interface Support {
  level: SupportLevel
  /** Чем заменяется или почему нет. */
  note?: string
}

export interface Capability {
  ru: string
  en: string
  status: 'ready' | 'planned'
  /** Поддержка по пресету и бэкенду. */
  support: (quality: QualityName, backend: BackendKind) => Support
}

const full: Support = { level: 'full' }
const none = (note: string): Support => ({ level: 'none', note })
const fallback = (note: string): Support => ({ level: 'fallback', note })

export const CAPABILITIES = {
  'depth.reversed': {
    ru: 'Обратная глубина с плавающим буфером',
    en: 'Reversed floating-point depth',
    status: 'ready',
    support: (_q, backend) =>
      backend === 'webgpu' ? full : fallback('без расширения EXT_clip_control — логарифмическая глубина в шейдере'),
  },
  'aa.msaa': {
    ru: 'Многовыборочное сглаживание сценового прохода',
    en: 'Multisample anti-aliasing of the scene pass',
    status: 'ready',
    support: (q) => (q === 'low' ? none('на «Низком» сглаживания нет: экономия заполнения') : full),
  },
  'post.bloom': {
    ru: 'Ореол ярких источников',
    en: 'Bloom',
    status: 'ready',
    support: (q) => (q === 'low' ? none('выключен на «Низком»') : full),
  },
  'shadow.sun': {
    ru: 'Тень от Солнца: полутень от солнечного диска, ширина растёт с высотой заслонки (PCSS)',
    en: 'Sun shadow: penumbra from the solar disk, widening with occluder height (PCSS)',
    status: 'ready',
    support: (q) =>
      q === 'low'
        ? fallback('8 + 16 выборок вместо 16 + 32: полутень зернистее')
        : q === 'medium'
          ? fallback('12 + 24 выборки вместо 16 + 32: полутень зернистее')
          : full,
  },
  'shadow.nested': {
    ru: 'Вложенные уровни теней: каскады, подогнанные к виду, и карта всего комплекса',
    en: 'Nested shadow levels: view-fitted cascades and a whole-complex map',
    status: 'ready',
    support: (q) =>
      q === 'low'
        ? fallback('два каскада до 4 м и карта комплекса 2048²: дальше 4 м тексель вдвое крупнее, чем на «Высоком» (10,4 мм против 5,2 мм у одного «Салюта»)')
        : q === 'medium'
          ? fallback('карта комплекса 2048², как на «Низком»: дальше 4 м тексель вдвое крупнее, чем на «Высоком»; третий каскад (до 12 м) включается, только когда он заметно мельче карты комплекса (с пристыкованными кораблями)')
          : full,
  },
  'aa.temporal': {
    ru: 'Временное сглаживание и масштабирование',
    en: 'Temporal anti-aliasing and upscaling',
    status: 'planned',
    support: (q, backend) =>
      q === 'low' ? none('на «Низком» — без временного накопления') : backend === 'webgl2' ? fallback('многовыборочное сглаживание без накопления') : full,
  },
  'gpu.compute': {
    ru: 'Вычислительные шейдеры (генерация, отсечение, частицы)',
    en: 'Compute shaders (generation, culling, particles)',
    status: 'planned',
    support: (_q, backend) =>
      backend === 'webgpu' ? full : fallback('расчёт на процессоре в фоновых потоках; на WebGL2 r187 нет текстур-хранилищ и атомарных операций'),
  },
  'gpu.timestamps': {
    ru: 'Замер времени проходов на видеокарте',
    en: 'GPU pass timing',
    status: 'ready',
    support: (_q, backend) =>
      backend === 'webgpu' ? fallback('только если адаптер объявляет timestamp-query') : none('расширение EXT_disjoint_timer_query_webgl2 в браузерах обычно выключено'),
  },
  'texture.ktx2': {
    ru: 'Сжатые текстуры (KTX2 с перекодированием под видеокарту)',
    en: 'Compressed textures (transcoded KTX2)',
    status: 'planned',
    support: () => full,
  },
} as const satisfies Record<string, Capability>

export type CapabilityId = keyof typeof CAPABILITIES

/** Поддержка возможности в данном сочетании пресета и бэкенда. */
export function capability(id: CapabilityId, quality: QualityName, backend: BackendKind): Support {
  return CAPABILITIES[id].support(quality, backend)
}

/** Вся таблица для отчёта: возможность → пресет → бэкенд → поддержка. */
export function capabilityTable(): Record<string, Record<QualityName, Record<BackendKind, Support>>> {
  const qualities: QualityName[] = ['low', 'medium', 'high', 'ultra']
  const backends: BackendKind[] = ['webgpu', 'webgl2']
  const out: Record<string, Record<QualityName, Record<BackendKind, Support>>> = {}
  for (const [id, cap] of Object.entries(CAPABILITIES) as [CapabilityId, Capability][]) {
    const row = {} as Record<QualityName, Record<BackendKind, Support>>
    for (const q of qualities) {
      row[q] = { webgpu: cap.support(q, 'webgpu'), webgl2: cap.support(q, 'webgl2') }
    }
    out[id] = row
  }
  return out
}
