/**
 * Паспорт детали — единица модели (PROMPT.md, раздел 8.2).
 *
 * Паспорт — единственный источник сведений о детали и для сцены, и для подписей, и для справочника,
 * и для тестов на размеры. Генератор геометрии — чистая функция: одинаковые параметры дают одинаковую
 * сетку и в браузере (в фоновом потоке), и в Node (в тестах).
 *
 * Как устроена сборка:
 *   аппарат (Craft) = дерево узлов (Mount) + список деталей (PartDef);
 *   узел — жёсткая группа, которая движется как целое (корпус, батарея на приводе, крышка люка);
 *   деталь прикреплена к одному узлу и пишет свою геометрию в его системе координат.
 * Геометрия деталей одного узла сливается по материалам, чтобы число вызовов отрисовки не зависело
 * от числа деталей. Принадлежность вершины детали сохраняется в атрибуте вершин — по нему работают
 * подписи и подсветка.
 */

import type { Matrix4 } from 'three'
import type { Rng } from '../core/random'
import type { MeshBuilder } from '../kit/mesh'
import type { Lod } from '../kit/tess'
import type { MaterialId } from '../materials/ids'

export interface Bilingual {
  ru: string
  en: string
}

/** Уверенность в сведениях, как в досье: A — два независимых источника, B — один надёжный, C — обмер по чертежу или снимку, D — оценка. */
export type Confidence = 'A' | 'B' | 'C' | 'D'

/**
 * Уровень достоверности детали:
 *   exact   — «экземпляр»: известно, что именно эта вещь стояла именно здесь;
 *   typical — «тип»: известно, какие вещи применялись и как, но не положение каждой;
 *   texture — «фактура»: складки, потёртости, царапины — только правдоподобие.
 */
export type Fidelity = 'exact' | 'typical' | 'texture'

export interface SourceRef {
  /** Номер досье: '01', '02', … */
  dossier: string
  /** Раздел или строка таблицы в досье. */
  section?: string
  note?: string
}

/**
 * Состав и состояние комплекса на выбранный момент. Вычисляется из ленты времени (этап M4);
 * детали читают отсюда, присутствуют ли они и в каком виде.
 */
export interface ComplexConfig {
  /** Юлианская дата. */
  jd: number
  /** Произвольные признаки состояния: «дополнительная батарея на верхней панели установлена» и т. п. */
  flags: ReadonlySet<string>
}

export interface BuildContext {
  /** Уровень детализации: 0 — самый подробный. */
  lod: Lod
  config: ComplexConfig
  /** Детерминированный генератор случайных чисел, зерно выводится из идентификатора детали. */
  rng(salt?: number): Rng
  /**
   * Нужно ли на этом уровне детализации строить элемент характерного размера `size`, м.
   * Мелочь (болты, стежки) на дальних уровнях пропускается.
   */
  detail(size: number): boolean
}

/** Наименьший размер элемента, который строится на каждом уровне детализации, м. */
export const LOD_FEATURE_SIZE: readonly [number, number, number, number] = [0, 0.008, 0.06, 0.5]

/** Отрезок поручня или иного элемента, за который можно взяться рукой. */
export interface GrabSegment {
  a: readonly [number, number, number]
  b: readonly [number, number, number]
  /** Радиус сечения, м. */
  radius: number
}

/** Упрощённое тело для столкновений, в системе узла. */
export type Collider =
  | { kind: 'box'; matrix: Matrix4; halfSize: readonly [number, number, number] }
  | { kind: 'capsule'; a: readonly [number, number, number]; b: readonly [number, number, number]; radius: number }
  | { kind: 'sphere'; center: readonly [number, number, number]; radius: number }

/** Куда деталь пишет результат. Все координаты — в системе узла, к которому деталь прикреплена. */
export interface PartOutput {
  /** Построитель сетки для материала. Повторные вызовы с тем же материалом возвращают тот же построитель. */
  surface(material: MaterialId): MeshBuilder
  /**
   * Экземпляр повторяющейся мелочи (болт, заклёпка, разъём). `prototype` — ключ из реестра прототипов
   * (src/craft/prototypes.ts); `matrix` — положение в системе узла.
   */
  instance(prototype: string, matrix: Matrix4): void
  grab(segment: GrabSegment): void
  collider(collider: Collider): void
}

