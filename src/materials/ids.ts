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
 *
 * Значения — по досье 08 (§2–4 и §11). Цвета выведены из отношений яркости внутри одного снимка,
 * а не из цвета отпечатка: белая эмаль (линейная яркость Y ≈ 0,77) опорная, терракота 0,23,
 * зелёная ткань 0,18. Покрытия-диэлектрики (краситель и оксид на алюминии, стекло над элементами,
 * нагар) имеют металличность 0. Где досье даёт диапазон, `roughness` лежит внутри него, а сам
 * диапазон записан в `roughnessRange`. Материалы, которые досье помечает «только «Мир»» (ржавая
 * лента рам, бурый силикон), не заведены: они вне объёма 1982–1986 гг.
 */

import { DEG } from '../core/constants'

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
  | 'decal' // налёт поверх основной поверхности (сажа): рисуется отдельным слоем с прозрачностью

/** Диапазон [наименьшее, наибольшее] в единицах поля, где он встречается. */
export type Span = readonly [min: number, max: number]

/** Размер прямоугольника, м: [длина, ширина]. */
export type Size2 = readonly [length: number, width: number]

/**
 * Масштабы подробностей поверхности, м (столбец «Detail scale» досье 08, §3). По ним рецепты
 * библиотеки выбирают размеры складок, стежков, швов и сеток. Поле есть, только если досье дало число.
 */
export interface MaterialScales {
  /** Провис полотна между точками крепления. */
  sag?: Span
  /** Складки и морщины ткани, мятость плёнки. */
  wrinkle?: Span
  /** Ширина шва или ленты на шве. */
  seam?: Span
  /** Шаг стёжки: «подушки» стёганого мата. */
  quilt?: Span
  /** Длина стежка. */
  stitch?: Span
  /** Шаг сетки рип-стопа (только текстура, геометрии нет). */
  ripstop?: Span
  /** Зазор между панелями. */
  panelGap?: Span
  /** Размер головок крепежа. */
  fastener?: Span
  /** Шаг сетки панелей. */
  grid?: Span
  /** Следы обработки: размер штрихов. */
  toolMark?: Span
  /** Размер солнечного элемента. */
  cellSize?: Size2
  /** Зазор между элементами. */
  cellGap?: Span
  /** Шаг токосъёмных «пальцев» на элементе. */
  finger?: Span
  /** Толщина жгутов оплётки. */
  braid?: Span
  /** Ширина металлического ободка. */
  rim?: Span
  /** Шаг переплетения ткани (досье даёт только верхнюю границу). */
  weave?: Span
  /** Складки ткани скафандра. */
  fold?: Span
  /** Царапины и потёртости. */
  scuff?: Span
}

/** Старение пятнами: какая доля чистого тона остаётся в пятне и во сколько раз слабее его синий канал. */
export interface MaterialStain {
  /** Доля яркости чистого тона в пятне (линейно), диапазон. */
  tone: Span
  /** Множитель синего канала в пятне (0,75 — на 25 % слабее). */
  blue: number
}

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

  // Необязательные поля каталога (досье 08, §3, §4, §11). Если поля нет, действует умолчание рода в библиотеке.

  /** Пределы шероховатости по досье: рецепт меняет её внутри них (складка грубее); `roughness` лежит внутри. */
  roughnessRange?: Span
  /** Сила блеска ворса, 0–1: боковая подсветка волокон на ткани и ЭВТИ. */
  sheen?: number
  /** Цвет блеска ворса, sRGB. Если не задан при заданном `sheen`, библиотека берёт нейтральный белый. */
  sheenColor?: number
  /** Шероховатость блеска ворса, 0–1: чем меньше, тем уже и резче боковой блик. */
  sheenRoughness?: number
  /** Сила прозрачного покрытия, 0–1: стекло над элементами, лак. */
  clearcoat?: number
  /** Шероховатость покрытия; у батарей рецепт расширяет её диском Солнца (досье 08, §7). */
  clearcoatRoughness?: number
  /** Сила анизотропии блика, 0–1: штриховка металла, оплётка. */
  anisotropy?: number
  /**
   * Направление анизотропии от оси U развёртки, рад: вдоль него блик растянут, штрихи металла идут поперёк.
   * Развёртки набора различаются: у `lathe` и `sweep` U идёт по окружности (V — вдоль образующей или пути),
   * у `revolvedPanel` и матов ЭВТИ U идёт вдоль образующей. Значения записей рассчитаны на первый случай;
   * для второго деталь меняет оси развёртки местами или берёт поворот на 90° меньше.
   */
  anisotropyRotation?: number
  /** Второй цвет рецепта, sRGB: полосы, пятна. */
  color2?: number
  /** Пределы цвета отдельного элемента, sRGB: рецепт даёт каждому элементу свой цвет между ними. */
  tint?: readonly [from: number, to: number]
  /** Среднеквадратичный наклон стекла отдельного элемента, рад (диапазон): мозаика бликов на батареях. */
  tilt?: Span
  /** Пятна старения для маски износа (досье 08, §4). */
  stain?: MaterialStain
  /** Масштабы подробностей, м. */
  scales?: MaterialScales
  /** Когда материал соответствует облику комплекса и по какому свидетельству. */
  era?: string
}

