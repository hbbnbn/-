/**
 * Стенд материалов, образцы: геометрия набора (src/kit) и подписи поверх кадра.
 *
 * У каждого материала четыре образца размером 0,30 м, развёртка в метрах (как у деталей станции),
 * лицом к камере вдоль +Z:
 *   swatch  плоский образец: основа для яркости, цвета и мелкой фактуры;
 *   sphere  шар: переход от света к тени, блик, кромка (блеск ткани, Френель);
 *   strip   полоса стёганого мата ЭВТИ со складками: блеск ткани и вспышки фольги на изгибах;
 *   panel   четыре плиты с зазорами над чёрным основанием: кромки, швы, разнотон.
 * У образцов есть касательные: анизотропному металлу они нужны для направления блика.
 */

import { BufferGeometry, Group, Matrix4, type Material, Mesh, MeshBasicNodeMaterial, PlaneGeometry } from 'three/webgpu'
import { rngFor } from '../core/random'
import { MeshBuilder, type MeshData, blanketPanel, buildMesh, plate, rectContour, sphere, toBufferGeometry, transformMesh } from '../kit'
import type { MaterialId, MaterialSpec } from '../materials/ids'
import { BENCH_PARTS, type BenchPart, CELL_H, CELL_W, PART, partOffset } from './materialsLayout'

/** Толщина плит образцов, м. */
export const PLATE_THICKNESS = 0.004
/** Зазор между плитами панели по умолчанию, м (досье 08, §3: у эмали 2–5 мм). */
const DEFAULT_GAP = 0.003
/** Радиус цилиндра, на котором лежит полоса мата, м: почти плоская, но со скруглением на краях. */
const STRIP_RADIUS = 2

function finish(mesh: MeshData): BufferGeometry {
  const geometry = toBufferGeometry(mesh)
  geometry.computeTangents()
  return geometry
}

/** Плита набора лежит в плоскости XZ лицом вверх (+Y): поворот на 90° кладёт её лицом к камере (+Z), контур — в XY. */
const FACE_CAMERA = new Matrix4().makeRotationX(Math.PI / 2)

function plateMesh(size: number): MeshData {
  return transformMesh(buildMesh((b) => plate(b, { contour: rectContour(size, size), thickness: PLATE_THICKNESS })), FACE_CAMERA)
}

/** Плоский образец. */
export function swatchGeometry(): BufferGeometry {
  return finish(plateMesh(PART))
}

/**
 * Шар: полюса вдоль Y. Центр чуть позади плоскости образцов: впереди остаётся 0,11 м (камера может стоять в 0,15 м),
 * а сдвиг от перспективы у боковых клеток невелик.
 */
export function sphereGeometry(): BufferGeometry {
  const rotated = transformMesh(buildMesh((b) => sphere(b, PART / 2, 1)), new Matrix4().makeRotationZ(Math.PI / 2))
  return finish(transformMesh(rotated, new Matrix4().makeTranslation(0, 0, -0.04)))
}

/** Четыре плиты с зазором `gap`; развёртка продолжается через зазоры, как у листа, разрезанного на четыре. */
export function panelGeometry(gap: number): BufferGeometry {
  const size = (PART - gap) / 2
  const offset = (size + gap) / 2
  const one = plateMesh(size)
  const builder = new MeshBuilder()
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = sx * offset
      const cy = sy * offset
      const uvs = one.uvs.map((value, i) => value + (i % 2 === 0 ? cx : cy))
      builder.append({ ...one, uvs }, new Matrix4().makeTranslation(cx, cy, 0))
    }
  }
  return finish(builder.build())
}

/** Зазор панели по паспорту: середина `scales.panelGap`, если он есть, иначе 3 мм. */
export function panelGap(spec: MaterialSpec): number {
  const span = spec.scales?.panelGap
  return span ? (span[0] + span[1]) / 2 : DEFAULT_GAP
}

/** Полоса мата со швами и складками, 0,30 × 0,30 м; шаг стёжки — из паспорта, если задан. */
export function stripGeometry(id: string, spec: MaterialSpec): BufferGeometry {
  const quilt = spec.scales?.quilt
  const pitch = quilt ? Math.min(0.15, Math.max(0.06, (quilt[0] + quilt[1]) / 2)) : 0.1
  const half = PART / 2
  const mat = buildMesh((b) =>
    blanketPanel(b, {
      radius: STRIP_RADIUS,
      xStart: -half,
      xEnd: half,
      azimuthStart: Math.PI / 2 - half / STRIP_RADIUS,
      azimuthEnd: Math.PI / 2 + half / STRIP_RADIUS,
      quiltPitch: pitch,
      puff: 0.008,
      wrinkle: 0.004,
      rng: rngFor(id),
    }),
  )
  return finish(transformMesh(mat, new Matrix4().makeTranslation(0, 0, -STRIP_RADIUS)))
}

