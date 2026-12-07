/**
 * Стенд материалов: `?test=materials`. Каждый материал каталога (кроме макетов) при трёх светах — Солнце,
 * диск Земли, лампа салона — на пяти масштабах от 15 см до десятков метров, плюс числовые пункты.
 *
 * Кадр для глаза (параметры адреса — в materialsLayout.ts):
 *   ?test=materials&light=sun&dist=2&set=blanket.   три материала ЭВТИ на странице, Солнце, камера в 2 м.
 *   ?test=materials&light=earth&dist=8               весь каталог одним кадром (при `set=` — выборка), свет только от Земли.
 *   ?test=materials&light=interior&dist=0.15&set=fabric.white&part=strip   складка ткани крупно, лампа салона.
 * У материала четыре образца: плоский, шар, полоса со складками, панель с зазорами. За ними серая
 * (0,18) подложка — как фотографическая карта: по ней видно, как экспонирован кадр.
 *
 * Числовые пункты (все вместе — один и тот же свет и экспозиция, что у кадра; считаются, пока не `items=0`):
 *   rig.sun, rig.earth, rig.interior (+ .tint)  серая карточка при каждом свете: проверка самого стенда.
 *   dark.all, light.<id>      без света всё чёрное; светящиеся материалы дают паспортную яркость.
 *   albedo.<id>               средняя яркость образца при нормальном падении Солнца = ρ·E/π·k, 5 %.
 *   earth.metal.<id>          металл и фольга под одним диском Земли не чёрные.
 *   solar.far.<id>.*          батареи с 8 м: тёмно-синие, а не серо-лавандовые (яркость, тон, цветность).
 *   finite.<кадр>             в буфере нет NaN и бесконечностей.
 * Проваленный пункт — это находка для рецепта, а не ошибка стенда: его текст говорит, что и с чем сравнено.
 */

import { Color, Group, Mesh, PlaneGeometry, Vector3 } from 'three/webgpu'
import type { UrlState } from '../app/urlState'
import { MATERIAL_IDS, type MaterialId, materialSpec } from '../materials/ids'
import { getMaterial } from '../materials/library'
import { Engine } from '../render/engine'
import { exposureFromEv100 } from '../render/exposure'
import { QUALITY } from '../render/quality'
import type { CheckItem, CheckReport } from './index'
import {
  BENCH_FOV,
  CELL_H,
  CELL_W,
  benchFrame,
  cameraTarget,
  cellCenter,
  labelsVisible,
  pageCaption,
  parseBenchParams,
  selectIds,
  viewSize,
} from './materialsLayout'
import { LightRig } from './materialsLight'
import { BENCH_EV, SHEET_EARTH, SHEET_SUN, type Vec3, lampHeightFor } from './materialsPhotometry'
import { Overlay, buildCell, cellPixels, sharedGeometry } from './materialsSamples'
import { buildNumericSet, cardMaterial, runNumeric, step } from './materialsStages'

function normalised(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2])
  return [v[0] / l, v[1] / l, v[2] / l]
}

export async function runMaterials(canvas: HTMLCanvasElement, state: UrlState): Promise<CheckReport> {
  const t0 = performance.now()
  const params = parseBenchParams(window.location.search)
  const width = state.w ?? 960
  const height = state.h ?? 540
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  const engine = await Engine.create({ canvas, backend: state.backend, depth: state.depth, quality: QUALITY[state.q], studio: true })
  engine.setSize(width, height, 1)
  const { scene, camera } = engine
  scene.background = new Color(0, 0, 0)
  camera.fov = BENCH_FOV
  camera.updateProjectionMatrix()
  // Свет и окружение заводятся до первого кадра: позже их смена пересобирает все материалы.
  const rig = new LightRig(engine)

  const ids: MaterialId[] = selectIds(MATERIAL_IDS, params.set)
  if (ids.length === 0) throw new Error(`Стенд материалов: по set=${params.set.join(',')} ничего не найдено`)
  const shared = sharedGeometry()

  const items: CheckItem[] = []
  if (params.items) {
    const set = buildNumericSet(ids, shared.swatch, width / height)
    scene.add(set.group)
    items.push(...(await runNumeric(engine, rig, set, ids)))
    set.group.visible = false
  }

  // Кадр для глаза.
  const aspect = width / height
  const frame = benchFrame(ids.length, params.dist, aspect, params.page)
  const cells = new Group()
  scene.add(cells)
  ids.slice(frame.first, frame.first + frame.count).forEach((id, slot) => {
    const cell = buildCell(id, materialSpec(id), getMaterial(id), shared)
    const [x, y] = cellCenter(frame, slot)
    cell.position.set(x, y, 0)
    cells.add(cell)
  })
  const [tx, ty] = cameraTarget(frame, params.part)
  const view = viewSize(params.dist, aspect)

  const backdrop = new Mesh(new PlaneGeometry(1, 1), cardMaterial())
  backdrop.scale.set(view.w * 1.6 + 2, view.h * 1.6 + 2, 1)
  backdrop.position.set(tx, ty, -0.33)
  scene.add(backdrop)

  const ev = params.ev ?? BENCH_EV[params.light]
  const blockWidth = frame.mode === 'cells' ? frame.usedCols * CELL_W : CELL_W
  rig.light(params.light, exposureFromEv100(ev), {
    sun: normalised(params.sun ?? SHEET_SUN),
    earth: normalised(params.earth ?? SHEET_EARTH),
    lamp: [tx, ty, lampHeightFor(blockWidth)],
  })
  camera.position.set(tx, ty, params.dist)
  camera.up.set(0, 1, 0)
  camera.lookAt(tx, ty, 0)
  camera.updateMatrixWorld(true)
  await step(engine)
  await step(engine)

  // Подписи поверх кадра: страницу и камеру видно на снимке.
  const overlay = new Overlay()
  overlay.header(pageCaption(params, frame, ids.length, ev))
  const pixels = cellPixels(view.w, width)
  if (frame.mode === 'cells') {
    overlay.footer('в клетке: плоский образец и шар (сверху), полоса со складками и панель с зазорами (снизу); серая подложка 0,18')
    if (labelsVisible(params.labels, pixels.w)) {
      ids.slice(frame.first, frame.first + frame.count).forEach((id, slot) => {
        const [x, y] = cellCenter(frame, slot)
        const p = new Vector3(x - CELL_W / 2, y + CELL_H / 2, 0).project(camera)
        overlay.label(((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height, pixels.w, id, pixels.w >= 150 ? materialSpec(id).ru : null)
      })
    }
  } else {
    const id = ids[frame.first]!
    overlay.label(6, 40, 360, id, materialSpec(id).ru)
  }

  items.push({
    name: 'sheet.pages',
    about: `страниц на этом расстоянии: ${frame.pages} (стр. ${frame.page + 1}), материалов в каталоге выборки ${ids.length}, в кадре ${frame.count}`,
    expected: frame.pages,
    measured: frame.pages,
    tolerance: 0,
    relative: false,
    pass: true,
    informational: true,
  })

  return {
    check: 'materials',
    backend: engine.backend,
    depthMode: engine.depthMode,
    width: engine.sceneBufferSize.width,
    height: engine.sceneBufferSize.height,
    items,
    pass: items.every((i) => i.pass || i.informational === true),
    ms: Math.round(performance.now() - t0),
  }
}
