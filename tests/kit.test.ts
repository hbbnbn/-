import { Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  MeshBuilder,
  analyzeMesh,
  arcSegments,
  buildMesh,
  circleProfile,
  circleSegments,
  cylinder,
  filletPath,
  hollowCylinder,
  lathe,
  meshBounds,
  outline,
  prism,
  profilePoints,
  rectProfile,
  roundedBox,
  sphere,
  sweep,
  toBufferGeometry,
  torus,
} from '../src/kit'

/** Площадь многоугольника, которым замкнутый контур приближает сечение (вершины лежат на кривой, поэтому она чуть меньше точной). */
function polygonArea(profile: ReturnType<typeof circleProfile>): number {
  const pts = profilePoints(profile)
  let twice = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!
    const b = pts[(i + 1) % pts.length]!
    twice += a.x * b.y - b.x * a.y
  }
  return Math.abs(twice) / 2
}

/** Замкнутая, правильно ориентированная сетка без брака. */
function expectSolid(mesh: ReturnType<typeof buildMesh>) {
  const report = analyzeMesh(mesh)
  expect(report.flippedTriangles).toBe(0)
  expect(report.openEdges).toBe(0)
  expect(report.nonManifoldEdges).toBe(0)
  expect(report.maxNormalLengthError).toBeLessThan(1e-5)
  expect(report.volume).toBeGreaterThan(0)
  return report
}

describe('разбиение', () => {
  it('число сегментов следует из стрелки прогиба', () => {
    const hull = circleSegments(2.075, 0)
    expect(hull % 4).toBe(0)
    expect(hull).toBeGreaterThan(200)
    expect(hull).toBeLessThan(260)
    expect(circleSegments(2.075, 3)).toBeLessThan(32)
    const bolt = circleSegments(0.004, 0)
    expect(bolt).toBeGreaterThanOrEqual(6)
    expect(bolt).toBeLessThanOrEqual(16)
    expect(arcSegments(1, 0, 0)).toBe(1)
    // Фактическая стрелка не превышает допуск.
    const n = arcSegments(0.5, Math.PI, 1)
    const sagitta = 0.5 * (1 - Math.cos(Math.PI / n / 2))
    expect(sagitta).toBeLessThanOrEqual(0.001 + 1e-12)
  })
})

describe('контур', () => {
  it('острый угол разрывает полосу, нормали смотрят влево', () => {
    const p = outline([
      { x: 0, y: 1 },
      { x: 2, y: 1 },
      { x: 2, y: 3 },
    ])
    expect(p.strips.length).toBe(2)
    expect(p.strips[0]![0]!.nx).toBeCloseTo(0, 12)
    expect(p.strips[0]![0]!.ny).toBeCloseTo(1, 12)
    expect(p.strips[1]![0]!.nx).toBeCloseTo(-1, 12)
    expect(p.length).toBeCloseTo(4, 12)
    expect(p.strips[1]![1]!.s).toBeCloseTo(4, 12)
  })

  it('скругление даёт одну гладкую полосу правильной длины', () => {
    const r = 0.1
    const p = outline(
      [
        { x: 0, y: 0 },
        { x: 1, y: 0, fillet: r },
        { x: 1, y: 1 },
      ],
      { lod: 0 },
    )
    expect(p.strips.length).toBe(1)
    expect(p.length).toBeCloseTo(2 - 2 * r + (Math.PI / 2) * r, 3)
    // Точки дуги лежат на окружности с центром (1 − r, r).
    for (const pt of profilePoints(p)) {
      if (pt.x > 1 - r + 1e-9 && pt.y < r - 1e-9) {
        expect(Math.hypot(pt.x - (1 - r), pt.y - r)).toBeCloseTo(r, 9)
      }
      expect(Math.hypot(pt.nx, pt.ny)).toBeCloseTo(1, 12)
    }
  })

  it('слишком большое скругление отвергается', () => {
    expect(() =>
      outline([
        { x: 0, y: 0 },
        { x: 0.1, y: 0, fillet: 0.5 },
        { x: 0.1, y: 0.1 },
      ]),
    ).toThrow()
  })

  it('замкнутые сечения имеют нормали наружу', () => {
    for (const profile of [rectProfile(0.4, 0.2, 0.03), rectProfile(0.4, 0.2), circleProfile(0.25)]) {
      expect(profile.closed).toBe(true)
      for (const pt of profilePoints(profile)) expect(pt.x * pt.nx + pt.y * pt.ny).toBeGreaterThan(0)
    }
    expect(rectProfile(0.4, 0.2).strips.length).toBe(4)
    expect(rectProfile(0.4, 0.2, 0.03).strips.length).toBe(1)
    expect(rectProfile(0.4, 0.2, 0.03).length).toBeCloseTo(2 * (0.4 + 0.2) - 8 * 0.03 + 2 * Math.PI * 0.03, 2)
  })

  it('дуга по выпуклости: полуокружность', () => {
    const p = outline([
      { x: -1, y: 0, bulge: -1 },
      { x: 1, y: 0 },
    ])
    for (const pt of profilePoints(p)) {
      expect(Math.hypot(pt.x, pt.y)).toBeCloseTo(1, 9)
      expect(pt.y).toBeGreaterThanOrEqual(-1e-9)
      expect(pt.nx * pt.x + pt.ny * pt.y).toBeCloseTo(1, 9)
    }
    expect(p.length).toBeCloseTo(Math.PI, 3)
  })
})