/** Геометрия, общая для всех материалов: образцы одинаковы, различаются только материалом. */
export interface SharedGeometry {
  swatch: BufferGeometry
  sphere: BufferGeometry
  /** Основание панели: чёрное, без света, виден в зазорах. */
  backing: Mesh
  /** Панели по зазору, мм (кэш). */
  panels: Map<number, BufferGeometry>
}

export function sharedGeometry(): SharedGeometry {
  const black = new MeshBasicNodeMaterial()
  black.color.setRGB(0.004, 0.004, 0.004)
  const backing = new Mesh(new PlaneGeometry(PART, PART), black)
  backing.position.z = -0.006
  return { swatch: swatchGeometry(), sphere: sphereGeometry(), backing, panels: new Map() }
}

function panelFor(shared: SharedGeometry, gap: number): BufferGeometry {
  const key = Math.round(gap * 1e4)
  let geometry = shared.panels.get(key)
  if (!geometry) {
    geometry = panelGeometry(gap)
    shared.panels.set(key, geometry)
  }
  return geometry
}

/** Клетка материала: четыре образца в своих местах относительно центра клетки. */
export function buildCell(id: MaterialId, spec: MaterialSpec, material: Material, shared: SharedGeometry): Group {
  const cell = new Group()
  cell.name = id
  const geometries: Record<BenchPart, BufferGeometry> = {
    swatch: shared.swatch,
    sphere: shared.sphere,
    strip: stripGeometry(id, spec),
    panel: panelFor(shared, panelGap(spec)),
  }
  for (const part of BENCH_PARTS) {
    const mesh = new Mesh(geometries[part], material)
    mesh.name = `${id}:${part}`
    mesh.castShadow = false
    mesh.receiveShadow = false
    const [x, y] = partOffset(part)
    mesh.position.set(x, y, 0)
    cell.add(mesh)
    if (part === 'panel') {
      const backing = shared.backing.clone()
      backing.position.set(x, y, shared.backing.position.z)
      cell.add(backing)
    }
  }
  return cell
}

// --- Подписи --------------------------------------------------------------------------------

/** Слой подписей поверх холста: идентификатор над каждой клеткой, строка параметров сверху, расшифровка снизу. */
export class Overlay {
  private readonly root = document.createElement('div')

  constructor() {
    const style = this.root.style
    style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;font:11px/1.15 ui-monospace,Menlo,Consolas,monospace;color:#f2f2f2;'
    document.body.appendChild(this.root)
  }

  private add(text: string, css: string): HTMLDivElement {
    const div = document.createElement('div')
    div.textContent = text
    div.style.cssText = `position:absolute;white-space:pre-wrap;overflow-wrap:anywhere;text-shadow:0 0 2px #000,0 0 3px #000;${css}`
    this.root.appendChild(div)
    return div
  }

  /** Строка параметров в левом верхнем углу. */
  header(text: string): void {
    this.add(text, 'left:6px;top:4px;font-size:11px;background:rgba(0,0,0,0.45);padding:1px 4px;border-radius:2px;')
  }

  /** Расшифровка образцов внизу. */
  footer(text: string): void {
    this.add(text, 'left:6px;bottom:4px;font-size:10px;color:#cfd3da;background:rgba(0,0,0,0.45);padding:1px 4px;border-radius:2px;')
  }

  /** Подпись клетки: левый верхний угол в пикселях, ширина клетки в пикселях. */
  label(x: number, y: number, widthPx: number, id: string, ru: string | null): void {
    const size = Math.min(13, Math.max(8, widthPx / 14))
    const div = this.add(ru ? `${id}\n${ru}` : id, `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${Math.max(20, widthPx - 4).toFixed(1)}px;font-size:${size.toFixed(1)}px;`)
    div.style.transform = 'translateY(-100%)'
  }
}

/** Размер клетки в пикселях при данной ширине видимой плоскости (м) и ширине кадра. */
export function cellPixels(viewWidth: number, frameWidth: number): { w: number; h: number } {
  const perMetre = frameWidth / viewWidth
  return { w: CELL_W * perMetre, h: CELL_H * perMetre }
}