export interface PartDef {
  /** Идентификатор вида `salyut7.pho.evaHatch`: аппарат, отсек или система, деталь. */
  id: string
  name: Bilingual
  /** Назначение и история — для карточки в справочнике. */
  about?: Bilingual
  sources: readonly SourceRef[]
  confidence: Confidence
  fidelity: Fidelity
  /** Идентификатор узла (жёсткой группы), к которому прикреплена деталь. */
  mount: string
  /** Присутствует ли деталь при данном составе комплекса. По умолчанию — всегда. */
  when?: (config: ComplexConfig) => boolean
  /** Генератор геометрии. */
  build(out: PartOutput, ctx: BuildContext): void
  /** Точка привязки подписи в системе узла, м. */
  label?: readonly [number, number, number]
  /**
   * Габаритный ящик в системе узла [minX, minY, minZ, maxX, maxY, maxZ], м. Нужен, чтобы решать,
   * какие детали строить подробно, не запуская генератор. Если не задан, деталь считается
   * принадлежащей всему узлу.
   */
  bounds?: readonly [number, number, number, number, number, number]
}

/** Подвижность узла относительно родителя. */
export type Joint =
  | { kind: 'fixed' }
  | { kind: 'hinge'; axis: readonly [number, number, number]; min: number; max: number }
  | { kind: 'slider'; axis: readonly [number, number, number]; min: number; max: number }

export interface MountDef {
  id: string
  /** Родительский узел; у корня — null. */
  parent: string | null
  /** Положение системы узла в системе родителя при нулевом значении шарнира. */
  matrix: Matrix4
  joint: Joint
  name?: Bilingual
}

export interface CraftDef {
  /** Идентификатор аппарата: `salyut7`, `soyuzT`, `progress`, `tks`. */
  id: string
  name: Bilingual
  mounts: readonly MountDef[]
  parts: readonly PartDef[]
}

/** Проверяет согласованность описания аппарата; возвращает список найденных ошибок. */
export function validateCraft(craft: CraftDef): string[] {
  const errors: string[] = []
  const mountIds = new Set<string>()
  for (const m of craft.mounts) {
    if (mountIds.has(m.id)) errors.push(`Узел ${m.id} описан дважды`)
    mountIds.add(m.id)
  }
  const roots = craft.mounts.filter((m) => m.parent === null)
  if (roots.length !== 1) errors.push(`У аппарата ${craft.id} должен быть ровно один корневой узел, найдено ${roots.length}`)
  for (const m of craft.mounts) {
    if (m.parent !== null && !mountIds.has(m.parent)) errors.push(`Узел ${m.id}: нет родителя ${m.parent}`)
    // Защита от циклов: подъём к корню должен закончиться.
    let cursor: string | null = m.parent
    let steps = 0
    while (cursor !== null && steps <= craft.mounts.length) {
      cursor = craft.mounts.find((x) => x.id === cursor)?.parent ?? null
      steps++
    }
    if (steps > craft.mounts.length) errors.push(`Узел ${m.id}: цикл в дереве узлов`)
  }
  const partIds = new Set<string>()
  for (const p of craft.parts) {
    if (partIds.has(p.id)) errors.push(`Деталь ${p.id} описана дважды`)
    partIds.add(p.id)
    if (!p.id.startsWith(`${craft.id}.`)) errors.push(`Деталь ${p.id}: идентификатор должен начинаться с «${craft.id}.»`)
    if (!mountIds.has(p.mount)) errors.push(`Деталь ${p.id}: нет узла ${p.mount}`)
    if (!p.name.ru.trim() || !p.name.en.trim()) errors.push(`Деталь ${p.id}: название нужно на двух языках`)
    if (p.about && (!p.about.ru.trim() || !p.about.en.trim())) errors.push(`Деталь ${p.id}: описание нужно на двух языках`)
    if (p.sources.length === 0 && p.fidelity === 'exact') errors.push(`Деталь ${p.id}: уровень «экземпляр» требует источника`)
    if (p.bounds) {
      const b = p.bounds
      if (b[0] > b[3] || b[1] > b[4] || b[2] > b[5]) errors.push(`Деталь ${p.id}: вывернутый габаритный ящик`)
    }
  }
  return errors
}