describe('тела вращения', () => {
  it('цилиндр: объём, площадь, замкнутость', () => {
    const mesh = buildMesh((b) => cylinder(b, { radius: 0.5, length: 2, lod: 0 }))
    const report = expectSolid(mesh)
    // Вписанный многоугольник: объём меньше точного на доли процента (допуск стрелки 0,2 мм).
    expect(report.volume / (Math.PI * 0.25 * 2)).toBeCloseTo(1, 2)
    expect(report.area / (2 * Math.PI * 0.5 * 2 + 2 * Math.PI * 0.25)).toBeCloseTo(1, 2)
    const bounds = meshBounds(mesh)
    expect(bounds.min.x).toBeCloseTo(0, 9)
    expect(bounds.max.x).toBeCloseTo(2, 9)
    expect(bounds.max.y).toBeCloseTo(0.5, 6)
  })

  it('цилиндр со скруглёнными кромками остаётся замкнутым и чуть меньше по объёму', () => {
    const sharp = analyzeMesh(buildMesh((b) => cylinder(b, { radius: 0.05, length: 0.2 })))
    const beveled = expectSolid(buildMesh((b) => cylinder(b, { radius: 0.05, length: 0.2, bevel: 0.005 })))
    expect(beveled.volume).toBeLessThan(sharp.volume)
    expect(beveled.volume / sharp.volume).toBeGreaterThan(0.97)
  })

  it('сфера, тор, полый цилиндр', () => {
    const s = expectSolid(buildMesh((b) => sphere(b, 1.1, 0)))
    expect(s.volume / ((4 / 3) * Math.PI * 1.1 ** 3)).toBeCloseTo(1, 2)
    const t = expectSolid(buildMesh((b) => torus(b, 1, 0.1, 0)))
    expect(t.volume / (2 * Math.PI ** 2 * 1 * 0.01)).toBeCloseTo(1, 2)
    const h = expectSolid(buildMesh((b) => hollowCylinder(b, { outerRadius: 1, innerRadius: 0.9, length: 0.5 })))
    expect(h.volume / (Math.PI * (1 - 0.81) * 0.5)).toBeCloseTo(1, 2)
  })

  it('азимут отсчитывается от +Y к +Z', () => {
    const profile = outline([
      { x: 0, y: 2 },
      { x: 1, y: 2 },
    ])
    const mesh = buildMesh((b) => lathe(b, profile, { startAngle: Math.PI / 2, endAngle: Math.PI, segments: 4 }))
    // Первая вершина — на азимуте 90°: (x, 0, r).
    expect(mesh.positions[0]).toBeCloseTo(0, 9)
    expect(mesh.positions[1]).toBeCloseTo(0, 6)
    expect(mesh.positions[2]).toBeCloseTo(2, 6)
    // Нормаль наружу.
    expect(mesh.normals[2]).toBeCloseTo(1, 6)
    expect(analyzeMesh(mesh).flippedTriangles).toBe(0)
  })

  it('уровень детализации уменьшает число треугольников', () => {
    const counts = ([0, 1, 2, 3] as const).map(
      (lod) => buildMesh((b) => cylinder(b, { radius: 2.075, length: 3, lod, bevel: 0.01 })).indices.length / 3,
    )
    expect(counts[0]!).toBeGreaterThan(counts[1]!)
    expect(counts[1]!).toBeGreaterThan(counts[2]!)
    expect(counts[2]!).toBeGreaterThan(counts[3]!)
  })
})