/** Необязательные поля записи; род, названия, цвет и три основных числа задаются позиционно. */
type Extra = Partial<Omit<MaterialSpec, 'kind' | 'ru' | 'en' | 'color' | 'roughness' | 'metalness'>>

const spec = (kind: MaterialKind, ru: string, en: string, color: number, roughness: number, metalness = 0, extra: Extra = {}): MaterialSpec => ({
  kind,
  ru,
  en,
  color,
  roughness,
  metalness,
  ...extra,
})

/** Миллиметры из досье → метры (диапазон; одно число даёт вырожденный диапазон). */
const mm = (a: number, b = a): Span => [a / 1000, b / 1000]

/** Градусы из досье → радианы (диапазон). */
const deg = (a: number, b = a): Span => [a * DEG, b * DEG]

/** Масштабы складок и швов ЭВТИ из атласной зелёной ткани; те же у тёмной ткани «Союза Т» (§3, «as above»). */
const SATIN_SCALES: MaterialScales = { wrinkle: mm(10, 30), sag: mm(200, 500), seam: mm(26) }

/** Масштабы стеклоткани (§3); шаг стёжки — оценка автора досье. */
const GLASS_CLOTH_SCALES: MaterialScales = { ripstop: mm(5, 10), quilt: mm(80, 150), stitch: mm(2, 4) }

/** Масштабы ткани скафандра «Орлан» (§3); переплетение тоньше миллиметра. */
const ORLAN_SCALES: MaterialScales = { weave: mm(1), fold: mm(10, 50) }

