/**
 * Реестр аппаратов. Новый аппарат («Союз Т», «Прогресс», ТКС, скафандр) добавляется сюда одной строкой.
 */

import type { CraftDef } from './part'
import { kitdemo } from './demo'
import { salyut7 } from './salyut7'

export const CRAFTS: Readonly<Record<string, CraftDef>> = {
  salyut7,
  kitdemo,
}

export function getCraft(id: string): CraftDef {
  const craft = CRAFTS[id]
  if (!craft) throw new Error(`Нет аппарата «${id}». Известные: ${Object.keys(CRAFTS).join(', ')}`)
  return craft
}