describe('вытягивание вдоль пути', () => {
  it('прямой стержень с торцами', () => {
    const profile = circleProfile(0.02, 0)
    const mesh = buildMesh((b) =>
      sweep(b, [new Vector3(0, 0, 0), new Vector3(0, 0, 1.5)], profile, { capStart: true, capEnd: true }),
    )
    const report = expectSolid(mesh)
    expect(report.volume / (polygonArea(profile) * 1.5)).toBeCloseTo(1, 5)
    // Многоугольник сечения отличается от круга не больше, чем позволяет допуск стрелки.
    expect(polygonArea(profile) / (Math.PI * 0.02 ** 2)).toBeGreaterThan(0.98)
  })

  it('излом под прямым углом: сечение сохраняется, объём равен площади на длину оси', () => {
    const path = [new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(1, 1, 0)]
    const mesh = buildMesh((b) => sweep(b, path, rectProfile(0.04, 0.02), { capStart: true, capEnd: true }))
    const report = expectSolid(mesh)
    expect(report.volume / (0.04 * 0.02 * 2)).toBeCloseTo(1, 5)
  })

  it('скругление пути', () => {
    const path = filletPath([new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(1, 1, 0)], 0.2, 0)
    expect(path.length).toBeGreaterThan(6)
    // Все точки дуги на расстоянии радиуса от центра (0.8, 0.2).
    for (const p of path.slice(1, -1)) expect(Math.hypot(p.x - 0.8, p.y - 0.2)).toBeCloseTo(0.2, 9)
    const profile = circleProfile(0.011, 0)
    const mesh = buildMesh((b) => sweep(b, path, profile, { capStart: true, capEnd: true }))
    const report = expectSolid(mesh)
    const length = 2 - 0.4 + (Math.PI / 2) * 0.2
    expect(report.volume / (polygonArea(profile) * length)).toBeCloseTo(1, 2)
  })

  it('замкнутый путь даёт тор без швов', () => {
    const ring: Vector3[] = []
    for (let i = 0; i < 96; i++) ring.push(new Vector3(Math.cos((i / 96) * 6.283185307179586), Math.sin((i / 96) * 6.283185307179586), 0))
    const profile = circleProfile(0.05, 1)
    const mesh = buildMesh((b) => sweep(b, ring, profile, { closedPath: true }))
    const report = expectSolid(mesh)
    // Объём тора: площадь сечения на длину осевой окружности (теорема Паппа — Гульдина).
    expect(report.volume / (polygonArea(profile) * 2 * Math.PI)).toBeCloseTo(1, 2)
  })

  it('ориентация сечения задаётся подсказкой', () => {
    const mesh = buildMesh((b) =>
      sweep(b, [new Vector3(0, 0, 0), new Vector3(2, 0, 0)], rectProfile(0.3, 0.1), { up: new Vector3(0, 0, 1) }),
    )
    const bounds = meshBounds(mesh)
    // Ось y сечения (высота 0,1) легла на подсказку — ось Z мира.
    expect(bounds.size.z).toBeCloseTo(0.1, 6)
    expect(bounds.size.y).toBeCloseTo(0.3, 6)
  })
})

describe('коробки и призмы', () => {
  it('коробка с острыми рёбрами', () => {
    const mesh = buildMesh((b) => roundedBox(b, { size: [0.4, 0.2, 0.1] }))
    const report = expectSolid(mesh)
    expect(report.triangleCount).toBe(12)
    expect(report.volume).toBeCloseTo(0.4 * 0.2 * 0.1, 9)
  })

  it('скруглённая коробка: габариты и объём по формуле', () => {
    const size = [0.4, 0.2, 0.1] as const
    const r = 0.02
    const mesh = buildMesh((b) => roundedBox(b, { size, radius: r, lod: 0 }))
    const report = expectSolid(mesh)
    const bounds = meshBounds(mesh)
    expect(bounds.size.x).toBeCloseTo(size[0], 6)
    expect(bounds.size.y).toBeCloseTo(size[1], 6)
    expect(bounds.size.z).toBeCloseTo(size[2], 6)
    const a = size[0] - 2 * r
    const b2 = size[1] - 2 * r
    const c = size[2] - 2 * r
    const expected = a * b2 * c + 2 * r * (a * b2 + b2 * c + c * a) + Math.PI * r * r * (a + b2 + c) + (4 / 3) * Math.PI * r ** 3
    expect(report.volume / expected).toBeCloseTo(1, 2)
  })

  it('призма с отверстием', () => {
    const mesh = buildMesh((b) =>
      prism(
        b,
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        {
          depth: 0.1,
          holes: [
            [
              [0.25, 0.25],
              [0.75, 0.25],
              [0.75, 0.75],
              [0.25, 0.75],
            ],
          ],
        },
      ),
    )
    const report = expectSolid(mesh)
    expect(report.volume).toBeCloseTo((1 - 0.25) * 0.1, 6)
  })
})

describe('построитель сетки', () => {
  it('зеркальное преобразование сохраняет ориентацию наружу', () => {
    const mirror = new Matrix4().makeScale(1, -1, 1)
    const mesh = buildMesh((b) => b.withTransform(mirror, () => roundedBox(b, { size: [0.3, 0.2, 0.1], radius: 0.01 })))
    expectSolid(mesh)
  })

  it('вложенные преобразования и добавление готовой сетки', () => {
    const unit = buildMesh((b) => roundedBox(b, { size: [1, 1, 1] }))
    const b = new MeshBuilder()
    b.withTransform(new Matrix4().makeTranslation(10, 0, 0), () => {
      b.append(unit, new Matrix4().makeScale(2, 1, 1))
    })
    const bounds = meshBounds(b.build())
    expect(bounds.min.x).toBeCloseTo(9, 9)
    expect(bounds.max.x).toBeCloseTo(11, 9)
    expect(bounds.size.y).toBeCloseTo(1, 9)
  })

  it('переход к геометрии three.js', () => {
    const mesh = buildMesh((b) => cylinder(b, { radius: 0.1, length: 0.3, lod: 2 }))
    const geometry = toBufferGeometry(mesh)
    expect(geometry.getAttribute('position').count).toBe(mesh.positions.length / 3)
    expect(geometry.getIndex()!.count).toBe(mesh.indices.length)
    expect(geometry.boundingSphere!.radius).toBeGreaterThan(0.1)
  })
})
