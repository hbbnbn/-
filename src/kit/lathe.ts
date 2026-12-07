/**
 * Тело вращения вокруг оси X.
 *
 * Образующая задаётся контуром в координатах (x — вдоль оси, y — расстояние от оси).
 * Азимут отсчитывается от +Y к +Z, как в связанной системе станции: точка на азимуте φ
 * и радиусе r имеет координаты (x, r·cos φ, r·sin φ).
 */
import type { MeshBuilder } from './mesh'
import type { Profile } from './profile'
import { type Lod, circleSegments } from './tess'

/** Параметры lathe(). */
export interface LatheOptions {
  /** Уровень детализации 0–3 (по умолчанию 0): из него берутся допуск прогиба дуг и число сегментов (tess.ts). */
  lod?: Lod
  /** Число сегментов по окружности; по умолчанию выводится из наибольшего радиуса и уровня детализации. */
  segments?: number
  /** Начальный азимут, рад, от +Y к +Z (по умолчанию 0; вместе с endAngle — полный оборот). */
  startAngle?: number
  /** Конечный азимут, рад (по умолчанию startAngle + 2π). */
  endAngle?: number
  /** Радиус, по которому считается окружная координата развёртки. По умолчанию — местный радиус. */
  uvRadius?: number
}

/** Тело вращения: образующая profile (x — вдоль оси X, y — радиус) поворачивается вокруг оси X от +Y к +Z. Развёртка: u — длина дуги по окружности (на радиусе uvRadius), v — длина дуги образующей, м. */
export function lathe(builder: MeshBuilder, profile: Profile, options: LatheOptions = {}): void {
  const lod = options.lod ?? 0
  const start = options.startAngle ?? 0
  const end = options.endAngle ?? Math.PI * 2
  const span = end - start

  let maxRadius = 0
  for (const strip of profile.strips) for (const p of strip) maxRadius = Math.max(maxRadius, Math.abs(p.y))
  const full = circleSegments(maxRadius, lod)
  const segments = options.segments ?? Math.max(1, Math.ceil((full * Math.abs(span)) / (Math.PI * 2)))

  const cos = new Float64Array(segments + 1)
  const sin = new Float64Array(segments + 1)
  for (let j = 0; j <= segments; j++) {
    const a = start + (span * j) / segments
    cos[j] = Math.cos(a)
    sin[j] = Math.sin(a)
  }
  const poleEps = 1e-9

  for (const strip of profile.strips) {
    const rows: number[] = []
    for (const p of strip) {
      rows.push(builder.vertexCount)
      for (let j = 0; j <= segments; j++) {
        const theta = start + (span * j) / segments
        const u = theta * (options.uvRadius ?? p.y)
        builder.vertex(p.x, p.y * cos[j]!, p.y * sin[j]!, p.nx, p.ny * cos[j]!, p.ny * sin[j]!, u, p.s)
      }
    }
    for (let i = 0; i < strip.length - 1; i++) {
      const r0 = Math.abs(strip[i]!.y)
      const r1 = Math.abs(strip[i + 1]!.y)
      const row0 = rows[i]!
      const row1 = rows[i + 1]!
      for (let j = 0; j < segments; j++) {
        // Вырожденные у полюса треугольники пропускаются.
        if (r0 > poleEps) builder.tri(row0 + j, row0 + j + 1, row1 + j)
        if (r1 > poleEps) builder.tri(row0 + j + 1, row1 + j + 1, row1 + j)
      }
    }
  }
}