export const MATERIALS = {
  // Временные материалы габаритных макетов и витрины набора.
  'mock.hull': spec('paint', 'Макет: светлая окраска', 'Mock-up: light paint', 0xb9b6ad, 0.75),
  'mock.solar': spec('solar', 'Макет: солнечная батарея', 'Mock-up: solar array', 0x14203a, 0.25, 0.1),
  'mock.metal': spec('metal', 'Макет: металл', 'Mock-up: metal', 0x9a9da3, 0.4, 1),
  'mock.dark': spec('paint', 'Макет: тёмная окраска', 'Mock-up: dark paint', 0x1b1c1e, 0.6),

  // Эмали. Белая — опорная: её отражение не измерено, принято Y ≈ 0,77 [D]; от неё отсчитаны остальные.
  // Шероховатость 0,7 — прежнее значение: оно внутри диапазона 0,6–0,75, оснований сдвигать нет;
  // у поручней в §3 шероховатость 0,55, это отдельный случай.
  'paint.white': spec('paint', 'Белая матовая эмаль', 'White matt enamel', 0xe6e4dc, 0.7, 0, {
    roughnessRange: [0.6, 0.75],
    stain: { tone: [0.58, 0.7], blue: 0.75 },
  }),
  // Блеска на наружных снимках нет, поэтому шероховатость поднята до 0,35 — нижней границы совета §11.
  'paint.white.gloss': spec('paint', 'Белая глянцевая эмаль', 'White gloss enamel', 0xeeeeea, 0.35),
  // Пятно: белая × (a8a48a × 1,25) по каналам sRGB (строка §11). Яркость 0,61 от чистой (в §4 — 0,58–0,70);
  // синий слабее красного и зелёного примерно на треть (в §4 — на 25 %).
  'paint.white.stained': spec('paint', 'Белая эмаль с жёлто-бурыми пятнами', 'White enamel, yellow-brown stained', 0xbdb795, 0.7),
  'paint.grey.light': spec('paint', 'Светло-серая эмаль', 'Light grey enamel', 0xa9acae, 0.6),
  'paint.grey.dark': spec('paint', 'Тёмно-серая эмаль', 'Dark grey enamel', 0x3c3f42, 0.65),
  // Прежнее 101113 отражает 0,5 %, а чёрные покрытия по ОСТ 92-1480-78 (A_s 0,70–0,95) — не меньше 5 % солнечного света;
  // 2a2b2e (2,4 % по Y) — выбор досье: на снимке #13 тёмные поручни не темнее 0,23 от белой. Шероховатость 0,7 — середина 0,6–0,8.
  'paint.black': spec('paint', 'Чёрная матовая эмаль', 'Black matt enamel', 0x2a2b2e, 0.7, 0, { roughnessRange: [0.6, 0.8] }),
  'paint.red': spec('paint', 'Красная эмаль', 'Red enamel', 0xb3241c, 0.5),
  // Выцветший бордовый: шероховатость 0,5 + 0,1 на меление и эрозию (§4) [D].
  'paint.red.faded': spec('paint', 'Красная эмаль, выцветшая', 'Red enamel, faded', 0x9a5a5a, 0.6),
  'paint.orange': spec('paint', 'Оранжевая эмаль', 'Orange enamel', 0xd9621a, 0.5),
  'paint.yellow': spec('paint', 'Жёлтая эмаль', 'Yellow enamel', 0xd6a81e, 0.5),
  'paint.green': spec('paint', 'Зелёная эмаль', 'Green enamel', 0x3f6a4a, 0.55),

  // Металлы.
  // Алюминий: 0,35 — прежнее значение, верхняя половина диапазона 0,25–0,4 (обработка резцом, а не химическая полировка).
  'metal.aluminium': spec('metal', 'Алюминиевый сплав, механическая обработка', 'Aluminium alloy, machined', 0xdcdddf, 0.35, 1, {
    roughnessRange: [0.25, 0.4],
    scales: { toolMark: mm(0.1, 1) },
  }),
  // Матовое анодирование (металл под плёнкой). Шероховатость 0,55: прежние 0,6 стояли на краю диапазона 0,45–0,6,
  // а белая плёнка (metal.anodized.white) остаётся чуть глаже, 0,5.
  'metal.aluminium.matte': spec('metal', 'Алюминиевый сплав, матовый', 'Aluminium alloy, matt', 0xc4c6c8, 0.55, 1, { roughnessRange: [0.45, 0.6] }),
  // Белая анодная плёнка — диэлектрик (класс солнечных отражателей, ОСТ: A_s 0,15–0,45): металличность 0.
  'metal.anodized.white': spec('metal', 'Анодная плёнка на алюминии, белая', 'Anodic film on aluminium, white', 0xcfd0cc, 0.5, 0, {
    roughnessRange: [0.45, 0.6],
  }),
  // Золото без изменений; анизотропия 0,6 нужна оплётке жгутов — она в harness.gold.braid, а не у болтов.
  'metal.anodized.gold': spec('metal', 'Анодированный алюминий, золотистый', 'Anodised aluminium, gold', 0xc08a2e, 0.4, 1),
  // Слой красителя и оксида — диэлектрик: металличность 0.
  'metal.anodized.black': spec('metal', 'Анодированный алюминий, чёрный', 'Anodised aluminium, black', 0x232426, 0.45, 0, { roughnessRange: [0.4, 0.6] }),
  'metal.steel': spec('metal', 'Нержавеющая сталь', 'Stainless steel', 0xb8babc, 0.3, 1),
  'metal.titanium': spec('metal', 'Титановый сплав', 'Titanium alloy', 0xb5b0a8, 0.45, 1),
  // Сопло: снаружи металл со штриховкой по окружности; внутри нагар (диэлектрик), на нём — decal.soot.
  // Цвет нагара — по снимкам «Мира» (досье 08, #16); в досье 01 (P2) внутренность сопел станции на кормовом снимке оранжево-бурая [C].
  // Анизотропия 0,3 «circular» (§3): штрихи идут по окружности, значит блик тянется поперёк них, вдоль образующей, — V у
  // тела вращения, 90° от U. Так читается «circular» по физике; досье направления не называет [D].
  'metal.nozzle': spec('metal', 'Сопло снаружи, жаропрочный сплав', 'Nozzle outside, heat-resistant alloy', 0xb8babc, 0.4, 1, {
    anisotropy: 0.3,
    anisotropyRotation: 90 * DEG,
  }),
  'metal.nozzle.inner': spec('metal', 'Сопло изнутри, нагар', 'Nozzle inside, soot coating', 0x3a3430, 0.6),
  // Медно-оранжевое кольцо люка выхода (§3, снимки #26, #49); штриховка по окружности, блик — поперёк (как у сопла).
  // Шероховатость 0,4 — внутри диапазона 0,35–0,5.
  'metal.copper': spec('metal', 'Медь', 'Copper', 0xc98a62, 0.4, 1, { roughnessRange: [0.35, 0.5], anisotropy: 0.3, anisotropyRotation: 90 * DEG }),
  // Строка §11 «пропущенные» не называет анизотропию, а §3 даёт 0,3 по окружности: взято из §3.
  'metal.hatch.copper': spec('metal', 'Кольцо люка, медно-оранжевое', 'Hatch ring, copper-orange', 0xc98a62, 0.4, 1, {
    roughnessRange: [0.35, 0.5],
    anisotropy: 0.3,
    anisotropyRotation: 90 * DEG,
  }),
  'metal.brass': spec('metal', 'Латунь', 'Brass', 0xd8c48a, 0.4, 1),
  // Золочёная оплётка жгутов по краям батарей: «0,6 вдоль оплётки» (§3), то есть блик вытянут вдоль жгута — V протяжки
  // (`sweep`: U по сечению, V по пути), 90° от U.
  'harness.gold.braid': spec('metal', 'Золочёная оплётка жгута', 'Gold-plated harness braid', 0xc59a45, 0.4, 1, {
    roughnessRange: [0.35, 0.5],
    anisotropy: 0.6,
    anisotropyRotation: 90 * DEG,
    scales: { braid: mm(1, 2) },
  }),

  // Наружная ткань ЭВТИ. У переходного отсека (ПхО) «Салюта-7» её облик менялся со временем (досье 01, §9 и §13;
  // досье 08, §4): зелёная при запуске → «уже выцвела и посерела» к 30.07.1982 → серебристая мятая в 1984 г. →
  // тусклая серо-коричневая в 1985 г. Каждое состояние — свой материал, деталь выбирает его по дате.
  'blanket.green': spec('blanket', 'ЭВТИ, зелёная ткань', 'Thermal blanket, green cloth', 0x5b7d6b, 0.7, 0, {
    roughnessRange: [0.65, 0.75],
    sheen: 0.6,
    sheenColor: 0xdfe8e2,
    sheenRoughness: 0.35,
    scales: SATIN_SCALES,
    era: 'ПхО при запуске, 19.04.1982 [A]; тот же атлас у «Салюта-6» (1978) и «Союза» (1975); свежая заплата мая 1984 г. (P4) — тот же материал [D]',
  }),
  // Цвет — оценка [D]: середина между зелёной и серебристой тканью по линейному свету (досье даёт только слова).
  'blanket.green.faded': spec('blanket', 'ЭВТИ, выцветшая зелёно-серая ткань', 'Thermal blanket, faded green-grey cloth', 0x88958b, 0.7, 0, {
    roughnessRange: [0.65, 0.75],
    sheen: 0.6,
    sheenColor: 0xdfe8e2,
    sheenRoughness: 0.35,
    scales: SATIN_SCALES,
    era: 'ПхО к 30.07.1982: «уже выцвела и посерела» [A]; цвет — оценка [D]',
  }),
  // Числа §11 для ПхО 1984 г.; те же, что у blanket.silver.crinkle. Прочие серые ЭВТИ станции (конус ПхО,
  // кормовое днище, нижняя сторона у ОНА, конус ПрК) на снимках тоже серебристо-серая мятая ткань [C].
  'blanket.grey': spec('blanket', 'ЭВТИ, серая ткань', 'Thermal blanket, grey cloth', 0xa8a9a4, 0.4, 0.5, {
    roughnessRange: [0.3, 0.5],
    sheen: 0.2,
    scales: { wrinkle: mm(5, 20) },
    era: 'серая мятая ткань ПхО с 1984 г.; кормовое днище — тёмная серо-зелёная в 1982 г., серо-серебристая в 1986 г. [C]',
  }),
  'blanket.silver.crinkle': spec('blanket', 'ЭВТИ, серебристая мятая ткань', 'Thermal blanket, silvery crinkled cloth', 0xa8a9a4, 0.4, 0.5, {
    roughnessRange: [0.3, 0.5],
    sheen: 0.2,
    scales: { wrinkle: mm(5, 20) },
    era: 'ПхО на 25.07.1984 (снимок выхода Савицкой): серебристо-белая мятая ткань со строчными швами, в тени зеленовато-бирюзовая [C]',
  }),
  // Цвет — оценка [D]: серебристая ткань × отношение «пятно / чистое» со снимка #16 (0,82 / 0,71 / 0,52 по каналам).
  // Блеск на тусклом краю диапазонов серебристой: шероховатость 0,5 (верх 0,3–0,5), металличность 0,4 (низ 0,4–0,6).
  'blanket.grey.aged': spec('blanket', 'ЭВТИ, потускневшая серо-коричневая ткань', 'Thermal blanket, dulled brownish-grey cloth', 0x99917a, 0.5, 0.4, {
    roughnessRange: [0.3, 0.5],
    sheen: 0.2,
    scales: { wrinkle: mm(5, 20) },
    era: 'ПхО в 1985 г. (снимок сентября 1985 г.): тусклая серая, серо-коричневая [C]; цвет — оценка [D]',
  }),
  // Тёмная ткань «Союза Т» (1982–86) и «Союза ТМ»: серебристый блеск на складках. Числа §11 одинаковы у обеих записей;
  // blanket.grey.dark — общий тёмно-серый, blanket.charcoal.sheen — для кораблей.
  'blanket.grey.dark': spec('blanket', 'ЭВТИ, тёмно-серая ткань', 'Thermal blanket, dark grey cloth', 0x2c2e31, 0.6, 0, {
    roughnessRange: [0.55, 0.7],
    sheen: 0.5,
    sheenColor: 0x9aa0a8,
    scales: SATIN_SCALES,
  }),
  'blanket.charcoal.sheen': spec('blanket', 'ЭВТИ, угольная ткань с серебристым блеском', 'Thermal blanket, charcoal cloth with silver sheen', 0x2c2e31, 0.6, 0, {
    roughnessRange: [0.55, 0.7],
    sheen: 0.5,
    sheenColor: 0x9aa0a8,
    scales: SATIN_SCALES,
    era: '«Союз Т» 1982–86 (тёмная, снимок #39 1982 г.) и «Союз ТМ» 1996 г. (#15) [C]',
  }),
  // Кремовая стеклоткань: чистая и состаренная. Состаренная cfc8b2 — средний тон; само пятно a8a48a даёт 0,70 от чистой (снимок #16).
  'blanket.white': spec('blanket', 'ЭВТИ, белая ткань', 'Thermal blanket, white cloth', 0xdcd8c8, 0.85, 0, {
    roughnessRange: [0.8, 0.9],
    sheen: 0.4,
    scales: GLASS_CLOTH_SCALES,
  }),
  'blanket.glasscloth.aged': spec('blanket', 'ЭВТИ, стеклоткань состаренная', 'Thermal blanket, aged glass cloth', 0xcfc8b2, 0.85, 0, {
    roughnessRange: [0.8, 0.9],
    sheen: 0.4,
    scales: GLASS_CLOTH_SCALES,
    era: 'по снимкам «Мира» 1995–97 [C]; для «Салюта-7» только как оценка старения [D]',
  }),
  'blanket.black': spec('blanket', 'ЭВТИ, чёрно-зелёная ткань', 'Thermal blanket, black-green cloth', 0x1c221f, 0.8),
  // Фольга: шероховатость 0,3 — середина диапазона; складка грубее (0,45), гладкая — 0,15. Без окружения Земли чернеет.
  'blanket.foil': spec('blanket', 'Металлизированная плёнка', 'Metallised film', 0xc8c4b8, 0.3, 1, { roughnessRange: [0.15, 0.45] }),

  // Солнечные батареи. Цвет — среднее двух крайних значений по линейному свету: далёкая батарея сходится к нему,
  // а не к серо-лавандовому (досье 08, §7); у снимка #21 яркость элементов 0,015, здесь 0,0146.
  'solar.cells': spec('solar', 'Солнечные элементы, кремний', 'Solar cells, silicon', 0x131d45, 0.3, 0, {
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    tint: [0x0a1638, 0x1a2350],
    tilt: deg(0.5, 1),
    scales: { cellSize: [0.04, 0.02], cellGap: mm(1), finger: mm(1.6) },
  }),
  'solar.cells.gaas': spec('solar', 'Солнечные элементы, арсенид галлия', 'Solar cells, gallium arsenide', 0x10141f, 0.2, 0.1),
  'solar.back': spec('paint', 'Тыльная сторона батареи', 'Array back side', 0xddd5bd, 0.9, 0, { roughnessRange: [0.85, 0.95] }),
  'solar.back.striped': spec('paint', 'Тыльная сторона дополнительной панели', 'Add-on panel back side', 0xddd5bd, 0.9, 0, {
    color2: 0xc8b894,
    roughnessRange: [0.85, 0.95],
    era: 'дополнительные панели: 03.11.1983 (az 0°), 18–19.05.1984 (az 270°), 02.08.1985 (az 90°); полосы бело-бежевые [C]',
  }),

  // Стекло.
  'glass.porthole': spec('glass', 'Кварцевое стекло иллюминатора', 'Porthole quartz glass', 0x0b0f0d, 0.02, 0, {
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    scales: { rim: mm(10, 20) },
  }),
  // Числа §11 те же, что у glass.porthole: зеленоватое стекло верхних иллюминаторов зоны Ø4,15 м (досье 01, W5).
  'glass.porthole.green': spec('glass', 'Стекло иллюминатора, зеленоватое', 'Porthole glass, green-tinted', 0x0b0f0d, 0.02, 0, {
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    scales: { rim: mm(10, 20) },
  }),
  'glass.lens': spec('glass', 'Оптическое стекло', 'Optical glass', 0x0a0c12, 0.03),

  // Ткани. Блеск у белой ткани нейтральный (цвет в досье не задан).
  'fabric.white': spec('fabric', 'Белая ткань', 'White cloth', 0xd9d2c0, 0.85, 0, { sheen: 0.3, scales: ORLAN_SCALES }),
  'fabric.beige': spec('fabric', 'Бежевая ткань', 'Beige cloth', 0xb8ab90, 0.9),
  // Скафандр «Орлан»: цвет отпечатков гуляет от тёплого до пурпурного, по ним цвет не подбирался (§3).
  'fabric.orlan': spec('fabric', 'Ткань «Орлана», светлая', 'Orlan suit fabric, cream', 0xd9d2c0, 0.85, 0, { sheen: 0.3, scales: ORLAN_SCALES }),
  'fabric.orlan.stripe.red': spec('fabric', 'Ткань «Орлана», красные полосы', 'Orlan suit fabric, red stripes', 0xb02a22, 0.85, 0, {
    sheen: 0.3,
    scales: ORLAN_SCALES,
    era: 'красные скафандры: №45 «Орлан-Д» (1982–84), №10 «Орлан-ДМ» (1985–86), досье 03',
  }),
  'fabric.orlan.band.blue': spec('fabric', 'Ткань «Орлана», синие полосы', 'Orlan suit fabric, blue bands', 0x2f4f9a, 0.85, 0, {
    sheen: 0.3,
    scales: ORLAN_SCALES,
    era: 'синие скафандры: №46 и №47 «Орлан-Д» (1982–84), №8 «Орлан-ДМ» (1985–86), досье 03; цвет — по снимкам 1986 г. (#54)',
  }),
  // Шлем: оболочка с царапинами и прозрачным слоем; светофильтр — золотое зеркало (цвет — отражение при нормальном
  // падении F0), отражает станцию. Шероховатость слоя на оболочке в досье не задана: 0,15 — оценка [D].
  'helmet.white.scuffed': spec('polymer', 'Шлем, белая оболочка с потёртостями', 'Helmet shell, white, scuffed', 0xe8e6df, 0.4, 0, {
    clearcoat: 0.5,
    clearcoatRoughness: 0.15,
    scales: { scuff: mm(1, 20) },
  }),
  'visor.gold': spec('metal', 'Золотистый светофильтр шлема', 'Helmet gold sun visor', 0xffd27a, 0.05, 1, { scales: { scuff: mm(1, 20) } }),

  // Резина, пластмассы, изоляция.
  'polymer.rubber': spec('polymer', 'Чёрная резина', 'Black rubber', 0x121212, 0.85),
  'polymer.black': spec('polymer', 'Чёрная пластмасса', 'Black plastic', 0x16171a, 0.5),
  'polymer.white': spec('polymer', 'Белая пластмасса', 'White plastic', 0xd8d6cf, 0.5),
  'polymer.cable.white': spec('polymer', 'Кабель в белой оплётке', 'Cable, white braid', 0xcfcdc5, 0.8),
  'polymer.cable.black': spec('polymer', 'Кабель в чёрной оболочке', 'Cable, black jacket', 0x1a1a1c, 0.6),

  // Композиты. Терракота: 9a6440…c2845a — разброс цвета по отпечаткам в досье; как разнотон соседних панелей он взят
  // оценкой [D], настоящий разброс неизвестен. Шероховатость 0,8 — середина 0,75–0,85; добавку +0,1 на меление у передних
  // граней даёт рецепт по маске набегающего потока (§4).
  'composite.terracotta': spec('composite', 'Стеклопластик обтекателя, терракотовый', 'Glass-fibre shroud, terracotta', 0xb2764b, 0.8, 0, {
    roughnessRange: [0.75, 0.85],
    tint: [0x9a6440, 0xc2845a],
    scales: { grid: mm(400, 550) },
  }),
  // Состаренный: примерно ×0,8 от свежего по каналам sRGB (строка §11). Ширина шва панелей в досье не дана:
  // брать panelGap белой эмали (2–5 мм) [D].
  'composite.terracotta.aged': spec('composite', 'Стеклопластик обтекателя, терракотовый состаренный', 'Glass-fibre shroud, terracotta aged', 0x8c5a36, 0.8, 0, {
    roughnessRange: [0.75, 0.85],
    scales: { grid: mm(400, 550) },
    era: 'старение обшивки Ø4,15 м; для «Салюта-7» — разброс тона и поздняя эпоха 1985–86 [D]: по Y снимки 1982 г. (#39, 0,233) и 1985 г. (#29, 0,220) различаются на 6 %',
  }),

  // Налёт. Сажа веером от сопла: радиальный, резкий по краю, ≤ 0,35 от чистой поверхности (§4).
  'decal.soot': spec('decal', 'Налёт сажи у сопла', 'Nozzle soot deposit', 0x2a2420, 0.9),

  // Светящиеся элементы.
  'light.white': spec('light', 'Белый огонь', 'White light', 0xfff4e0, 0.3, 0, { luminance: 4000 }),
  'light.red': spec('light', 'Красный огонь', 'Red light', 0xff2a1a, 0.3, 0, { luminance: 1500 }),
  'light.green': spec('light', 'Зелёный огонь', 'Green light', 0x2aff4a, 0.3, 0, { luminance: 1500 }),
} as const satisfies Record<string, MaterialSpec>

export type MaterialId = keyof typeof MATERIALS

export const MATERIAL_IDS = Object.keys(MATERIALS) as MaterialId[]

export function isMaterialId(value: string): value is MaterialId {
  return Object.prototype.hasOwnProperty.call(MATERIALS, value)
}

export function materialSpec(id: MaterialId): MaterialSpec {
  return MATERIALS[id]
}
