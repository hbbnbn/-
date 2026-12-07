/**
 * ВРЕМЕННЫЙ габаритный макет станции для этапа M0.
 *
 * Назначение: проверить масштаб, системы координат, тени и экспозицию до появления настоящей модели.
 * Размеры здесь предварительные (общеизвестные округлённые значения) и заменяются таблицей досье 01;
 * макет не является источником каких-либо чисел.
 *
 * Система координат — связанная SF: X от плоскости переднего стыковочного узла к корме,
 * Y на «верхнюю» солнечную батарею, азимут от +Y к +Z.
 */

import { Group, Matrix4, Mesh, MeshStandardMaterial } from 'three'
import { MeshBuilder, lathe, outline, roundedBox, toBufferGeometry, type Lod } from '../../kit'

/** Предварительные размеры, м. */
export const MOCKUP = {
  dockingRadius: 0.675,
  transferRadius: 1.0,
  smallRadius: 1.45,
  largeRadius: 2.075,
  /** Координаты X характерных сечений. */
  x: {
    frontPlane: 0,
    transferStart: 0.45,
    transferEnd: 3.0,
    smallStart: 3.4,
    smallEnd: 6.9,
    largeStart: 8.1,
    largeEnd: 13.8,
    aftPlane: 14.4,
  },
  /** Ось поворота солнечных батарей. */
  arrayX: 5.3,
  arrayLength: 6.9,
  arrayWidth: 2.9,
} as const

export function buildStationMockup(lod: Lod = 1): Group {
  const d = MOCKUP
  const hull = new MeshBuilder()
  lathe(
    hull,
    outline(
      [
        { x: d.x.frontPlane, y: 0 },
        { x: d.x.frontPlane, y: d.dockingRadius, fillet: 0.02 },
        { x: d.x.transferStart, y: d.dockingRadius },
        { x: d.x.transferStart + 0.35, y: d.transferRadius, fillet: 0.05 },
        { x: d.x.transferEnd, y: d.transferRadius, fillet: 0.05 },
        { x: d.x.smallStart, y: d.smallRadius, fillet: 0.05 },
        { x: d.x.smallEnd, y: d.smallRadius, fillet: 0.08 },
        { x: d.x.largeStart, y: d.largeRadius, fillet: 0.08 },
        { x: d.x.largeEnd, y: d.largeRadius, fillet: 0.05 },
        { x: d.x.largeEnd + 0.15, y: d.dockingRadius + 0.2 },
        { x: d.x.aftPlane - 0.3, y: d.dockingRadius },
        { x: d.x.aftPlane, y: d.dockingRadius, fillet: 0.02 },
        { x: d.x.aftPlane, y: 0 },
      ],
      { lod },
    ),
    { lod },
  )

  // Три панели: «верхняя» на азимуте 0° и две боковые на 90° и 270°.
  const arrays = new MeshBuilder()
  for (const azimuthDeg of [0, 90, 270]) {
    const m = new Matrix4()
      .makeRotationX((azimuthDeg * Math.PI) / 180)
      .multiply(new Matrix4().makeTranslation(d.arrayX, d.smallRadius + 0.25 + d.arrayLength / 2, 0))
    arrays.withTransform(m, () => {
      roundedBox(arrays, { size: [d.arrayWidth, d.arrayLength, 0.03], radius: 0.005, lod })
    })
  }

  const group = new Group()
  group.name = 'salyut7.mockup'

  const hullMesh = new Mesh(
    toBufferGeometry(hull.build()),
    new MeshStandardMaterial({ color: 0xb9b6ad, roughness: 0.75, metalness: 0.0 }),
  )
  hullMesh.name = 'salyut7.mockup.hull'
  hullMesh.castShadow = true
  hullMesh.receiveShadow = true

  const arrayMesh = new Mesh(
    toBufferGeometry(arrays.build()),
    new MeshStandardMaterial({ color: 0x14203a, roughness: 0.25, metalness: 0.1 }),
  )
  arrayMesh.name = 'salyut7.mockup.arrays'
  arrayMesh.castShadow = true
  arrayMesh.receiveShadow = true

  group.add(hullMesh, arrayMesh)
  return group
}
