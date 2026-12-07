/**
 * Стенд бюджета: синтетическая сцена, которая заполняет бюджет пресета целиком — столько же
 * треугольников и единиц отрисовки, разнообразие материалов как у настоящего наполнения,
 * тени от Солнца и та же цепочка кадра. По времени кадра на стенде видно, держит ли
 * архитектура частоту при полной нагрузке, раньше, чем под неё сделано наполнение.
 *
 * Каждая единица отрисовки — отдельный объект со своей геометрией (своими буферами, чтобы
 * нагружалась и память) и отбрасывает тень. Стенд снимается с общего плана, где каскады теней не
 * работают (src/render/sunShadow.ts), поэтому единица рисуется дважды: в карту всего комплекса и
 * в кадр. Отсюда коэффициент 0,45: вместе с двумя проходами стенд занимает около 90 % бюджета.
 *
 * На крупном плане добавляются проходы каскадов (до двух на «Низком» и «Высоком», до трёх
 * на «Среднем» и «Ультра»). Мелкие единицы стенда их узкие пирамиды отсекают, а станция — несколько
 * больших сеток, которые не отсекаются, и каждый работающий каскад рисует её целиком. Эту
 * стоимость стенд не воспроизводит: её показывают ракурсы крупного плана диагностики
 * (closeup-hull), где счётчики рендерера учитывают все проходы, пока сборка не разбита на куски
 * по отсекам.
 */

import { Group, Mesh, SphereGeometry } from 'three/webgpu'
import { Rng } from '../core/random'
import { MATERIAL_IDS } from '../materials/ids'
import { getMaterial } from '../materials/library'
import type { FrameBudget } from '../render/budgets'

export interface Stand {
  group: Group
  units: number
  /** Треугольников в сцене стенда (без повторов по проходам). */
  triangles: number
  dispose(): void
}

/** Доля бюджета, которую стенд занимает в одном проходе. */
export const STAND_SHARE = 0.45

export function buildStand(budget: FrameBudget, share = STAND_SHARE): Stand {
  const units = Math.max(1, Math.round(budget.drawCalls * share))
  const perUnit = Math.max(8, Math.floor((budget.triangles * share) / units))
  // Сфера с w сегментами по долготе и h по широте даёт 2·w·(h − 1) треугольников.
  const w = Math.max(3, Math.ceil(Math.sqrt(perUnit)))
  const h = Math.max(2, Math.round(perUnit / (2 * w)) + 1)
  const base = new SphereGeometry(1, w, h)
  const rng = new Rng('diag.stand')
  const group = new Group()
  group.name = 'diag.stand'
  const materials = MATERIAL_IDS.filter((id) => !id.startsWith('light.'))
  let triangles = 0
  for (let i = 0; i < units; i++) {
    const geometry = base.clone()
    const mesh = new Mesh(geometry, getMaterial(materials[i % materials.length]!))
    // Облако вокруг станции (ось X станции — от 0 до 13,4 м); область карты всего комплекса
    // подгоняется под содержимое вместе со стендом (Engine.fitShadowArea), так что каждая единица
    // попадает и в проход теней.
    mesh.position.set(rng.range(-4, 17.4), rng.range(-9, 9), rng.range(-9, 9))
    mesh.scale.setScalar(rng.range(0.25, 0.9))
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    group.add(mesh)
    triangles += (geometry.index ? geometry.index.count : geometry.attributes.position!.count) / 3
  }
  base.dispose()
  return {
    group,
    units,
    triangles,
    dispose() {
      group.removeFromParent()
      for (const child of group.children) (child as Mesh).geometry.dispose()
    },
  }
}
