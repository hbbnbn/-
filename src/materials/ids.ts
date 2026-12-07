/**
 * Каталог материалов: идентификаторы, названия и исходные параметры.
 *
 * Деталь ссылается на материал только по идентификатору; сам материал three.js создаёт библиотека
 * `src/materials/library.ts` (только на стороне рендера). Так генераторы геометрии остаются
 * чистыми функциями без зависимости от рендерера и работают в Node и в фоновых потоках.
 *
 * Новый материал — это одна запись здесь. Идентификатор: `<род>.<вид>[.<уточнение>]`.
 * Цвет — в sRGB, как он выглядит под белым светом; шероховатость и металличность — в обычном
 * смысле физически корректных материалов. Процедурные подробности (стежка ткани, мятая плёнка,
 * сетка солнечных элементов) добавляет библиотека по роду материала.
 */

/** Род материала: определяет, какой рецепт шейдера применяет библиотека. */
export type MaterialKind =
  | 'paint' // эмаль, лак
  | 'metal' // голый или анодированный металл
  | 'blanket' // наружная ткань экранно-вакуумной теплоизоляции (ЭВТИ)
  | 'solar' // лицевая сторона солнечной батареи
  | 'glass'
  | 'fabric'
  | 'polymer' // резина, пластмассы, изоляция кабелей
  | 'composite' // стеклопластик и подобное
  | 'light' // светящиеся элементы

export interface MaterialSpec {
  kind: MaterialKind
  ru: string
  en: string
  /** Основной цвет, sRGB. */
  color: number
  roughness: number
  metalness: number
  /** Яркость свечения, кд/м² (только для рода `light`). */
  luminance?: number
}

const spec = (kind: MaterialKind, ru: string, en: string, color: number, roughness: number, metalness = 0, luminance?: number): MaterialSpec => ({
  kind,
  ru,
  en,
  color,
  roughness,
  metalness,
  luminance,
})

export const MATERIALS = {
  // Временные материалы габаритных макетов и витрины набора.
  'mock.hull': spec('paint', 'Макет: светлая окраска', 'Mock-up: light paint', 0xb9b6ad, 0.75),
  'mock.solar': spec('solar', 'Макет: солнечная батарея', 'Mock-up: solar array', 0x14203a, 0.25, 0.1),
  'mock.metal': spec('metal', 'Макет: металл', 'Mock-up: metal', 0x9a9da3, 0.4, 1),
  'mock.dark': spec('paint', 'Макет: тёмная окраска', 'Mock-up: dark paint', 0x1b1c1e, 0.6),

  // Эмали.
  'paint.white': spec('paint', 'Белая матовая эмаль', 'White matt enamel', 0xe9e8e2, 0.7),
  'paint.white.gloss': spec('paint', 'Белая глянцевая эмаль', 'White gloss enamel', 0xeeeeea, 0.3),
  'paint.grey.light': spec('paint', 'Светло-серая эмаль', 'Light grey enamel', 0xa9acae, 0.6),
  'paint.grey.dark': spec('paint', 'Тёмно-серая эмаль', 'Dark grey enamel', 0x3c3f42, 0.65),
  'paint.black': spec('paint', 'Чёрная матовая эмаль', 'Black matt enamel', 0x101113, 0.7),
  'paint.red': spec('paint', 'Красная эмаль', 'Red enamel', 0xb3241c, 0.5),
  'paint.orange': spec('paint', 'Оранжевая эмаль', 'Orange enamel', 0xd9621a, 0.5),
  'paint.yellow': spec('paint', 'Жёлтая эмаль', 'Yellow enamel', 0xd6a81e, 0.5),
  'paint.green': spec('paint', 'Зелёная эмаль', 'Green enamel', 0x3f6a4a, 0.55),

  // Металлы.
  'metal.aluminium': spec('metal', 'Алюминиевый сплав, механическая обработка', 'Aluminium alloy, machined', 0xc9cbcd, 0.35, 1),
  'metal.aluminium.matte': spec('metal', 'Алюминиевый сплав, матовый', 'Aluminium alloy, matt', 0xb4b6b8, 0.6, 1),
  'metal.anodized.gold': spec('metal', 'Анодированный алюминий, золотистый', 'Anodised aluminium, gold', 0xc08a2e, 0.4, 1),
  'metal.anodized.black': spec('metal', 'Анодированный алюминий, чёрный', 'Anodised aluminium, black', 0x17181a, 0.5, 1),
  'metal.steel': spec('metal', 'Нержавеющая сталь', 'Stainless steel', 0xa6a8aa, 0.3, 1),
  'metal.titanium': spec('metal', 'Титановый сплав', 'Titanium alloy', 0x8d8a85, 0.45, 1),
  'metal.nozzle': spec('metal', 'Жаропрочный сплав сопла, побежалость', 'Heat-resistant nozzle alloy, heat-tinted', 0x6b5a4e, 0.5, 1),
  'metal.copper': spec('metal', 'Медь', 'Copper', 0xb87333, 0.4, 1),
  'metal.brass': spec('metal', 'Латунь', 'Brass', 0xb5a26a, 0.4, 1),

  // Наружная ткань ЭВТИ.
  'blanket.green': spec('blanket', 'ЭВТИ, зелёная ткань', 'Thermal blanket, green cloth', 0x55735f, 0.8),
  'blanket.grey': spec('blanket', 'ЭВТИ, серая ткань', 'Thermal blanket, grey cloth', 0x8e9296, 0.8),
  'blanket.grey.dark': spec('blanket', 'ЭВТИ, тёмно-серая ткань', 'Thermal blanket, dark grey cloth', 0x45484b, 0.8),
  'blanket.white': spec('blanket', 'ЭВТИ, белая ткань', 'Thermal blanket, white cloth', 0xdedcd4, 0.8),
  'blanket.black': spec('blanket', 'ЭВТИ, чёрно-зелёная ткань', 'Thermal blanket, black-green cloth', 0x1c221f, 0.8),
  'blanket.foil': spec('blanket', 'Металлизированная плёнка', 'Metallised film', 0xc8c4b8, 0.3, 1),

  // Солнечные батареи.
  'solar.cells': spec('solar', 'Солнечные элементы, кремний', 'Solar cells, silicon', 0x0d1226, 0.2, 0.1),
  'solar.cells.gaas': spec('solar', 'Солнечные элементы, арсенид галлия', 'Solar cells, gallium arsenide', 0x10141f, 0.2, 0.1),
  'solar.back': spec('paint', 'Тыльная сторона батареи', 'Array back side', 0xe2e0d8, 0.7),

  // Стекло.
  'glass.porthole': spec('glass', 'Кварцевое стекло иллюминатора', 'Porthole quartz glass', 0x0b0d10, 0.05),
  'glass.lens': spec('glass', 'Оптическое стекло', 'Optical glass', 0x0a0c12, 0.03),

  // Ткани.
  'fabric.white': spec('fabric', 'Белая ткань', 'White cloth', 0xdddbd2, 0.9),
  'fabric.beige': spec('fabric', 'Бежевая ткань', 'Beige cloth', 0xb8ab90, 0.9),

  // Резина, пластмассы, изоляция.
  'polymer.rubber': spec('polymer', 'Чёрная резина', 'Black rubber', 0x121212, 0.85),
  'polymer.black': spec('polymer', 'Чёрная пластмасса', 'Black plastic', 0x16171a, 0.5),
  'polymer.white': spec('polymer', 'Белая пластмасса', 'White plastic', 0xd8d6cf, 0.5),
  'polymer.cable.white': spec('polymer', 'Кабель в белой оплётке', 'Cable, white braid', 0xcfcdc5, 0.8),
  'polymer.cable.black': spec('polymer', 'Кабель в чёрной оболочке', 'Cable, black jacket', 0x1a1a1c, 0.6),

  // Композиты.
  'composite.terracotta': spec('composite', 'Стеклопластик обтекателя, терракотовый', 'Glass-fibre shroud, terracotta', 0x8a4a32, 0.7),

  // Светящиеся элементы.
  'light.white': spec('light', 'Белый огонь', 'White light', 0xfff4e0, 0.3, 0, 4000),
  'light.red': spec('light', 'Красный огонь', 'Red light', 0xff2a1a, 0.3, 0, 1500),
  'light.green': spec('light', 'Зелёный огонь', 'Green light', 0x2aff4a, 0.3, 0, 1500),
} as const satisfies Record<string, MaterialSpec>

export type MaterialId = keyof typeof MATERIALS

export const MATERIAL_IDS = Object.keys(MATERIALS) as MaterialId[]

export function isMaterialId(value: string): value is MaterialId {
  return Object.prototype.hasOwnProperty.call(MATERIALS, value)
}

export function materialSpec(id: MaterialId): MaterialSpec {
  return MATERIALS[id]
}
