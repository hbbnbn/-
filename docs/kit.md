# Набор процедурного моделирования

Справочник по генераторам геометрии `src/kit/`, из которых собираются детали аппаратов, и по каталогу
мелкой фурнитуры `src/craft/hardware.ts`. Все возможности набора можно посмотреть на витрине —
служебном аппарате `kitdemo` (`src/craft/demo/`, раздел 7).

Генератор — чистая функция. Он пишет треугольники в построитель `MeshBuilder` и, если нужно,
возвращает места для соседних деталей: кадры отверстий, отрезки захвата, узлы фермы. Генератор не
обращается к DOM, не хранит состояния между вызовами и одинаково работает в браузере, в фоновом
потоке и в Node (в тестах размеров).

Импорт — из `src/kit` (`index.ts` выдаёт все модули набора, кроме внутренних `check.ts` и `loop.ts`)
или из отдельного модуля; каталог и расстановка фурнитуры — из `src/craft/hardware.ts`:

```ts
import { bentPlate, plate, tube } from '../../kit'
import { HW, boltRing, placeStack } from '../hardware'
```

Содержание:

1. [Устройство набора](#1-устройство-набора)
2. [Соглашения](#2-соглашения)
3. [Генераторы](#3-генераторы)
4. [Что чем делать](#4-что-чем-делать)
5. [Фурнитура: ключи прототипов](#5-фурнитура-ключи-прототипов)
6. [Как добавить прототип](#6-как-добавить-прототип)
7. [Как посмотреть и снять деталь](#7-как-посмотреть-и-снять-деталь)
8. [Известные ограничения](#8-известные-ограничения)

## 1. Устройство набора

| Слой | Модули | Что дают |
|---|---|---|
| Основа | `tess.ts`, `mesh.ts`, `profile.ts`, `lathe.ts`, `sweep.ts`, `primitives.ts`, `toThree.ts` | допуски и число сегментов; построитель сетки и её проверка `analyzeMesh`; плоские контуры со скруглениями и дугами (образующие и сечения); тела вращения; протяжка сечения вдоль пути; простые тела; переход к `BufferGeometry` |
| Плоское | `contour.ts`, `plate.ts` | контуры в плане: прямоугольники, окружности, пазы, секторы, скругления, эквидистанты, окружности и сетки отверстий; плиты с отверстиями и карманами, фланцы, перфорированные полосы, вафельные панели, гнутые листовые детали, гофролист, профили проката |
| Оболочки | `shell.ts` | конусы, баллоны, рефлекторы, сопла; панели и гнутые листы по поверхности вращения; маты ЭВТИ |
| Пути | `path.ts` | длина и разбивка пути, кадры вдоль него, сплайны, провисающие кабели, винтовые линии; стержни, трубы с гибами, кабели, жгуты, витые шнуры, поручни, лестницы |
| Решётки | `lattice.ts` | балочные фермы, решётчатые мачты, пантографы |
| Обработка | `noise.ts`, `deform.ts` | детерминированный шум; площадь, объём, склейка вершин, пересчёт нормалей, смещение вдоль нормалей, измельчение, изгиб, сужение, закрутка |
| Фурнитура | `hardware.ts`, `src/craft/hardware.ts` | генераторы прототипов (одна сетка — один материал); каталог `HARDWARE` из 197 прототипов с ключами `HW`, регистрация, расстановка кольцом, сеткой, рядом, вдоль кромки и стопкой, сборки разъёмов и органов управления |

Деталь (`src/craft/part.ts`) пользуется набором в своём генераторе `build(out, ctx)`:

- `out.surface(material)` — построитель для материала; генераторы набора пишут в него;
- `out.instance(key, matrix)` — экземпляр прототипа из реестра (`src/craft/prototypes.ts`): болт,
  заклёпка, разъём; все экземпляры одного прототипа рисуются одним вызовом;
- `out.grab(segment)` — отрезок, за который берутся рукой (поручни, ручки);
- `ctx.lod` — уровень детализации, `ctx.detail(size)` — строить ли элемент такого размера,
  `ctx.rng(salt)` — генератор случайных чисел, засеянный идентификатором детали.

Всё, что деталь пишет, задаётся в системе узла, к которому она прикреплена.

```ts
// Идентификаторы условные.
const handrail1: PartDef = {
  id: 'salyut7.wsc.handrail1',
  name: { ru: 'Поручень', en: 'Handrail' },
  sources: [],
  confidence: 'C',
  fidelity: 'typical',
  mount: 'salyut7.hull',
  build(out, ctx) {
    const rail = handrail(out.surface('paint.white'), { points: [new Vector3(2, 1.45, 0), new Vector3(3, 1.45, 0)], lod: ctx.lod })
    for (const g of rail.grab) out.grab(g)
  },
}
```

## 2. Соглашения

### 2.1. Единицы

- Длины — в метрах, углы — в радианах: во всём `src/kit` и в функциях расстановки `src/craft/hardware.ts`.
- Типоразмеры фурнитуры записываются как в обозначениях: `'M6'`, разъём 22 (2РМ22), хомут под трубу
  12 мм, стяжка на жгут 16 мм, петля длиной 200 мм. Это константы `*_SIZES`, аргументы `HW.*(…)` и
  функций вида `pClampDims(12)`. Таблицы размеров (`METRIC`, `RIVETS`, результаты `*Dims()`), а также
  `dims`, `bounds` и `size` каталога заданы в метрах.
- Исключение за пределами набора: `polar()` и `surfaceFrame()` из `src/craft/place.ts` принимают азимут
  и поворот в градусах.

### 2.2. Системы координат

| Генераторы | Система |
|---|---|
| Тела вращения: `lathe`, `cylinder`, `hollowCylinder`, `torus`, `frustum`, `capsule`, `dish`, `nozzle`; поверхность у `revolvedPanel`, `blanketPanel`, `bentPlate`, `unrolledToWorld` | ось — X; азимут φ отсчитывается от +Y к +Z, точка поверхности — (x, r·cos φ, r·sin φ). Так устроена и связанная система аппарата (`src/craft/place.ts`), поэтому панели, листы и маты строятся сразу в системе отсека. `sphere` — центр в начале координат, полюса на оси X; `dish` — вершина в начале координат, раскрыв смотрит в +X |
| Плиты: `plate`, `flange`, `perforatedStrip`, `ribbedPanel`, `bentSheet`, `corrugatedSheet` | плоскость XZ, толщина — вдоль +Y (y от 0 до thickness). Точка контура (x, y) ложится в (x, ·, −y), поэтому контур, обходимый против часовой стрелки, виден так же и сверху, с +Y. Ось фланца — Y |
| `bracketL` | полка A лежит «на столе» вдоль +X (наружная сторона — y = 0, свободный край — x = 0), полка B поднимается у x = legA; ширина — вдоль Z |
| Контуры (`contour.ts`) | точки [x, y], центр фигуры — в начале координат, обход против часовой стрелки; на место контур ставят `translateContour` и `rotateContour`. Углы — от +X к +Y |
| Образующие и сечения: `outline`, `circleProfile`, `rectProfile`, `angleProfile` … `rectTubeProfile` | плоскость (x, y); у образующей тела вращения x — вдоль оси, y — радиус. `extrude` переводит точку сечения (x, y) в (·, y, −x) и тянет сечение вдоль +X; `sweep` кладёт оси сечения (x, y) на орты (U, V) так, что U × V — направление пути |
| `prism` | контур в плоскости XY, выдавленный вдоль +Z |
| Развёртка листа: `bentPlate`, `unrolledToWorld`, `unrolledPoint`, `surfaceToUnrolled` | x — вдоль оси (xStart образующей плюс длина её дуги), y — по дуге (на цилиндре y = R·φ). Матрица `unrolledToWorld(x, y, surface, h)`: начало — в точке листа на высоте h над поверхностью, +Y — по нормали наружу, +X — вдоль оси x листа, +Z — вдоль оси y листа |
| Пути: `strut`, `tube`, `cable`, `cableBundle`, `coiledCable`, `handrail`, `ladder`; кадры `framesAlong` | точки пути задаются в системе построителя. Кадр `framesAlong`: +X — по касательной, +Y — по `up` (или параллельно перенесённая нормаль), +Z = X × Y. `helix` — винтовая линия вокруг оси X от x = 0 |
| Фермы | `trussBeam` — вдоль +X от x = 0, нижние пояса на y = 0, z = ±width/2, верхние — на y = height; `latticeMast` — вдоль +Y, сечение центрировано на оси Y; `pantograph` — в плоскости XY |
| Прототипы фурнитуры | начало — на посадочной поверхности, +Y — наружу от неё, плоскость XZ — сама поверхность; азимут ψ — от +X к −Z (как у контуров плит). Исключения: прямой штуцер, уголок и тройник (`tubeUnion`, `tubeElbow`, `tubeTee`), стяжка и бандаж (`cableTie`, `lacingTie`) стоят на оси трубки или жгута, ось — вдоль X, как кадры `framesAlong`. Хомуты (`pClamp`, `saddleClamp`) стоят на поверхности под осью трубы, труба — вдоль X. Такую же систему на корпусе даёт `surfaceFrame()` из `src/craft/place.ts` |

**Координаты результатов.** Генераторы возвращают точки и кадры в координатах своих входных данных:
отрезки захвата и пятки поручня, ось жгута, `boltFrames` фланца, `holeFrames` уголка, центры
отверстий полосы, узлы фермы. Текущее преобразование построителя (`withTransform`) к ним не
применяется: если генератор вызван внутри `withTransform(m, …)`, результат нужно умножить на `m`
самому (пример — рецепт [поручня на корпусе](#поручень-с-отрезками-захвата)).

### 2.3. Обход и нормали

- Треугольники обходятся против часовой стрелки, если смотреть снаружи; нормали смотрят наружу
  (соглашение three.js). `withTransform` с зеркальной матрицей (отрицательный определитель) сам
  меняет обход.
- Тела замкнуты: у `analyzeMesh` нет открытых и неманифолдных рёбер, вывернутых и вырожденных
  треугольников. Это проверяют тесты на всех уровнях детализации. Открыты по замыслу: мат ЭВТИ
  (`blanketPanel` — односторонний лист, кромки уходят под поверхность на 0,5 мм), торцы, которые
  просили не закрывать (`capStart`/`capEnd: false`), канал полой трубы. Составные тела фурнитуры
  (головка и конец шпильки, бурт, перья шлица) — несколько замкнутых оболочек, вставленных друг
  в друга: скрытые внутренние грани дешевле булевых операций.
- Контуры плит и листов принимаются с любым обходом: наружный приводится к обходу против часовой
  стрелки, отверстия — по часовой. Повторяющиеся точки и точки на одной прямой отбрасываются.
  Вырожденный или самопересекающийся контур, отверстие, которое выходит за наружный контур или
  касается его либо другого отверстия, — ошибка.
- Образующие и сечения (`outline`): материал лежит справа по ходу, нормаль смотрит влево.
  Образующая, идущая в +x, даёт наружную поверхность; сплошное сечение обходится по часовой
  стрелке, канал сечения — против.

### 2.4. Развёртка

Развёртка (uv) — в метрах: единица развёртки — метр поверхности, поэтому текстуры материалов ложатся
в натуральном масштабе без подгонки под деталь. Направления осей:

| Генераторы | u | v |
|---|---|---|
| `lathe` и тела на нём: `cylinder`, `hollowCylinder`, `sphere`, `torus`, `frustum`, `capsule`, `dish`, `nozzle` | длина дуги по окружности (на радиусе `uvRadius`, по умолчанию на местном) | длина дуги образующей |
| `sweep`, `extrude`, `tube`, `cable`, `cableBundle`, `handrail`, `ladder` | длина по сечению (у круглого — угол × радиус) | длина вдоль пути |
| `plate` и плиты из `plate.ts`; `prism` | на гранях — координаты контура; на стенках — длина по контуру | на стенках — высота |
| `bentPlate` | развёрнутая координата x (вдоль оси) | развёрнутая координата y (по дуге) |
| `revolvedPanel`, `blanketPanel` | длина дуги образующей | окружная длина дуги (на местном радиусе или `uvRadius`) |
| Прототипы фурнитуры | местные развёртки граней | площадь развёртки — от 0,7 до 1,4 площади поверхности (проверяется тестом) |

У `lathe` ось u идёт по окружности, а у `revolvedPanel`, `blanketPanel` и `bentPlate` — вдоль
образующей (раздел 8).

### 2.5. Уровни детализации

- `Lod` — 0, 1, 2 или 3: 0 — крупный план, 3 — дальний. Каждый генератор принимает `lod` (в параметрах
  или отдельным аргументом, по умолчанию 0).
- Число отрезков дуг и окружностей выводится из допустимой стрелки прогиба `CHORD_TOLERANCE` —
  0,2; 1; 5 и 20 мм — функциями `arcSegments(radius, angle, lod)` и `circleSegments(radius, lod)`.
  Так болт и обечайка одинаково гладки на своём уровне. `circleSegments` больше восьми округляет до
  кратного четырём (точки на осях). Для фурнитуры — `roundSegments`: не меньше `HARDWARE_MIN_SEGMENTS`
  (12, 8, 8, 8) и кратно четырём.
- Мелочь, которую деталь строит в свою сетку, пропускается на дальних уровнях: `ctx.detail(size)`
  истинно, если size не меньше `LOD_FEATURE_SIZE[lod]` — 0; 8 мм; 60 мм; 0,5 м (`src/craft/part.ts`).
- Экземпляры прототипов отсекаются сами: прототип, у которого характерный размер `size` (наибольший
  габарит) меньше `LOD_FEATURE_SIZE[lod]`, не рисуется (`src/craft/assembly.ts`). Ставить экземпляры
  можно на всех уровнях. `ctx.detail(hardwareSpec(key).size)` нужен, только если от видимости
  прототипа зависит сетка самой детали (кабель от вилки разъёма — в `src/craft/demo/hardware.ts`).
- Подробности по уровням у фурнитуры: 0 — настоящие фаски, скругления, шлицы, намёк на резьбу;
  1 — упрощённые фаски; 2 — простые призмы и цилиндры; 3 — то же грубее. У мата ЭВТИ складки ткани
  есть на уровнях 0–1, сборка вдоль швов — только на 0. Число треугольников с ростом уровня не растёт.

### 2.6. Детерминизм

- `Math.random`, `Date.now` и `console` в наборе, каталоге и витрине не используются. Вся случайность
  идёт из `Rng` (`src/core/random.ts`): деталь получает генератор `ctx.rng(salt)`, засеянный её
  идентификатором. Генераторы со случайностью принимают `rng` параметром (`blanketPanel`, расстановка
  с `spin: 'random'`), шум (`noise.ts`) — целое зерно `seed`.
- `blanketPanel` берёт из переданного генератора одно ответвление (`rng.fork('blanket')`), поэтому мат
  одинаков на всех уровнях детализации, а генератор детали продвигается ровно на одно число.
- Одинаковые параметры дают побайтно одинаковую сетку; тесты проверяют это повторной сборкой.
- Генераторы не меняют входные массивы и векторы.

### 2.7. Ошибки и имена параметров

- Неверный вход — исключение `Error` с сообщением по-русски, в котором названа величина и её
  значение: «Толщина плиты: нужно положительное число, получено -1», «Болтовые отверстия не
  помещаются между внутренним и наружным краем фланца». Вход молча не исправляется, кроме оговорённых
  в описании параметров случаев: радиус скругления уменьшается, если не помещается; радиус гиба трубы
  не бывает меньше 1,05 её радиуса.
- Общие имена параметров: `lod`; `thickness` — толщина; `bevel` — радиус скругления кромок; `offset` —
  зазор между поверхностью и нижней гранью; `radius`, `innerRadius`, `outerRadius`; `bendRadius` —
  радиус гиба; `creaseAngle` — угол излома, начиная с которого ребро жёсткое; `capStart`, `capEnd` —
  закрыть торцы; `closed` — путь или контур замкнут; `up` — ориентир поворота сечения или кадра;
  `segments` — явное число сегментов вместо допуска; `uvRadius` — радиус окружной координаты развёртки;
  `generatrix`, `azimuthStart`, `azimuthEnd`, `xStart`, `xEnd` — участок поверхности вращения.
  Исключения из основы набора — в разделе 8.

## 3. Генераторы

Таблицы перечисляют все функции и константы, которые выдаёт `src/kit/index.ts`, и каталог
`src/craft/hardware.ts`; типы параметров (`PlateOptions`, `TubeOptions` и другие) выдаются вместе
с функциями, у каждого поля — описание в коде. В сигнатурах `builder` — построитель `MeshBuilder`,
`out` — `PartOutput` детали. Назначение — первая фраза описания функции.

### Минимальные примеры

Тело вращения по образующей:

```ts
// Баллон: образующая (x — вдоль оси, y — радиус) идёт от оси к оси; материал справа по ходу.
const profile = outline([
  { x: 0, y: 0 },
  { x: 0, y: 0.12, fillet: 0.03 },
  { x: 0.6, y: 0.12, fillet: 0.03 },
  { x: 0.6, y: 0 },
])
lathe(out.surface('metal.aluminium'), profile, { lod: ctx.lod })
```

Плита с отверстиями и карманом, заклёпки по контуру:

```ts
// Крышка 300 × 200 × 8 мм: четыре отверстия у углов, карман-облегчение с верхней грани
// (карманы всегда со стороны y = thickness), по контуру — заклёпки с шагом не больше 30 мм.
const lod = ctx.lod
const t = 0.008
const contour = roundedRectContour(0.3, 0.2, 0.02, lod)
const hole = circleContour(0.0045, lod)
plate(out.surface('metal.aluminium'), {
  contour,
  holes: gridPoints(2, 2, 0.24, 0.14).map(([x, y]) => translateContour(hole, x, y)),
  pockets: [{ contour: roundedRectContour(0.2, 0.12, 0.01, lod), depth: 0.004, floorRadius: 0.002 }],
  thickness: t,
  lod,
})
// Точка контура (x, y) лежит в пространстве в (x, ·, −y); у контура против часовой стрелки inset — внутрь.
const edge = contour.map(([x, y]) => new Vector3(x, t, -y))
alongEdge(out, HW.domeRivet(3), edge, { pitch: 0.03, inset: 0.009, closed: true })
```

Остальные примеры — рецепты в разделе 4; все они собраны на витрине в группе `demo.recipes`.

### `tess.ts` — допуски и число сегментов

| Имя | Сигнатура | Назначение |
|---|---|---|
| `CHORD_TOLERANCE` | `CHORD_TOLERANCE: readonly [number, number, number, number] = [0.0002, 0.001, 0.005, 0.02]` | Допустимая стрелка прогиба по уровням детализации, м. |
| `chordTolerance` | `chordTolerance(lod: Lod): number` | Допустимая стрелка прогиба для уровня lod, м. |
| `arcSegments` | `arcSegments(radius: number, angle: number, lod: Lod, min = 1, max = 512): number` | Число отрезков для дуги радиуса radius и углового размера angle (рад). |
| `circleSegments` | `circleSegments(radius: number, lod: Lod, min = 6, max = 512): number` | Число отрезков для полной окружности. |

### `mesh.ts` — сетка и построитель

| Имя | Сигнатура | Назначение |
|---|---|---|
| `MeshBuilder` | `class MeshBuilder` | Построитель сетки: вершины с нормалями и развёрткой, треугольники и четырёхугольники, вложенные преобразования withTransform (зеркальное преобразование само меняет обход), вставка готовых сеток. |
| `buildMesh` | `buildMesh(fn: (builder) => void): MeshData` | Построить сетку функцией, которая пишет в построитель. |
| `transformMesh` | `transformMesh(mesh: MeshData, m: Matrix4): MeshData` | Копия сетки, преобразованная матрицей m (нормали — обратной транспонированной). |
| `mergeMeshes` | `mergeMeshes(meshes: readonly MeshData[]): MeshData` | Объединить сетки в одну. |
| `meshBounds` | `meshBounds(mesh: MeshData): Bounds` | Габарит сетки: наименьшая и наибольшая точки, размер и центр. |
| `analyzeMesh` | `analyzeMesh(mesh: MeshData, weldTolerance = 1e-6): MeshReport` | Проверка сетки: используется в тестах генераторов. |

### `profile.ts` — образующие и сечения

| Имя | Сигнатура | Назначение |
|---|---|---|
| `outline` | `outline(vertices: readonly OutlineVertex[], options: OutlineOptions = {}): Profile` | Построить контур из вершин со скруглениями и дугами. |
| `circleProfile` | `circleProfile(radius: number, lod: Lod = 0, segments?: number): Profile` | Окружность как сечение сплошного стержня (обход по часовой стрелке, нормали наружу). |
| `rectProfile` | `rectProfile(width: number, height: number, fillet = 0, lod: Lod = 0): Profile` | Прямоугольное сечение со скруглёнными углами (обход по часовой стрелке). |
| `profilePoints` | `profilePoints(profile: Profile): ProfilePoint[]` | Все точки контура подряд (для отладки и тестов). |

### `lathe.ts` — тела вращения

| Имя | Сигнатура | Назначение |
|---|---|---|
| `lathe` | `lathe(builder, profile: Profile, options: LatheOptions = {}): void` | Тело вращения: образующая profile (x — вдоль оси X, y — радиус) поворачивается вокруг оси X от +Y к +Z. |

### `sweep.ts` — протяжка сечения вдоль пути

| Имя | Сигнатура | Назначение |
|---|---|---|
| `filletPath` | `filletPath(points: readonly Vector3[], radius: number, lod: Lod = 0): Vector3[]` | Скруглить углы ломаной дугами заданного радиуса. |
| `sweep` | `sweep(builder, path: readonly Vector3[], profile: Profile, options: SweepOptions = {}): void` | Протянуть сечение profile вдоль ломаной path с переносом системы координат без кручения; закрыть торцы по capStart и capEnd. |

### `primitives.ts` — простые тела

| Имя | Сигнатура | Назначение |
|---|---|---|
| `cylinder` | `cylinder(builder, o: CylinderOptions): void` | Сплошной цилиндр вдоль оси X. |
| `hollowCylinder` | `hollowCylinder(builder, o: TubeOptions): void` | Полый цилиндр (втулка, кольцо, обечайка с толщиной) вдоль оси X. |
| `sphere` | `sphere(builder, radius: number, lod: Lod = 0): void` | Сфера с центром в начале координат (полюса на оси X). |
| `torus` | `torus(builder, majorRadius: number, minorRadius: number, lod: Lod = 0): void` | Тор вокруг оси X: majorRadius — расстояние от оси до центра трубки. |
| `roundedBox` | `roundedBox(builder, o: RoundedBoxOptions): void` | Коробка со скруглёнными рёбрами и углами. |
| `prism` | `prism(builder, contour: readonly (readonly [number, number])[], o: PrismOptions): void` | Призма: плоский контур в плоскости XY, выдавленный вдоль +Z. |

### `toThree.ts` — переход к three.js

| Имя | Сигнатура | Назначение |
|---|---|---|
| `toBufferGeometry` | `toBufferGeometry(mesh: MeshData): BufferGeometry` | Сетка набора → BufferGeometry three.js (позиции, нормали, развёртка, индексы; габариты посчитаны). |

### `contour.ts` — плоские контуры

| Имя | Сигнатура | Назначение |
|---|---|---|
| `rectContour` | `rectContour(width: number, height: number): Contour` | Прямоугольник с центром в начале координат (обход против часовой стрелки). |
| `roundedRectContour` | `roundedRectContour(width: number, height: number, radius: number, lod: Lod = 0): Contour` | Прямоугольник со скруглёнными углами; радиус уменьшается до половины меньшей стороны. |
| `circleContour` | `circleContour(radius: number, lod: Lod = 0, segments?: number): Contour` | Окружность с центром в начале координат; число отрезков — из допуска прогиба, если не задано. |
| `slotContour` | `slotContour(length: number, width: number, lod: Lod = 0): Contour` | Паз (продолговатое отверстие) вдоль X: полная длина length, ширина width, концы — полуокружности. |
| `ngonContour` | `ngonContour(sides: number, radius: number, phase = 0): Contour` | Правильный многоугольник: радиус описанной окружности, первая вершина на угле phase (рад). |
| `arcContour` | `arcContour(o: ArcContourOptions): Contour` | Кольцевой сектор или дуговой паз: облегчающие вырезы шпангоутов, регулировочные пазы. |
| `filletContour` | `filletContour(contour: ContourLike, radius: number, lod: Lod = 0): Contour` | Скруглить все углы многоугольника радиусом radius (и выпуклые, и вогнутые). |
| `translateContour` | `translateContour(contour: ContourLike, dx: number, dy: number): Contour` | Сдвинуть контур. |
| `rotateContour` | `rotateContour(contour: ContourLike, angle: number): Contour` | Повернуть контур вокруг начала координат на угол angle (рад, от +X к +Y). |
| `contourArea` | `contourArea(contour: ContourLike): number` | Площадь контура со знаком: положительна при обходе против часовой стрелки, м². |
| `offsetContour` | `offsetContour(contour: ContourLike, distance: number): Contour \| null` | Эквидистанта контура: каждая сторона сдвигается на distance наружу (отрицательное — внутрь), углы срезаются «на ус». |
| `boltCircle` | `boltCircle(count: number, radius: number, phase = 0): ContourPoint[]` | Точки на окружности: count отверстий под крепёж, первое — на угле phase (рад). |
| `gridPoints` | `gridPoints(nx: number, ny: number, dx: number, dy: number): ContourPoint[]` | Прямоугольная сетка nx × ny точек с шагами dx, dy, центрированная в начале координат (x меняется быстрее). |

### `plate.ts` — плиты, листовые детали, профили

| Имя | Сигнатура | Назначение |
|---|---|---|
| `plate` | `plate(builder, o: PlateOptions): void` | Плита: призма по контуру с отверстиями и карманами, все кромки скруглены. |
| `flange` | `flange(builder, o: FlangeOptions): FlangeResult` | Плоский кольцевой фланец с окружностью болтовых отверстий; ось — Y, лежит на y от 0 до thickness. |
| `perforatedStrip` | `perforatedStrip(builder, o: PerforatedStripOptions): PerforatedStripResult` | Полоса с рядом облегчающих отверстий по средней линии — как у советских кронштейнов и концевых балок солнечных батарей. |
| `ribbedPanel` | `ribbedPanel(builder, o: RibbedPanelOptions): void` | Вафельная (или изосеточная) панель: полотно с сеткой цельных рёбер с верхней стороны — фрезерованные карманы со скруглёнными углами и скруглением у основания рёбер, как у гермокорпусов и крышек. |
| `bentSheet` | `bentSheet(builder, o: BentSheetOptions): BentSheetResult` | Гнутая листовая деталь: прямоугольная развёртка с отверстиями, согнутая по линиям гибов с внутренним радиусом. |
| `bracketL` | `bracketL(builder, o: BracketLOptions): BracketLResult` | Гнутый уголок-кронштейн из листа: полка A лежит на столе вдоль +X (наружная сторона на y = 0, свободный край на x = 0), полка B поднимается у x = legA (при прямом угле её наружная сторона — плоскость x = legA). |
| `corrugatedSheet` | `corrugatedSheet(builder, o: CorrugatedSheetOptions): void` | Гофрированный лист с синусоидальным гофром: гребни идут вдоль X, волна — поперёк (вдоль Z). |
| `extrude` | `extrude(builder, profile: Profile, length: number, options: ExtrudeOptions = {}, x0 = 0): void` | Вытянуть сечение вдоль оси X от x = 0 до length. |
| `angleProfile` | `angleProfile(o: AngleProfileOptions): Profile` | Равнополочный или неравнополочный уголок: наружные грани — x = 0 и y = 0, полки до x = width и y = height. |
| `channelProfile` | `channelProfile(o: ChannelProfileOptions): Profile` | Швеллер: стенка у x = 0 (наружная грань), полки внизу и вверху вдоль +x, y от 0 до height. |
| `teeProfile` | `teeProfile(o: TeeProfileOptions): Profile` | Тавр: полка сверху (y от height − thickness до height), стенка по оси x = 0 вниз до y = 0. |
| `iBeamProfile` | `iBeamProfile(o: IBeamProfileOptions): Profile` | Двутавр, симметричный относительно x = 0, y от 0 до height. |
| `zProfile` | `zProfile(o: ZProfileOptions): Profile` | Зетовый профиль: стенка x от 0 до thickness, верхняя полка вдоль +x (до x = width), нижняя — вдоль −x (до x = thickness − width); y от 0 до height. |
| `hatProfile` | `hatProfile(o: HatProfileOptions): Profile` | Омега-профиль (шляпный стрингер) из гнутого листа: две отбортовки на y = 0 для крепления к обшивке, две стенки (наклонные, если ширина больше суммы верха и отбортовок) и верх короба. |
| `rectTubeProfile` | `rectTubeProfile(o: RectTubeProfileOptions): Profile` | Труба прямоугольного сечения, центрированная в начале координат: наружный контур по часовой стрелке и контур канала против неё. |
| `sectionArea` | `sectionArea(profile: Profile): number` | Площадь сечения (сумма площадей контуров с учётом отверстий), м². |

### `shell.ts` — оболочки вращения, гнутые листы, маты ЭВТИ

| Имя | Сигнатура | Назначение |
|---|---|---|
| `curveVertices` | `curveVertices(fn: (t: number) => readonly [number, number], t0: number, t1: number, options: CurveOptions = {}): OutlineVertex[]` | Точки плоской кривой fn(t), t ∈ [t0, t1], как вершины для outline() и далее lathe(): оживальные носки, сферические днища, профили сопел. |
| `frustum` | `frustum(builder, o: FrustumOptions): void` | Усечённый конус (или конус, или цилиндр) вдоль оси X. |
| `capsule` | `capsule(builder, o: CapsuleOptions): void` | Цилиндр с полусферическими днищами вдоль оси X — баллон, бак. |
| `dish` | `dish(builder, o: DishOptions): void` | Параболический рефлектор — замкнутое тело: вогнутая рабочая поверхность x = r²/(4f) смотрит в +X, вершина в начале координат; тыльная поверхность смещена от рабочей на толщину по нормали (в сторону −X); кромка раскрыва перпендикулярна поверхности и скруглена. |
| `nozzle` | `nozzle(builder, o: NozzleOptions): void` | Колоколообразное сопло (приближение Рао): за горлом — дуга радиусом 0,382 радиуса горла до угла раскрытия, затем квадратичная кривая Безье к срезу с заданным углом выхода. |
| `revolvedPanel` | `revolvedPanel(builder, o: RevolvedPanelOptions): void` | Панель-плита, повторяющая поверхность вращения между двумя азимутами: радиатор, крышка, сегмент обтекателя. |
| `unrolledToWorld` | `unrolledToWorld(x: number, y: number, surface: number \| UnrolledSurface, height = 0, out = new Matrix4()): Matrix4` | Положение и репер точки развёртки на высоте `height` над поверхностью (по нормали): матрица, у которой +Y — наружу по нормали, +X — направление оси x листа (на цилиндре — вдоль оси станции), +Z — направление оси y листа (на цилиндре — в сторону роста азимута), начало — в самой точке. |
| `unrolledPoint` | `unrolledPoint(x: number, y: number, surface: number \| UnrolledSurface, height = 0, out = new Vector3()): Vector3` | Только положение точки развёртки на высоте `height` над поверхностью. |
| `surfaceToUnrolled` | `surfaceToUnrolled(x: number, azimuth: number, surface: number \| UnrolledSurface): [number, number]` | Обратное отображение: точка поверхности (продольная координата станции x, азимут, рад) → развёрнутые координаты [x, y]. |
| `bentPlate` | `bentPlate(builder, o: BentPlateOptions): UnrolledSurface` | Гнутый лист: плоская плита произвольного контура с отверстиями, заданная в развёрнутых координатах (см. UnrolledSurface) и согнутая по цилиндру, конусу или поверхности вращения, с толщиной и замкнутыми боковыми стенками по контуру и по отверстиям. |
| `blanketPanel` | `blanketPanel(builder, o: BlanketOptions): void` | Мат экранно-вакуумной теплоизоляции (ЭВТИ) на участке поверхности вращения — самая частая поверхность снаружи станции. |

### `path.ts` — пути, трубы, кабели, жгуты, поручни

| Имя | Сигнатура | Назначение |
|---|---|---|
| `pathLength` | `pathLength(points: readonly Vector3[], closed = false): number` | Длина ломаной, м. |
| `resample` | `resample(points: readonly Vector3[], spacing: number, closed = false): Vector3[]` | Равномерная разбивка пути: точки через равные промежутки по длине дуги. |
| `framesAlong` | `framesAlong(points: readonly Vector3[], spacing: number, options: FramesAlongOptions = {}): Matrix4[]` | Системы координат вдоль пути — для хомутов, стоек, перекладин, бандажей, табличек. |
| `catmullRom` | `catmullRom(points: readonly Vector3[], options: CatmullRomOptions = {}): Vector3[]` | Сплайн Катмулла — Рома через точки, разбитый на отрезки адаптивно по допуску прогиба. |
| `sagged` | `sagged(a: Vector3, b: Vector3, options: SaggedOptions = {}): Vector3[]` | Провисший кабель между двумя точками: цепная линия, длина которой на slack больше пролёта. |
| `helix` | `helix(o: HelixOptions): Vector3[]` | Винтовая линия вокруг оси X, от x = 0: точка на азимуте φ — (шаг·φ/2π, r·cos φ, r·sin φ). |
| `strut` | `strut(builder, a: Vector3, b: Vector3, radius: number, options: StrutOptions = {}): void` | Сплошной круглый стержень между точками a и b. |
| `tube` | `tube(builder, points: readonly Vector3[], radius: number, options: PathTubeOptions = {}): void` | Труба круглого сечения вдоль ломаной: трубопровод, поручень, кабелепровод. |
| `cable` | `cable(builder, points: readonly Vector3[], radius: number, options: CableOptions = {}): void` | Кабель: гладкий сплайн Катмулла — Рома через опорные точки и круглая оболочка вдоль него. |
| `cableBundle` | `cableBundle(builder, points: readonly Vector3[], radii: readonly number[], options: CableBundleOptions = {}): CableBundleResult` | Жгут из нескольких жил разного радиуса, плотно уложенных в сечении и, по желанию, свитых. |
| `coiledCable` | `coiledCable(builder, points: readonly Vector3[], o: CoiledCableOptions): void` | Витой шнур (как у телефонной трубки): провод, навитый спиралью вокруг оси — сплайна через точки. |
| `handrail` | `handrail(builder, o: HandrailOptions): HandrailResult` | Поручень для выхода в открытый космос: белая труба Ø25–30 мм на высоте 60–80 мм над обшивкой, на стойках с круглыми пятками. |
| `ladder` | `ladder(builder, o: LadderOptions): HandrailResult` | Лестница из двух поручней-тетив с перекладинами между ними. |

### `lattice.ts` — фермы и механизмы

| Имя | Сигнатура | Назначение |
|---|---|---|
| `trussBeam` | `trussBeam(builder, o: TrussBeamOptions): TrussResult` | Балочная ферма из труб: пояса вдоль +X от x = 0 до length, нижние пояса — на y = 0, z = ±width/2, верхние — на y = height. |
| `latticeMast` | `latticeMast(builder, o: LatticeMastOptions): TrussResult` | Решётчатая мачта: пояса вертикальны (вдоль +Y от y = 0 до height), сечение — равносторонний треугольник или квадрат со стороной width, центрированный на оси Y. |
| `pantograph` | `pantograph(builder, o: PantographOptions): PantographResult` | Ножничный механизм (пантограф) в плоскости XY: ряд крестов из плоских рычагов со скруглёнными концами и отверстиями под оси. |

### `noise.ts` — шум

| Имя | Сигнатура | Назначение |
|---|---|---|
| `valueNoise2` | `valueNoise2(x: number, y: number, seed: number): number` | Шум значений на плоскости: случайные значения в узлах решётки, гладкая интерполяция. |
| `valueNoise2Periodic` | `valueNoise2Periodic(x: number, y: number, period: number, seed: number): number` | Шум значений, периодический по x с целым периодом `period` (ячеек). |
| `valueNoise3` | `valueNoise3(x: number, y: number, z: number, seed: number): number` | Шум значений в пространстве. |
| `gradientNoise2` | `gradientNoise2(x: number, y: number, seed: number): number` | Градиентный шум Перлина на плоскости. |
| `gradientNoise2Periodic` | `gradientNoise2Periodic(x: number, y: number, period: number, seed: number): number` | Градиентный шум, периодический по x с целым периодом `period` (ячеек). |
| `gradientNoise3` | `gradientNoise3(x: number, y: number, z: number, seed: number): number` | Градиентный шум Перлина в пространстве. |
| `gradientNoise3Periodic` | `gradientNoise3Periodic(x: number, y: number, z: number, period: number, seed: number): number` | Градиентный шум в пространстве, периодический по x с целым периодом `period` (ячеек). |
| `fbm2` | `fbm2(x: number, y: number, o: FbmOptions): number` | Сумма октав шума на плоскости, нормированная к диапазону [−1, 1]. |
| `fbm3` | `fbm3(x: number, y: number, z: number, o: FbmOptions): number` | Сумма октав шума в пространстве, нормированная к диапазону [−1, 1]. |
| `worley2` | `worley2(x: number, y: number, seed: number, out: WorleyResult = { f1: 0, f2: 0, id: 0 }): WorleyResult` | Клеточный шум Уорли на плоскости: одна случайная опорная точка в каждой ячейке решётки. |
| `worley2Periodic` | `worley2Periodic(x: number, y: number, period: number, seed: number, out: WorleyResult = { f1: 0, f2: 0, id: 0 }): WorleyResult` | Клеточный шум Уорли, периодический по x с целым периодом `period` (ячеек). |
| `hash2Unit` | `hash2Unit(ix: number, iy: number, seed: number): number` | Детерминированное число в [0, 1) по двум целым и зерну — для разброса параметров по ячейкам. |

### `deform.ts` — деформации и обработка сеток

| Имя | Сигнатура | Назначение |
|---|---|---|
| `meshArea` | `meshArea(mesh: MeshData): number` | Площадь поверхности сетки, м² (сумма площадей треугольников). |
| `meshVolume` | `meshVolume(mesh: MeshData): number` | Объём со знаком, м³: сумма объёмов тетраэдров «начало координат — треугольник». |
| `weldByPosition` | `weldByPosition(positions: Float32Array, tolerance = 1e-6): WeldResult` | Склейка вершин по положению: вершины, координаты которых после округления до `tolerance` совпадают, получают один номер. |
| `recomputeNormals` | `recomputeNormals(mesh: MeshData, options: RecomputeNormalsOptions = {}): MeshData` | Пересчитать нормали сетки. |
| `displaceAlongNormals` | `displaceAlongNormals(mesh: MeshData, fn: DisplaceFn, options: DisplaceOptions = {}): MeshData` | Сместить вершины вдоль нормалей на величину fn(…). |
| `refineMesh` | `refineMesh(mesh: MeshData, needsSplit: SplitTest, maxPasses = 16): MeshData` | Измельчение сетки делением рёбер пополам до тех пор, пока `needsSplit` требует деления. |
| `splitTriangle` | `splitTriangle(out: number[], a: number, b: number, c: number, ab: number, bc: number, ca: number, pos: ArrayLike<number>, stride = 3): void` | Разбить треугольник a-b-c (обход сохраняется) по серединам рёбер ab, bc, ca (−1 — ребро не делится). |
| `sliceTriangles` | `sliceTriangles(tris: ArrayLike<number>, f: number[], step: number, cut: (lo: number, hi: number, t: number) => number): number[]` | Разрезать треугольники линиями уровня скалярного поля f = k·step (k целое), проходящими строго внутри треугольника. |
| `bendMesh` | `bendMesh(mesh: MeshData, o: BendOptions): MeshData` | Изгиб плоской детали вокруг оси X: плоская заготовка (кронштейн, накладка, ребро, хомут) ложится на цилиндр корпуса. |
| `taperMesh` | `taperMesh(mesh: MeshData, o: TaperOptions): MeshData` | Сужение вдоль оси X: поперечные координаты (y, z) умножаются на масштаб, линейный по x. |
| `twistMesh` | `twistMesh(mesh: MeshData, o: TwistOptions): MeshData` | Закрутка вокруг оси X: сечение на координате x поворачивается на угол, линейный по x. |

### `hardware.ts` — генераторы прототипов фурнитуры

| Имя | Сигнатура | Назначение |
|---|---|---|
| `HARDWARE_MIN_SEGMENTS` | `HARDWARE_MIN_SEGMENTS: readonly [number, number, number, number] = [12, 8, 8, 8]` | Наименьшее число сегментов окружности мелкой фурнитуры по уровням детализации. |
| `roundSegments` | `roundSegments(radius: number, lod: Lod): number` | Число сегментов окружности радиуса radius для фурнитуры: из допуска стрелки, но не меньше минимума уровня, кратное четырём — у тела вращения есть вершины на осях ±X и ±Z, и габарит точно равен диаметру. |
| `METRIC_SIZES` | `METRIC_SIZES = ['M3', 'M4', 'M5', 'M6', 'M8', 'M10', 'M12'] as const` | Типоразмеры метрического крепежа. |
| `METRIC` | `METRIC: Readonly<Record<MetricSize, MetricFastener>>` | Таблица метрического крепежа по типоразмерам, м. |
| `hexBoltHead` | `hexBoltHead(builder, o: HexBoltHeadOptions): void` | Шестигранная головка болта: торец с конической фаской (дуги на гранях), опорный бурт. |
| `hexNut` | `hexNut(builder, o: HexNutOptions): void` | Шестигранная гайка с фасками с обеих сторон на конце шпильки (выступ с фаской и намёком на резьбу). |
| `socketCapHead` | `socketCapHead(builder, o: SocketCapHeadOptions): void` | Цилиндрическая головка винта с шестигранным углублением под ключ (ГОСТ 11738, DIN 912). |
| `panHeadSlot` | `panHeadSlot(builder, o: SlottedScrewOptions): void` | Винт с низкой скруглённой головкой («пан», ISO 1580) и прямым шлицем вдоль оси X. |
| `cheeseHeadSlot` | `cheeseHeadSlot(builder, o: SlottedScrewOptions & { edgeRadius?: number }): void` | Винт с цилиндрической головкой и шлицем (ГОСТ 1491-80) — самый обычный советский винт. |
| `countersunkSlot` | `countersunkSlot(builder, o: SlottedScrewOptions): void` | Потайной винт, видимая часть: плоский чуть выпуклый диск диаметра headDiameter, выступающий над поверхностью на height, со шлицем. |
| `washer` | `washer(builder, o: WasherOptions): void` | Плоская шайба (ГОСТ 11371): кольцо со скруглёнными верхними кромками. |
| `springWasher` | `springWasher(builder, o: SpringWasherOptions): void` | Пружинная шайба (гровер, ГОСТ 6402): разрезное кольцо прямоугольного сечения с разведёнными концами. |
| `wingNut` | `wingNut(builder, o: WingNutOptions): void` | Гайка-барашек (ГОСТ 3032): коническая ступица и два крыла в плоскости XY. |
| `captiveScrew` | `captiveScrew(builder, o: CaptiveScrewOptions): void` | Невыпадающий винт панели: обойма в панели, над ней с зазором накатанная головка, на торце — невысокий поясок со шлицем. |
| `quarterTurnFastener` | `quarterTurnFastener(builder, o: QuarterTurnOptions): void` | Замок «на четверть оборота» (типа Dzus): люверс в панели и выпуклая головка с широким шлицем. |
| `RIVET_SIZES` | `RIVET_SIZES = [3, 4, 5] as const` | Диаметры стержня заклёпок, мм. |
| `RIVETS` | `RIVETS: Readonly<Record<RivetSize, { d: number; dome: { D: number; H: number }; flush: { D: number; h: number } }>>` | Размеры заклёпок, м: полукруглая головка (ГОСТ 10299-80) D × H, потайная (ГОСТ 10300-80) D и выступ h. |
| `domeRivet` | `domeRivet(builder, o: RivetOptions): void` | Заклёпка с полукруглой головкой: сферический сегмент диаметром headDiameter и высотой height. |
| `flushRivet` | `flushRivet(builder, o: RivetOptions): void` | Потайная заклёпка, видимая часть: диск диаметром headDiameter, выступающий на height, со слегка выпуклым торцом (без выпуклости он сливался бы с обшивкой и на свету). |
| `contactSocket` | `contactSocket(builder, diameter: number, lod: Lod = 0): void` | Гнездо контакта на торце изолятора (позолоченная втулка): плоский диск диаметра diameter, утопленный на 0,2 мм и выступающий на 0,15 мм. |
| `ROUND_CONNECTOR_SIZES` | `ROUND_CONNECTOR_SIZES = [14, 18, 22, 28, 36] as const` | Типоразмеры круглых разъёмов: наружный диаметр резьбы патрубка розетки, мм (как число в обозначении 2РМ22). |
| `roundConnectorDims` | `roundConnectorDims(size: RoundConnectorSize): RoundConnectorDims` | Размеры круглого разъёма по типоразмеру. |
| `roundInsertFace` | `roundInsertFace(d: RoundConnectorDims): number` | Высота торца изолятора круглого разъёма над панелью, м. |
| `roundPlugLayout` | `roundPlugLayout(d: RoundConnectorDims): RoundPlugLayout` | Высоты и вылеты вилки круглого разъёма типоразмера d, м. |
| `roundPlugCableExit` | `roundPlugCableExit(d: RoundConnectorDims, angled: boolean): { position: Vector3; direction: Vector3 }` | Выход кабеля из вилки в системе розетки: центр среза хвостовика и направление кабеля. |
| `roundContactLayout` | `roundContactLayout(d: RoundConnectorDims): Float64Array` | Расстановка контактов на торце изолятора: [x0, z0, x1, z1, …], м. |
| `roundReceptacle` | `roundReceptacle(builder, d: RoundConnectorDims, lod: Lod = 0): void` | Розетка круглого разъёма (металл): квадратный фланец и резьбовой патрубок с ключом на стенке. |
| `roundInsert` | `roundInsert(builder, d: RoundConnectorDims, lod: Lod = 0): void` | Изолятор круглого разъёма (пластмасса): диск в патрубке розетки, торец — на высоте roundInsertFace. |
| `roundPlug` | `roundPlug(builder, d: RoundConnectorDims, o: RoundPlugOptions = {}): void` | Вилка круглого разъёма (металл) в сочленённом положении, в системе розетки: рифлёная накидная гайка закрывает патрубок, за ней корпус и хвостовик — прямой со скобой зажима кабеля или угловой с гайкой зажима. |
| `roundDustCap` | `roundDustCap(builder, d: RoundConnectorDims, lod: Lod = 0): void` | Пылезащитный колпачок, навёрнутый на патрубок розетки (металл): накатанный стакан с ушком цепочки. |
| `RECT_CONNECTOR_SIZES` | `RECT_CONNECTOR_SIZES = [9, 15, 23, 32] as const` | Типоразмеры прямоугольных разъёмов по числу контактов (ряд РП15). |
| `rectConnectorDims` | `rectConnectorDims(contacts: RectConnectorSize): RectConnectorDims` | Размеры прямоугольного разъёма по числу контактов. |
| `rectInsertFace` | `rectInsertFace(d: RectConnectorDims): number` | Высота торца изолятора прямоугольного разъёма над панелью, м (на 0,1 мм выше торца обечайки). |
| `rectContactLayout` | `rectContactLayout(d: RectConnectorDims): Float64Array` | Расстановка контактов прямоугольного разъёма: [x0, z0, …], м; широкий ряд — у −Z. |
| `rectPlugLayout` | `rectPlugLayout(d: RectConnectorDims): { flange: number; earTop: number; body: number; top: number; cableExit: number }` | Высоты вилки прямоугольного разъёма в системе розетки, м. |
| `rectReceptacle` | `rectReceptacle(builder, d: RectConnectorDims, lod: Lod = 0): void` | Розетка прямоугольного разъёма (металл): фланец и трапециевидная обечайка. |
| `rectInsert` | `rectInsert(builder, d: RectConnectorDims, lod: Lod = 0): void` | Изолятор прямоугольного разъёма (пластмасса): трапеция внутри обечайки, торец на rectInsertFace. |
| `jackpost` | `jackpost(builder, d: RectConnectorDims, lod: Lod = 0): void` | Шестигранная стойка разъёма (сталь), начало — на фланце розетки. |
| `rectPlug` | `rectPlug(builder, d: RectConnectorDims, lod: Lod = 0): void` | Вилка прямоугольного разъёма (металл) в сочленённом положении, в системе розетки: ответная обечайка, фланец, кожух с ушами под винты и кабельный ввод сверху (кабель уходит вдоль +Y). |
| `jackscrew` | `jackscrew(builder, d: RectConnectorDims, lod: Lod = 0): void` | Винт-барашек вилки прямоугольного разъёма (сталь): накатанная головка на шейке, начало — на ушах кожуха. |
| `TUBE_FITTING_SIZES` | `TUBE_FITTING_SIZES = [6, 8, 10, 12] as const` | Наружные диаметры трубок, мм. |
| `tubeFittingDims` | `tubeFittingDims(tube: TubeFittingSize): TubeFittingDims` | Размеры ниппельного соединения под трубку tube, мм. |
| `tubeFittingPorts` | `tubeFittingPorts(f: TubeFittingDims): { union: number; elbow: number; bulkhead: number }` | Вылеты портов, м: union — от середины прямого соединения до среза хвостовика гайки; elbow — от точки пересечения осей уголка или тройника; bulkhead — высота среза над панелью у проходного. |
| `tubeUnion` | `tubeUnion(builder, f: TubeFittingDims, lod: Lod = 0): void` | Прямое ниппельное соединение на трубке вдоль оси X; начало — середина корпуса на оси трубки. |
| `tubeElbow` | `tubeElbow(builder, f: TubeFittingDims, lod: Lod = 0): void` | Уголок 90°: порты вдоль −X и +Y, начало — в точке пересечения осей трубок. |
| `tubeTee` | `tubeTee(builder, f: TubeFittingDims, lod: Lod = 0): void` | Тройник: порты вдоль ±X и +Y, начало — в точке пересечения осей. |
| `tubeBulkhead` | `tubeBulkhead(builder, f: TubeFittingDims, o: BulkheadFittingOptions = {}): void` | Проходной штуцер на панели (ось +Y): контргайка на панели, открытая резьба, накидная или глухая гайка. |
| `CLAMP_SIZES` | `CLAMP_SIZES = [6, 8, 10, 12, 16, 20, 25] as const` | Наружные диаметры труб и жгутов под хомуты, мм. |
| `pClampDims` | `pClampDims(tube: ClampSize): ClampDims` | Хомут с подкладкой («P-образный», как Adel): петля вокруг трубы и двойная лапка с винтом на +Z. |
| `saddleClampDims` | `saddleClampDims(tube: ClampSize): ClampDims` | Скоба: лента Ω-образно прижимает трубу к поверхности, две лапки с винтами по обе стороны. |
| `pClamp` | `pClamp(builder, c: ClampDims, lod: Lod = 0): void` | Хомут с подкладкой (металлическая лента и винт): нижний слой лапки идёт по поверхности под трубу, лента обходит трубу, спускается по стороне +Z и ложится вторым слоем на лапку; винт — на лапке. |
| `pClampCushion` | `pClampCushion(builder, c: ClampDims, lod: Lod = 0): void` | Подкладка хомута (резина): кольцо вокруг трубы, на 0,6 мм шире ленты с каждой стороны. |
| `saddleClamp` | `saddleClamp(builder, c: ClampDims, lod: Lod = 0): void` | Скоба (металлическая лента и два винта): Ω-образная лента прижимает трубу к поверхности. |
| `BUNDLE_SIZES` | `BUNDLE_SIZES = [6, 10, 16, 25, 40] as const` | Диаметры жгутов под стяжки и бандажи, мм. |
| `cableTieDims` | `cableTieDims(bundle: BundleSize): CableTieDims` | Размеры нейлоновой стяжки под жгут bundle, мм. |
| `cableTie` | `cableTie(builder, t: CableTieDims, lod: Lod = 0): void` | Стяжка на жгуте вдоль оси X через начало координат: кольцо ленты и замок сверху (+Y), обрезок хвоста к +Z. |
| `lacingDims` | `lacingDims(bundle: BundleSize): LacingDims` | Размеры бандажа из нити на жгуте диаметра bundle, м. |
| `lacingTie` | `lacingTie(builder, o: LacingDims, lod: Lod = 0): void` | Бандаж на жгуте вдоль оси X через начало координат: витки нити рядом и узел сверху (+Y). |
| `hinge` | `hinge(builder, o: HingeOptions): void` | Петля, раскрытая на 180°: створки лежат на поверхности по обе стороны от оси (к −Z и +Z), ось шарнира — вдоль X над началом координат на высоте радиуса втулок. |
| `drawLatchKeeperOffset` | `drawLatchKeeperOffset(o: DrawLatchOptions): number` | Смещение ответной части рычажного замка от его начала вдоль +X, м. |
| `drawLatch` | `drawLatch(builder, o: DrawLatchOptions): void` | Рычажный (натяжной) замок в закрытом положении (сталь): основание с начала координат, стойка оси, рычаг вдоль +X и проволочная скоба, заведённая за крюк ответной части (latchKeeper, отдельный прототип в точке drawLatchKeeperOffset на соседней панели). |
| `latchKeeper` | `latchKeeper(builder, o: DrawLatchOptions): void` | Ответная часть рычажного замка (сталь): пластина и низкий крюк поперёк, за который заходит скоба. |
| `uHandle` | `uHandle(builder, o: UHandleOptions): void` | Скоба-ручка (металл): пруток с двумя гибами на круглых опорах; пролёт вдоль X, начало между опорами. |
| `uHandleGrip` | `uHandleGrip(o: UHandleOptions): { a: readonly [number, number, number]; b: readonly [number, number, number]; radius: number }` | Прямой участок ручки, за который берутся рукой, в системе ручки. |
| `controlKnob` | `controlKnob(builder, o: KnobOptions): void` | Ручка поворотного переключателя (пластмасса): рифлёный цилиндр с фаской, риска-указатель к +X, необязательная юбка. |
| `TOGGLE_SWITCH` | `TOGGLE_SWITCH` | Размеры тумблера, м (пропорции малогабаритных тумблеров ТВ1, ТП1). |
| `toggleSwitch` | `toggleSwitch(builder, o: ToggleSwitchOptions = {}): void` | Тумблер (сталь): гайка на панели, резьбовая втулка, рычажок с утолщением, наклонённый к +X. |
| `toggleGuard` | `toggleGuard(builder, lod: Lod = 0): void` | Защитная скоба тумблера (сталь): пластина под гайкой и две проволочные дуги по бокам рычажка (z = ±guardSpacing/2). |
| `PUSH_BUTTON` | `PUSH_BUTTON` | Кнопка: металлический ободок (pushButtonBezel) и пластмассовый толкатель (pushButtonCap), м. |
| `pushButtonBezel` | `pushButtonBezel(builder, lod: Lod = 0): void` | Ободок кнопки (металл): кольцо со скруглённой кромкой на панели. |
| `pushButtonCap` | `pushButtonCap(builder, lod: Lod = 0): void` | Толкатель кнопки (пластмасса): цилиндр со скруглённой кромкой и чуть вогнутым торцом. |
| `INDICATOR_LAMP` | `INDICATOR_LAMP` | Сигнальная лампа: металлический корпус с гайкой (lampBezel) и выпуклая линза (lampLens), м. |
| `lampBezel` | `lampBezel(builder, lod: Lod = 0): void` | Корпус сигнальной лампы (металл): гайка на панели и стакан с окном под линзу. |
| `lampLens` | `lampLens(builder, lod: Lod = 0): void` | Линза сигнальной лампы: сферический сегмент над окном корпуса, основание спрятано в корпусе. |
| `FUSE_HOLDER` | `FUSE_HOLDER` | Держатель предохранителя: пластмассовый накатанный колпачок со шлицем (fuseCap) на гайке панели (panelNut). |
| `fuseCap` | `fuseCap(builder, lod: Lod = 0): void` | Колпачок держателя предохранителя (пластмасса): накатанный цилиндр над гайкой, торец со шлицем. |
| `panelNut` | `panelNut(builder, lod: Lod = 0): void` | Гайка панели (сталь) под резьбовую втулку органа управления: тонкий шестигранник с фасками. |

### `src/craft/hardware.ts` — каталог прототипов и расстановка

| Имя | Сигнатура | Назначение |
|---|---|---|
| `PIANO_HINGE_LENGTHS` | `PIANO_HINGE_LENGTHS = [100, 200, 400] as const` | Рояльные петли по длине, мм. |
| `BUTT_HINGE_LENGTHS` | `BUTT_HINGE_LENGTHS = [40, 60] as const` | Карточные петли по длине, мм. |
| `U_HANDLE_SPANS` | `U_HANDLE_SPANS = [60, 100, 150, 250] as const` | Скобы-ручки по пролёту, мм. |
| `FLUTED_KNOB_SIZES` | `FLUTED_KNOB_SIZES = [12, 20] as const` | Рифлёные ручки по диаметру, мм. |
| `SKIRT_KNOB_SIZES` | `SKIRT_KNOB_SIZES = [30, 40] as const` | Ручки с юбкой по диаметру юбки, мм. |
| `pianoHingeOptions` | `pianoHingeOptions(length: PianoHingeLength): K.HingeOptions` | Параметры рояльной петли по длине. |
| `buttHingeOptions` | `buttHingeOptions(length: ButtHingeLength): K.HingeOptions` | Параметры карточной петли по длине. |
| `uHandleOptions` | `uHandleOptions(span: UHandleSpan): K.UHandleOptions` | Скоба-ручка по пролёту: высота и диаметр прутка. |
| `flutedKnobOptions` | `flutedKnobOptions(size: FlutedKnobSize): K.KnobOptions` | Параметры рифлёной ручки переключателя по диаметру. |
| `skirtKnobOptions` | `skirtKnobOptions(size: SkirtKnobSize): K.KnobOptions` | Параметры ручки с юбкой и риской по диаметру юбки. |
| `DRAW_LATCH` | `DRAW_LATCH: K.DrawLatchOptions` | Рычажный замок: длина, ширина, высота. |
| `HW` | `HW` | Ключи прототипов. |
| `HARDWARE` | `HARDWARE: readonly HardwareSpec[]` | Все прототипы фурнитуры с размерами. |
| `hardwareSpec` | `hardwareSpec(key: string): HardwareSpec` | Описание прототипа фурнитуры по ключу. |
| `registerHardware` | `registerHardware(): void` | Регистрирует все прототипы фурнитуры (повторный вызов ничего не делает). |
| `frameAt` | `frameAt(base: Matrix4, p: Vector3, n: Vector3, t: Vector3, spin = 0, lift = 0): Matrix4` | Матрица элемента: base · (точка p, +Y по нормали n, +X по проекции направления t на плоскость, перпендикулярную n) · поворот на spin вокруг +Y. |
| `ringMatrices` | `ringMatrices(o: RingOptions): Matrix4[]` | Матрицы кольца: элемент k — на азимуте phase + k·2π/count, его +X смотрит от центра. |
| `boltRing` | `boltRing(out, key: string, o: RingOptions): Matrix4[]` | Кольцо одинаковых элементов (болты фланца, винты крышки люка). |
| `gridMatrices` | `gridMatrices(o: GridOptions): Matrix4[]` | Матрицы прямоугольной сетки с центром в начале base. |
| `boltGrid` | `boltGrid(out, key: string, o: GridOptions): Matrix4[]` | Сетка одинаковых элементов. |
| `lineMatrices` | `lineMatrices(a: Vector3, b: Vector3, n: number, o: LineOptions = {}): Matrix4[]` | Матрицы ряда из count элементов от a до b включительно (один элемент — посередине); +X элементов — вдоль ряда. |
| `boltLine` | `boltLine(out, key: string, a: Vector3, b: Vector3, n: number, o: LineOptions = {}): Matrix4[]` | Ряд одинаковых элементов от a до b. |
| `edgeMatrices` | `edgeMatrices(points: readonly Vector3[], o: EdgeOptions): Matrix4[]` | Матрицы вдоль ломаной (ряд заклёпок по кромке, винты по контуру крышки): элементы с шагом не больше pitch, равномерно; у незамкнутой — первый и последний на отступе margin от концов. |
| `alongEdge` | `alongEdge(out, key: string, points: readonly Vector3[], o: EdgeOptions): Matrix4[]` | Элементы вдоль ломаной. |
| `placeStack` | `placeStack(out, matrix: Matrix4, keys: readonly string[]): number` | Стопка по одной оси: шайба, гровер, затем гайка или головка болта. |
| `placeRoundConnector` | `placeRoundConnector(out, matrix: Matrix4, size: K.RoundConnectorSize, o: RoundConnectorPlacement = {}): CableExit \| null` | Круглый разъём в сборе: розетка, изолятор, винты фланца и ответная часть. |
| `placeRectConnector` | `placeRectConnector(out, matrix: Matrix4, contacts: K.RectConnectorSize, o: { mated?: boolean } = {}): CableExit \| null` | Прямоугольный разъём в сборе: розетка, изолятор, стойки, при mated — вилка с винтами-барашками. |
| `placeToggleSwitch` | `placeToggleSwitch(out, matrix: Matrix4, o: { on?: boolean; guard?: boolean } = {}): void` | Тумблер: on — рычажок к +X, иначе к −X; guard — защитная скоба. |
| `placePushButton` | `placePushButton(out, matrix: Matrix4): void` | Кнопка: ободок и толкатель. |
| `placeLamp` | `placeLamp(out, matrix: Matrix4): void` | Сигнальная лампа: корпус и линза. |
| `placeFuseHolder` | `placeFuseHolder(out, matrix: Matrix4): void` | Держатель предохранителя: гайка панели и колпачок. |
| `placePClamp` | `placePClamp(out, matrix: Matrix4, size: K.ClampSize): void` | Хомут с подкладкой на трубе вдоль X: начало — на поверхности под осью трубы. |
| `placeDrawLatch` | `placeDrawLatch(out, matrix: Matrix4, keeper?: Matrix4): void` | Рычажный замок и ответная часть (по умолчанию — на drawLatchKeeperOffset вдоль +X той же системы). |
| `placeUHandle` | `placeUHandle(out, matrix: Matrix4, span: UHandleSpan): void` | Скоба-ручка и отрезок захвата для рук. |

## 4. Что чем делать

Рецепты ниже — тела функций `build(out, ctx)` целиком, без импорта. Они же стоят на витрине:
`?craft=kitdemo&sky=studio&fit=1&only=demo.recipes.<имя>`; код — в `src/craft/demo/recipes.ts`,
где каждый рецепт ограничен пометками `#region` и `#endregion`. Импорт для всех примеров — и
рецептов, и минимальных примеров раздела 3 (путь — от `src/craft/demo/`):

```ts
import { Matrix4, Vector3 } from 'three'
import {
  type HandrailResult,
  bentPlate, blanketPanel, boltCircle, bracketL, cableBundle, circleContour, cylinder, filletPath,
  flange, framesAlong, gridPoints, handrail, lathe, outline, pClampDims, plate, revolvedPanel,
  roundedRectContour, translateContour, trussBeam, tube, unrolledToWorld,
} from '../../kit'
import { HW, alongEdge, placePClamp, placeStack } from '../hardware'
import { surfaceFrame } from '../place'
```

| Задача | Чем | Рецепт |
|---|---|---|
| Лист обшивки корпуса | `bentPlate` по цилиндру, конусу или образующей; крепёж — по кадрам `unrolledToWorld` | `hullPanel` |
| Обрамление иллюминатора | кольцо `bentPlate` с `offset` = толщине обшивки, винты по `boltCircle`, стекло `cylinder` | `porthole` |
| Панель по корпусу (радиатор, крышка, обтекатель) | `revolvedPanel` | `radiator` |
| Трубопровод на хомутах | `filletPath` + `tube`, кадры `framesAlong`, `placePClamp` или `HW.saddleClamp` | `pipeRun` |
| Жгут | `cableBundle` с бандажами `ties` или стяжки `HW.tie` по кадрам вдоль `axis` | `cableBundle`, `cableTies` |
| Болтовой фланец | `flange` + `placeStack` по `boltFrames` (или `boltRing`) | `flange` |
| Мат ЭВТИ | `blanketPanel` | `blanket` |
| Кронштейн | `bracketL`, крепёж по `holeFrames`; сложнее — `bentSheet`, `perforatedStrip` | `bracket` |
| Ферма, мачта | `trussBeam`, `latticeMast` | `truss` |
| Поручень с отрезками захвата | `handrail` (или `ladder`), `out.grab` для каждого отрезка `grab` | `handrail`, `hullHandrail` |
| Крышка на винтах или заклёпках | `plate` + `alongEdge` по контуру (`inset`, `corners`) | `plate` (раздел 3) |
| Ряд или сетка крепежа на плоской панели | `boltLine`, `boltGrid`, `boltRing` | — |

### Лист обшивки

`bentPlate` гнёт плоский контур с отверстиями по поверхности вращения; контур и отверстия задаются
в развёрнутых координатах, лист возвращает поверхность для `unrolledToWorld`. На цилиндре развёртка
точная; на конусе лист сворачивается по развёртке конуса и касается поверхности в опорной точке
`origin` (по умолчанию — центр габарита контура). Ряды крепежа ставятся по кадрам на верхней грани:
`unrolledToWorld(x, y, surface, thickness)`, +Y — по нормали.

```ts
// Лист обшивки 1,2 × 0,8 м на цилиндре R = 1,45 м с проёмом иллюминатора. Ось цилиндра — ось X
// узла; развёртка: x — вдоль оси, y — длина дуги (на цилиндре y = R·азимут).
const lod = ctx.lod
const R = 1.45
const t = 0.004
const [cx, cy] = [0.4, 0]
const surface = bentPlate(out.surface('paint.grey.light'), {
  contour: translateContour(roundedRectContour(1.2, 0.8, 0.04, lod), 0.6, 0),
  holes: [translateContour(circleContour(0.115, lod), cx, cy)],
  radius: R,
  thickness: t,
  lod,
})
// Заклёпки по продольным кромкам: кадр на верхней грани листа, +Y — по нормали к ней.
for (let x = 0.04; x < 1.17; x += 0.04) {
  for (const y of [-0.375, 0.375]) out.instance(HW.domeRivet(4), unrolledToWorld(x, y, surface, t))
}
```

### Обрамление иллюминатора

Кольцо обрамления — тоже `bentPlate`: с `offset`, равным толщине обшивки, оно ложится на лист и
повторяет его кривизну, поэтому на корпусе любого радиуса не повисает над обшивкой краями, как
плоский `flange`. Стекло — плоский диск: при его малом размере стрелка прогиба корпуса мала.

```ts
// Обрамление иллюминатора к листу из предыдущего примера: кольцо — тоже гнутый лист, оно лежит
// на обшивке (offset = её толщина) и повторяет её кривизну; винты — на верхней грани кольца.
const lod = ctx.lod
const R = 1.45
const t = 0.004
const ringT = 0.012
const [cx, cy] = [0.4, 0]
const ring = bentPlate(out.surface('metal.aluminium'), {
  contour: translateContour(circleContour(0.16, lod), cx, cy),
  holes: [translateContour(circleContour(0.108, lod), cx, cy)],
  radius: R,
  thickness: ringT,
  offset: t,
  lod,
})
for (const [x, y] of boltCircle(12, 0.134, Math.PI / 12)) {
  out.instance(HW.capScrew('M5'), unrolledToWorld(cx + x, cy + y, ring, t + ringT))
}
// Стекло — плоский диск в проёме обшивки; cylinder строится вдоль X, поворот переводит X в +Y.
const glassFrame = unrolledToWorld(cx, cy, ring, -0.004).multiply(new Matrix4().makeRotationZ(Math.PI / 2))
const glass = out.surface('glass.porthole')
glass.withTransform(glassFrame, () => cylinder(glass, { radius: 0.112, length: 0.008, lod }))
```

### Панель по корпусу

```ts
// Панель радиатора на конической части корпуса: образующая от R = 1,45 м до R = 2,0 м на 1,2 м.
revolvedPanel(out.surface('paint.white'), {
  generatrix: [
    [3.0, 1.45],
    [4.2, 2.0],
  ],
  azimuthStart: -0.4,
  azimuthEnd: 0.4,
  thickness: 0.01,
  offset: 0.004,
  lod: ctx.lod,
})
```

### Трубопровод на хомутах

Ось трубки идёт на высоте оси хомута (`pClampDims(D).axisHeight`). Гибы скругляются `filletPath`
заранее: так кадры `framesAlong` идут по настоящей оси трубки, и хомуты не попадают мимо неё на
изгибе. Для скобы вместо хомута — `out.instance(HW.saddleClamp(D), кадр)` с высотой оси
`saddleClampDims(D).axisHeight`.

```ts
// Трубка Ø12 мм по плоскости y = 0 на хомутах с подкладкой: ось трубки — на высоте оси хомута.
const lod = ctx.lod
const D = 12 // мм: типоразмер хомута — наружный диаметр трубки
const clamp = pClampDims(D)
const h = clamp.axisHeight
// Гибы скругляются заранее, чтобы кадры хомутов шли по настоящей оси трубки.
const axis = filletPath([new Vector3(0, h, 0), new Vector3(0.8, h, 0), new Vector3(0.8, h, 0.5)], 0.05, lod)
tube(out.surface('metal.steel'), axis, clamp.tube / 2, { lod, creaseAngle: Math.PI })
// Кадры на оси: +X — по касательной, +Y — от поверхности; начало хомута — на поверхности под осью.
const down = new Matrix4().makeTranslation(0, -h, 0)
for (const f of framesAlong(axis, 0.3, { up: new Vector3(0, 1, 0), margin: 0.06 })) placePClamp(out, f.multiply(down), D)
```

### Жгут

Жилы `cableBundle` уложены плотно (с зазором `gap`) и по желанию свиты (`twist` — оборотов на метр);
бандажи `ties` строятся точно по жгуту. Результат — радиус жгута, смещения жил и ось: по ним ставятся
хомуты и стяжки.

```ts
// Жгут из семи жил со свивкой и бандажами (бандажи — отдельным материалом, точно по жгуту).
const points = [new Vector3(0, 0.03, 0), new Vector3(0.5, 0.06, 0.15), new Vector3(1.0, 0.03, 0.15)]
const radii = [0.003, 0.003, 0.003, 0.0025, 0.0025, 0.002, 0.002]
const bundle = cableBundle(out.surface('polymer.cable.black'), points, radii, {
  twist: 1.5,
  ties: { spacing: 0.2, builder: out.surface('polymer.white') },
  lod: ctx.lod,
})
// bundle.axis — ось жгута, bundle.radius — его радиус: по ним ставятся хомуты и стяжки-прототипы.
```

Стяжки-прототипы с замком (`HW.tie`) или бандажи из нити (`HW.lacing`) стоят на оси жгута; их
типоразмер — диаметр жгута из `BUNDLE_SIZES`, поэтому жилы подбираются под него:

```ts
// Стяжки-прототипы (с замком) на жгуте Ø16 мм: прототип стоит на оси жгута, +X — вдоль неё, как
// кадры framesAlong. Семь одинаковых жил с зазором 4 % радиуса (касающиеся жилы дали бы общие
// рёбра сеток) подобраны так, что диаметр жгута равен типоразмеру стяжки: 2·(3r + 0,04r) = 16 мм.
const r = 0.016 / 6.08
const axis = [new Vector3(0, 0.03, 0), new Vector3(1.0, 0.03, 0)]
const bundle = cableBundle(out.surface('polymer.cable.white'), axis, new Array<number>(7).fill(r), { gap: 0.04 * r, lod: ctx.lod })
for (const f of framesAlong(bundle.axis, 0.2, { up: new Vector3(0, 1, 0), margin: 0.1 })) out.instance(HW.tie(16), f)
```

### Болтовой фланец

`flange` возвращает кадры отверстий на верхней грани (+Y — наружу). Стопка `placeStack` ставит
элементы друг на друга по их `stackHeight`; головки болтов с другой стороны — `boltRing` с тем же
радиусом.

```ts
// Фланец Ø300 мм на 12 шпильках M8: на каждой — шайба, гровер и гайка.
const { boltFrames } = flange(out.surface('metal.aluminium'), {
  innerRadius: 0.09,
  outerRadius: 0.15,
  thickness: 0.012,
  bolts: { count: 12, circleRadius: 0.12, holeRadius: 0.0045 },
  lod: ctx.lod,
})
for (const f of boltFrames) placeStack(out, f, [HW.washer('M8'), HW.springWasher('M8'), HW.nut('M8')])
```

### Мат ЭВТИ

Мат — односторонний лист со стёжкой, подушками, складками и подвёрнутой кромкой; то, что лежит под
ним (трубы, баллоны), задаётся функцией `underlay(x, azimuth)`, и ткань это огибает.

```ts
// Мат ЭВТИ на цилиндре R = 1,45 м: x от 2,0 до 3,2 м, азимут ±0,5 рад; под ним — трубка Ø32 мм.
const R = 1.45
blanketPanel(out.surface('blanket.green'), {
  radius: R,
  xStart: 2.0,
  xEnd: 3.2,
  azimuthStart: -0.5,
  azimuthEnd: 0.5,
  rng: ctx.rng(1),
  lod: ctx.lod,
  underlay: (_x, azimuth) => {
    const d = ((azimuth - 0.25) * R) / 0.022
    return 0.016 * Math.exp(-d * d)
  },
})
// На конусе или произвольной поверхности вращения — generatrix вместо radius.
```

### Кронштейн

`bracketL` — гнутый уголок с отверстиями; `holeFrames` — кадры на внутренней стороне полок (+Y —
наружу из материала), в них ставятся головки винтов или гайки. Для профиля с несколькими гибами —
`bentSheet`, для полосы с облегчающими отверстиями — `perforatedStrip`.

```ts
// Уголок 50 × 70 × 60 мм из листа 3 мм: два отверстия в полке A, одно в полке B, в каждом винт M6.
const { holeFrames } = bracketL(out.surface('metal.aluminium'), {
  width: 0.05,
  legA: 0.07,
  legB: 0.06,
  thickness: 0.003,
  bendRadius: 0.004,
  holes: { radius: 0.0033, a: 2, b: 1 },
  lod: ctx.lod,
})
for (const f of holeFrames) out.instance(HW.capScrew('M6'), f)
```

### Ферма

```ts
// Ферма 2 м треугольного сечения, решётка Уоррена: пояса Ø24 мм, раскосы Ø16 мм, узловые шары.
const truss = trussBeam(out.surface('metal.aluminium'), {
  length: 2,
  width: 0.3,
  height: 0.26,
  bays: 6,
  chordRadius: 0.012,
  braceRadius: 0.008,
  pattern: 'warren',
  section: 'triangle',
  lod: ctx.lod,
})
// truss.nodes, truss.chords, truss.members — для крепления соседних деталей.
```

### Поручень с отрезками захвата

`handrail` строит трубу на стойках с пятками и возвращает отрезки оси, за которые можно взяться
(`grab`), центры пяток (`feet`) и длину. Отрезки нужно отдать детали через `out.grab`:

```ts
// Поручень по плоскости y = 0 с изломом; отрезки захвата отдаются системе выхода в космос.
const rail = handrail(out.surface('paint.white'), {
  points: [new Vector3(0, 0, 0), new Vector3(0.9, 0, 0), new Vector3(1.3, 0, 0.3)],
  lod: ctx.lod,
})
for (const g of rail.grab) out.grab(g)
```

Если поручень строится внутри `withTransform`, отрезки захвата переводятся в систему узла вручную:

```ts
// Поручень вдоль образующей корпуса R = 1,45 м на азимуте 30°, x = 4,2 м. Генераторы путей
// возвращают координаты без преобразования построителя — отрезки захвата переводятся вручную.
const m = surfaceFrame(4.2, 30, 1.45)
const b = out.surface('paint.white')
let rail: HandrailResult | undefined
b.withTransform(m, () => {
  rail = handrail(b, { points: [new Vector3(-0.3, 0, 0), new Vector3(0.3, 0, 0)], lod: ctx.lod })
})
const p = new Vector3()
for (const g of rail!.grab) {
  const a = p.set(...g.a).applyMatrix4(m).toArray()
  out.grab({ a, b: p.set(...g.b).applyMatrix4(m).toArray(), radius: g.radius })
}
```

## 5. Фурнитура: ключи прототипов

Ключ прототипа — строка вида `hw.<семейство>.<вид>[.<размер>]`; её строит объект `HW`. Описание
прототипа (`HardwareSpec`) — `hardwareSpec(key)`: семейство, название, материал, характерный размер
`size`, габарит `bounds` в системе прототипа, основные размеры `dims` и, у шайб, гроверов и гаек,
высота опоры `stackHeight` для `placeStack`. Все прототипы регистрируются при загрузке
`src/craft/hardware.ts`.

| Вызов `HW` | Пример ключа | Типоразмеры | Пример: название |
|---|---|---|---|
| `HW.bolt('M6')` | `hw.bolt.hex.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Болт с шестигранной головкой M6: головка |
| `HW.nut('M6')` | `hw.nut.hex.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Гайка шестигранная M6 на конце шпильки |
| `HW.capScrew('M6')` | `hw.screw.cap.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Винт с цилиндрической головкой и шестигранным углублением M6 |
| `HW.panScrew('M6')` | `hw.screw.pan.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Винт с полукруглой низкой головкой и шлицем M6 |
| `HW.cheeseScrew('M6')` | `hw.screw.cheese.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Винт с цилиндрической головкой и шлицем M6 |
| `HW.cskScrew('M6')` | `hw.screw.csk.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Винт с потайной головкой и шлицем M6 |
| `HW.washer('M6')` | `hw.washer.flat.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Шайба M6 |
| `HW.springWasher('M6')` | `hw.washer.spring.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Шайба пружинная M6 |
| `HW.wingNut('M6')` | `hw.nut.wing.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Гайка-барашек M6 |
| `HW.captiveScrew('M6')` | `hw.screw.captive.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Невыпадающий винт панели M6 |
| `HW.quarterTurn('M6')` | `hw.fastener.quarter.m6` | `METRIC_SIZES`: M3, M4, M5, M6, M8, M10, M12 | Замок «на четверть оборота» M6 |
| `HW.domeRivet(4)` | `hw.rivet.dome.4` | `RIVET_SIZES`: 3, 4, 5 | Заклёпка с полукруглой головкой 4 мм |
| `HW.flushRivet(4)` | `hw.rivet.flush.4` | `RIVET_SIZES`: 3, 4, 5 | Заклёпка с потайной головкой 4 мм |
| `HW.roundReceptacle(22)` | `hw.connector.round.rcpt.22` | `ROUND_CONNECTOR_SIZES`: 14, 18, 22, 28, 36 | Круглый разъём 22: розетка с квадратным фланцем |
| `HW.roundInsert(22)` | `hw.connector.round.insert.22` | `ROUND_CONNECTOR_SIZES`: 14, 18, 22, 28, 36 | Круглый разъём 22: изолятор |
| `HW.roundPlug(22)` | `hw.connector.round.plug.22` | `ROUND_CONNECTOR_SIZES`: 14, 18, 22, 28, 36 | Круглый разъём 22: вилка с прямым хвостовиком |
| `HW.roundPlugAngled(22)` | `hw.connector.round.plugAngle.22` | `ROUND_CONNECTOR_SIZES`: 14, 18, 22, 28, 36 | Круглый разъём 22: вилка с угловым хвостовиком |
| `HW.roundCap(22)` | `hw.connector.round.cap.22` | `ROUND_CONNECTOR_SIZES`: 14, 18, 22, 28, 36 | Круглый разъём 22: пылезащитный колпачок |
| `HW.contact` | `hw.connector.contact` | — | Гнездо контакта разъёма |
| `HW.rectReceptacle(15)` | `hw.connector.rect.rcpt.15` | `RECT_CONNECTOR_SIZES`: 9, 15, 23, 32 | Прямоугольный разъём на 15 контактов: розетка |
| `HW.rectInsert(15)` | `hw.connector.rect.insert.15` | `RECT_CONNECTOR_SIZES`: 9, 15, 23, 32 | Прямоугольный разъём на 15 контактов: изолятор |
| `HW.rectPlug(15)` | `hw.connector.rect.plug.15` | `RECT_CONNECTOR_SIZES`: 9, 15, 23, 32 | Прямоугольный разъём на 15 контактов: вилка с кожухом |
| `HW.jackpost` | `hw.connector.rect.jackpost` | — | Стойка прямоугольного разъёма |
| `HW.jackscrew` | `hw.connector.rect.jackscrew` | — | Винт-барашек прямоугольного разъёма |
| `HW.union(8)` | `hw.fitting.union.8` | `TUBE_FITTING_SIZES`: 6, 8, 10, 12 | Ниппельное соединение трубки 8 мм, прямое |
| `HW.elbow(8)` | `hw.fitting.elbow.8` | `TUBE_FITTING_SIZES`: 6, 8, 10, 12 | Уголок трубки 8 мм |
| `HW.tee(8)` | `hw.fitting.tee.8` | `TUBE_FITTING_SIZES`: 6, 8, 10, 12 | Тройник трубки 8 мм |
| `HW.bulkhead(8)` | `hw.fitting.bulkhead.8` | `TUBE_FITTING_SIZES`: 6, 8, 10, 12 | Проходной штуцер трубки 8 мм |
| `HW.bulkheadCap(8)` | `hw.fitting.cap.8` | `TUBE_FITTING_SIZES`: 6, 8, 10, 12 | Проходной штуцер 8 мм с заглушкой |
| `HW.pClamp(12)` | `hw.clamp.p.12` | `CLAMP_SIZES`: 6, 8, 10, 12, 16, 20, 25 | Хомут с подкладкой под трубу 12 мм |
| `HW.pClampCushion(12)` | `hw.clamp.p.cushion.12` | `CLAMP_SIZES`: 6, 8, 10, 12, 16, 20, 25 | Подкладка хомута 12 мм |
| `HW.saddleClamp(12)` | `hw.clamp.saddle.12` | `CLAMP_SIZES`: 6, 8, 10, 12, 16, 20, 25 | Скоба под трубу 12 мм |
| `HW.tie(16)` | `hw.tie.strap.16` | `BUNDLE_SIZES`: 6, 10, 16, 25, 40 | Стяжка на жгут 16 мм |
| `HW.lacing(16)` | `hw.tie.lacing.16` | `BUNDLE_SIZES`: 6, 10, 16, 25, 40 | Бандаж из нити на жгут 16 мм |
| `HW.pianoHinge(200)` | `hw.hinge.piano.200` | `PIANO_HINGE_LENGTHS`: 100, 200, 400 | Петля рояльная 200 мм |
| `HW.buttHinge(40)` | `hw.hinge.butt.40` | `BUTT_HINGE_LENGTHS`: 40, 60 | Петля карточная 40 мм |
| `HW.drawLatch` | `hw.latch.draw` | — | Замок рычажный натяжной |
| `HW.latchKeeper` | `hw.latch.keeper` | — | Ответная часть рычажного замка |
| `HW.uHandle(100)` | `hw.handle.u.100` | `U_HANDLE_SPANS`: 60, 100, 150, 250 | Скоба-ручка, пролёт 100 мм |
| `HW.flutedKnob(12)` | `hw.knob.fluted.12` | `FLUTED_KNOB_SIZES`: 12, 20 | Ручка рифлёная ⌀12 мм с риской |
| `HW.skirtKnob(30)` | `hw.knob.skirt.30` | `SKIRT_KNOB_SIZES`: 30, 40 | Ручка с юбкой ⌀30 мм |
| `HW.toggleSwitch` | `hw.switch.toggle` | — | Тумблер (рычажок к +X) |
| `HW.toggleGuard` | `hw.switch.toggle.guard` | — | Защитная скоба тумблера |
| `HW.buttonBezel` | `hw.button.bezel` | — | Кнопка: ободок |
| `HW.buttonCap` | `hw.button.cap` | — | Кнопка: толкатель |
| `HW.lampBezel` | `hw.lamp.bezel` | — | Сигнальная лампа: корпус |
| `HW.lampLens` | `hw.lamp.lens` | — | Сигнальная лампа: линза |
| `HW.fuseCap` | `hw.fuse.cap` | — | Держатель предохранителя: колпачок |
| `HW.panelNut` | `hw.nut.panel.12` | — | Гайка панели под втулку М12 |

Сборки из нескольких прототипов (разные материалы):

| Функция | Что ставит |
|---|---|
| `placeRoundConnector(out, m, size, { mate, screws, rng })` | розетку, изолятор, винты фланца и ответную часть `mate`: прямую или угловую вилку, колпачок или ничего (видны контакты); возвращает выход кабеля вилки |
| `placeRectConnector(out, m, contacts, { mated })` | розетку, изолятор, стойки и при `mated` — вилку с винтами-барашками; возвращает выход кабеля |
| `placeToggleSwitch(out, m, { on, guard })` | тумблер, при `guard` — защитную скобу |
| `placePushButton(out, m)`, `placeLamp(out, m)`, `placeFuseHolder(out, m)` | кнопку (ободок и толкатель), сигнальную лампу (корпус и линзу), держатель предохранителя (гайку и колпачок) |
| `placePClamp(out, m, size)` | хомут и подкладку |
| `placeDrawLatch(out, m, keeper?)` | рычажный замок и ответную часть |
| `placeUHandle(out, m, span)` | скобу-ручку и отрезок захвата |

Полная таблица: габарит — по осям X × Y × Z системы прототипа на уровне 0; размеры — из `dims`
(имена — как в таблицах `src/kit/hardware.ts`: d — диаметр резьбы или стержня, s — размер под ключ,
k — высота головки, dk — диаметр головки, m — высота гайки, d1/d2 — внутренний и наружный диаметры
шайбы и т. д.), все в миллиметрах, кроме числа витков `turns`.

#### Крепёж (78)

| Ключ | Название | Материал | Габарит X × Y × Z, мм | Размеры, мм |
|---|---|---|---|---|
| `hw.bolt.hex.m3` | Болт с шестигранной головкой M3: головка | `metal.anodized.gold` | 5,5 × 2 × 6,35 | d 3, s 5,5, k 2, dw 4,6 |
| `hw.nut.hex.m3` | Гайка шестигранная M3 на конце шпильки | `metal.anodized.gold` | 5,5 × 4,4 × 6,35 | d 3, s 5,5, m 2,4, protrusion 2 |
| `hw.screw.cap.m3` | Винт с цилиндрической головкой и шестигранным углублением M3 | `metal.steel` | 5,5 × 3 × 5,5 | d 3, dk 5,5, k 3, s 2,5 |
| `hw.screw.pan.m3` | Винт с полукруглой низкой головкой и шлицем M3 | `metal.steel` | 5,6 × 1,8 × 5,6 | d 3, dk 5,6, k 1,8 |
| `hw.screw.cheese.m3` | Винт с цилиндрической головкой и шлицем M3 | `metal.steel` | 5,5 × 2 × 5,5 | d 3, dk 5,5, k 2 |
| `hw.screw.csk.m3` | Винт с потайной головкой и шлицем M3 | `metal.steel` | 5,5 × 0,3 × 5,5 | d 3, dk 5,5, h 0,3 |
| `hw.washer.flat.m3` | Шайба M3 | `metal.anodized.gold` | 7 × 0,5 × 7 | d1 3,2, d2 7, h 0,5; stackHeight 0,5 |
| `hw.washer.spring.m3` | Шайба пружинная M3 | `metal.anodized.gold` | 4,67 × 1,08 × 4,7 | d1 3,1, b 0,8, s 0,8; stackHeight 0,8 |
| `hw.nut.wing.m3` | Гайка-барашек M3 | `metal.anodized.gold` | 19,5 × 9,8 × 8 | d 3, e 19,5, h 9,8 |
| `hw.screw.captive.m3` | Невыпадающий винт панели M3 | `metal.steel` | 8,6 × 6,83 × 8,6 | d 3, dk 8,6, k 4,2, ds 6,1, hs 1,2 |
| `hw.fastener.quarter.m3` | Замок «на четверть оборота» M3 | `metal.steel` | 12,6 × 3,1 × 12,6 | dk 9,7, k 2,7, dg 12,6, hg 0,4 |
| `hw.bolt.hex.m4` | Болт с шестигранной головкой M4: головка | `metal.anodized.gold` | 7 × 2,8 × 8,08 | d 4, s 7, k 2,8, dw 5,9 |
| `hw.nut.hex.m4` | Гайка шестигранная M4 на конце шпильки | `metal.anodized.gold` | 7 × 5,9 × 8,08 | d 4, s 7, m 3,2, protrusion 2,7 |
| `hw.screw.cap.m4` | Винт с цилиндрической головкой и шестигранным углублением M4 | `metal.steel` | 7 × 4 × 7 | d 4, dk 7, k 4, s 3 |
| `hw.screw.pan.m4` | Винт с полукруглой низкой головкой и шлицем M4 | `metal.steel` | 8 × 2,4 × 8 | d 4, dk 8, k 2,4 |
| `hw.screw.cheese.m4` | Винт с цилиндрической головкой и шлицем M4 | `metal.steel` | 7 × 2,6 × 7 | d 4, dk 7, k 2,6 |
| `hw.screw.csk.m4` | Винт с потайной головкой и шлицем M4 | `metal.steel` | 8,4 × 0,4 × 8,4 | d 4, dk 8,4, h 0,4 |
| `hw.washer.flat.m4` | Шайба M4 | `metal.anodized.gold` | 9 × 0,8 × 9 | d1 4,3, d2 9, h 0,8; stackHeight 0,8 |
| `hw.washer.spring.m4` | Шайба пружинная M4 | `metal.anodized.gold` | 6,06 × 1,35 × 6,1 | d1 4,1, b 1, s 1; stackHeight 1 |
| `hw.nut.wing.m4` | Гайка-барашек M4 | `metal.anodized.gold` | 24 × 12 × 10 | d 4, e 24, h 12 |
| `hw.screw.captive.m4` | Невыпадающий винт панели M4 | `metal.steel` | 10,8 × 8,23 × 10,8 | d 4, dk 10,8, k 5,1, ds 7,8, hs 1,4 |
| `hw.fastener.quarter.m4` | Замок «на четверть оборота» M4 | `metal.steel` | 15,7 × 3,6 × 15,7 | dk 12,1, k 3,2, dg 15,7, hg 0,4 |
| `hw.bolt.hex.m5` | Болт с шестигранной головкой M5: головка | `metal.anodized.gold` | 8 × 3,5 × 9,24 | d 5, s 8, k 3,5, dw 6,9 |
| `hw.nut.hex.m5` | Гайка шестигранная M5 на конце шпильки | `metal.anodized.gold` | 8 × 7,3 × 9,24 | d 5, s 8, m 4, protrusion 3,3 |
| `hw.screw.cap.m5` | Винт с цилиндрической головкой и шестигранным углублением M5 | `metal.steel` | 8,5 × 5 × 8,5 | d 5, dk 8,5, k 5, s 4 |
| `hw.screw.pan.m5` | Винт с полукруглой низкой головкой и шлицем M5 | `metal.steel` | 9,5 × 3 × 9,5 | d 5, dk 9,5, k 3 |
| `hw.screw.cheese.m5` | Винт с цилиндрической головкой и шлицем M5 | `metal.steel` | 8,5 × 3,3 × 8,5 | d 5, dk 8,5, k 3,3 |
| `hw.screw.csk.m5` | Винт с потайной головкой и шлицем M5 | `metal.steel` | 9,3 × 0,4 × 9,3 | d 5, dk 9,3, h 0,4 |
| `hw.washer.flat.m5` | Шайба M5 | `metal.anodized.gold` | 10 × 1 × 10 | d1 5,3, d2 10, h 1; stackHeight 1 |
| `hw.washer.spring.m5` | Шайба пружинная M5 | `metal.anodized.gold` | 7,46 × 1,62 × 7,5 | d1 5,1, b 1,2, s 1,2; stackHeight 1,2 |
| `hw.nut.wing.m5` | Гайка-барашек M5 | `metal.anodized.gold` | 28,5 × 14,3 × 12 | d 5, e 28,5, h 14,3 |
| `hw.screw.captive.m5` | Невыпадающий винт панели M5 | `metal.steel` | 13 × 9,64 × 13 | d 5, dk 13, k 6, ds 9,5, hs 1,6 |
| `hw.fastener.quarter.m5` | Замок «на четверть оборота» M5 | `metal.steel` | 18,9 × 4,2 × 18,9 | dk 14,5, k 3,7, dg 18,9, hg 0,5 |
| `hw.bolt.hex.m6` | Болт с шестигранной головкой M6: головка | `metal.anodized.gold` | 10 × 4 × 11,55 | d 6, s 10, k 4, dw 8,9 |
| `hw.nut.hex.m6` | Гайка шестигранная M6 на конце шпильки | `metal.anodized.gold` | 10 × 9 × 11,55 | d 6, s 10, m 5, protrusion 4 |
| `hw.screw.cap.m6` | Винт с цилиндрической головкой и шестигранным углублением M6 | `metal.steel` | 10 × 6 × 10 | d 6, dk 10, k 6, s 5 |
| `hw.screw.pan.m6` | Винт с полукруглой низкой головкой и шлицем M6 | `metal.steel` | 12 × 3,6 × 12 | d 6, dk 12, k 3,6 |
| `hw.screw.cheese.m6` | Винт с цилиндрической головкой и шлицем M6 | `metal.steel` | 10 × 3,9 × 10 | d 6, dk 10, k 3,9 |
| `hw.screw.csk.m6` | Винт с потайной головкой и шлицем M6 | `metal.steel` | 11,3 × 0,4 × 11,3 | d 6, dk 11,3, h 0,4 |
| `hw.washer.flat.m6` | Шайба M6 | `metal.anodized.gold` | 12 × 1,6 × 12 | d1 6,4, d2 12, h 1,6; stackHeight 1,6 |
| `hw.washer.spring.m6` | Шайба пружинная M6 | `metal.anodized.gold` | 8,85 × 1,89 × 8,9 | d1 6,1, b 1,4, s 1,4; stackHeight 1,4 |
| `hw.nut.wing.m6` | Гайка-барашек M6 | `metal.anodized.gold` | 33 × 16,5 × 14 | d 6, e 33, h 16,5 |
| `hw.screw.captive.m6` | Невыпадающий винт панели M6 | `metal.steel` | 15,2 × 11,05 × 15,2 | d 6, dk 15,2, k 6,9, ds 11,2, hs 1,8 |
| `hw.fastener.quarter.m6` | Замок «на четверть оборота» M6 | `metal.steel` | 22 × 4,7 × 22 | dk 16,9, k 4,2, dg 22, hg 0,5 |
| `hw.bolt.hex.m8` | Болт с шестигранной головкой M8: головка | `metal.anodized.gold` | 13 × 5,5 × 15,01 | d 8, s 13, k 5,5, dw 11,6 |
| `hw.nut.hex.m8` | Гайка шестигранная M8 на конце шпильки | `metal.anodized.gold` | 13 × 11,75 × 15,01 | d 8, s 13, m 6,5, protrusion 5,25 |
| `hw.screw.cap.m8` | Винт с цилиндрической головкой и шестигранным углублением M8 | `metal.steel` | 13 × 8 × 13 | d 8, dk 13, k 8, s 6 |
| `hw.screw.pan.m8` | Винт с полукруглой низкой головкой и шлицем M8 | `metal.steel` | 16 × 4,8 × 16 | d 8, dk 16, k 4,8 |
| `hw.screw.cheese.m8` | Винт с цилиндрической головкой и шлицем M8 | `metal.steel` | 13 × 5 × 13 | d 8, dk 13, k 5 |
| `hw.screw.csk.m8` | Винт с потайной головкой и шлицем M8 | `metal.steel` | 15,8 × 0,5 × 15,8 | d 8, dk 15,8, h 0,5 |
| `hw.washer.flat.m8` | Шайба M8 | `metal.anodized.gold` | 16 × 1,6 × 16 | d1 8,4, d2 16, h 1,6; stackHeight 1,6 |
| `hw.washer.spring.m8` | Шайба пружинная M8 | `metal.anodized.gold` | 12,13 × 2,7 × 12,2 | d1 8,2, b 2, s 2; stackHeight 2 |
| `hw.nut.wing.m8` | Гайка-барашек M8 | `metal.anodized.gold` | 42 × 21 × 18 | d 8, e 42, h 21 |
| `hw.screw.captive.m8` | Невыпадающий винт панели M8 | `metal.steel` | 19,6 × 13,86 × 19,6 | d 8, dk 19,6, k 8,7, ds 14,6, hs 2,2 |
| `hw.fastener.quarter.m8` | Замок «на четверть оборота» M8 | `metal.steel` | 28,2 × 5,7 × 28,2 | dk 21,7, k 5,2, dg 28,2, hg 0,5 |
| `hw.bolt.hex.m10` | Болт с шестигранной головкой M10: головка | `metal.anodized.gold` | 17 × 7 × 19,63 | d 10, s 17, k 7, dw 15,2 |
| `hw.nut.hex.m10` | Гайка шестигранная M10 на конце шпильки | `metal.anodized.gold` | 17 × 14,5 × 19,63 | d 10, s 17, m 8, protrusion 6,5 |
| `hw.screw.cap.m10` | Винт с цилиндрической головкой и шестигранным углублением M10 | `metal.steel` | 16 × 10 × 16 | d 10, dk 16, k 10, s 8 |
| `hw.screw.pan.m10` | Винт с полукруглой низкой головкой и шлицем M10 | `metal.steel` | 20 × 6 × 20 | d 10, dk 20, k 6 |
| `hw.screw.cheese.m10` | Винт с цилиндрической головкой и шлицем M10 | `metal.steel` | 16 × 6 × 16 | d 10, dk 16, k 6 |
| `hw.screw.csk.m10` | Винт с потайной головкой и шлицем M10 | `metal.steel` | 18,3 × 0,6 × 18,3 | d 10, dk 18,3, h 0,6 |
| `hw.washer.flat.m10` | Шайба M10 | `metal.anodized.gold` | 20 × 2 × 20 | d1 10,5, d2 20, h 2; stackHeight 2 |
| `hw.washer.spring.m10` | Шайба пружинная M10 | `metal.anodized.gold` | 15,11 × 3,38 × 15,2 | d1 10,2, b 2,5, s 2,5; stackHeight 2,5 |
| `hw.nut.wing.m10` | Гайка-барашек M10 | `metal.anodized.gold` | 51 × 25,5 × 22 | d 10, e 51, h 25,5 |
| `hw.screw.captive.m10` | Невыпадающий винт панели M10 | `metal.steel` | 24 × 16,67 × 24 | d 10, dk 24, k 10,5, ds 18, hs 2,6 |
| `hw.fastener.quarter.m10` | Замок «на четверть оборота» M10 | `metal.steel` | 34,5 × 6,8 × 34,5 | dk 26,5, k 6,2, dg 34,5, hg 0,6 |
| `hw.bolt.hex.m12` | Болт с шестигранной головкой M12: головка | `metal.anodized.gold` | 19 × 8 × 21,94 | d 12, s 19, k 8, dw 17 |
| `hw.nut.hex.m12` | Гайка шестигранная M12 на конце шпильки | `metal.anodized.gold` | 19 × 17,75 × 21,94 | d 12, s 19, m 10, protrusion 7,75 |
| `hw.screw.cap.m12` | Винт с цилиндрической головкой и шестигранным углублением M12 | `metal.steel` | 18 × 12 × 18 | d 12, dk 18, k 12, s 10 |
| `hw.screw.pan.m12` | Винт с полукруглой низкой головкой и шлицем M12 | `metal.steel` | 24 × 7,2 × 24 | d 12, dk 24, k 7,2 |
| `hw.screw.cheese.m12` | Винт с цилиндрической головкой и шлицем M12 | `metal.steel` | 18 × 7 × 18 | d 12, dk 18, k 7 |
| `hw.screw.csk.m12` | Винт с потайной головкой и шлицем M12 | `metal.steel` | 22 × 0,7 × 22 | d 12, dk 22, h 0,7 |
| `hw.washer.flat.m12` | Шайба M12 | `metal.anodized.gold` | 24 × 2,5 × 24 | d1 13, d2 24, h 2,5; stackHeight 2,5 |
| `hw.washer.spring.m12` | Шайба пружинная M12 | `metal.anodized.gold` | 18,09 × 4,05 × 18,2 | d1 12,2, b 3, s 3; stackHeight 3 |
| `hw.nut.wing.m12` | Гайка-барашек M12 | `metal.anodized.gold` | 60 × 30 × 26 | d 12, e 60, h 30 |
| `hw.screw.captive.m12` | Невыпадающий винт панели M12 | `metal.steel` | 28,4 × 19,48 × 28,4 | d 12, dk 28,4, k 12,3, ds 21,4, hs 3 |
| `hw.fastener.quarter.m12` | Замок «на четверть оборота» M12 | `metal.steel` | 40,7 × 7,9 × 40,7 | dk 31,3, k 7,2, dg 40,7, hg 0,7 |
| `hw.nut.panel.12` | Гайка панели под втулку М12 | `metal.steel` | 15 × 2,5 × 17,32 | s 15, h 2,5 |

#### Заклёпки (6)

| Ключ | Название | Материал | Габарит X × Y × Z, мм | Размеры, мм |
|---|---|---|---|---|
| `hw.rivet.dome.3` | Заклёпка с полукруглой головкой 3 мм | `metal.aluminium.matte` | 5,3 × 1,8 × 5,3 | d 3, D 5,3, H 1,8 |
| `hw.rivet.flush.3` | Заклёпка с потайной головкой 3 мм | `metal.aluminium.matte` | 5,4 × 0,12 × 5,4 | d 3, D 5,4, h 0,12 |
| `hw.rivet.dome.4` | Заклёпка с полукруглой головкой 4 мм | `metal.aluminium.matte` | 7,1 × 2,4 × 7,1 | d 4, D 7,1, H 2,4 |
| `hw.rivet.flush.4` | Заклёпка с потайной головкой 4 мм | `metal.aluminium.matte` | 7,2 × 0,14 × 7,2 | d 4, D 7,2, h 0,14 |
| `hw.rivet.dome.5` | Заклёпка с полукруглой головкой 5 мм | `metal.aluminium.matte` | 8,8 × 3 × 8,8 | d 5, D 8,8, H 3 |
| `hw.rivet.flush.5` | Заклёпка с потайной головкой 5 мм | `metal.aluminium.matte` | 9 × 0,16 × 9 | d 5, D 9, h 0,16 |

#### Разъёмы (40)

| Ключ | Название | Материал | Габарит X × Y × Z, мм | Размеры, мм |
|---|---|---|---|---|
| `hw.connector.contact` | Гнездо контакта разъёма | `metal.anodized.gold` | 1,2 × 0,35 × 1,2 | d 1,2 |
| `hw.connector.round.rcpt.14` | Круглый разъём 14: розетка с квадратным фланцем | `metal.aluminium.matte` | 24 × 14 × 24 | thread 14, flange 24, barrel 12, nutDiameter 19, cable 6,3 |
| `hw.connector.round.insert.14` | Круглый разъём 14: изолятор | `polymer.black` | 10,9 × 0,8 × 10,9 | bore 11, face 11,5 |
| `hw.connector.round.plug.14` | Круглый разъём 14: вилка с прямым хвостовиком | `metal.aluminium.matte` | 19 × 39 × 19 | thread 14, flange 24, barrel 12, nutDiameter 19, cable 6,3 |
| `hw.connector.round.plugAngle.14` | Круглый разъём 14: вилка с угловым хвостовиком | `metal.aluminium.matte` | 32,31 × 38,74 × 19 | thread 14, flange 24, barrel 12, nutDiameter 19, cable 6,3 |
| `hw.connector.round.cap.14` | Круглый разъём 14: пылезащитный колпачок | `metal.aluminium.matte` | 21 × 13,8 × 17 | thread 14, flange 24, barrel 12, nutDiameter 19, cable 6,3 |
| `hw.connector.round.rcpt.18` | Круглый разъём 18: розетка с квадратным фланцем | `metal.aluminium.matte` | 28 × 16 × 28 | thread 18, flange 28, barrel 14, nutDiameter 23, cable 8,1 |
| `hw.connector.round.insert.18` | Круглый разъём 18: изолятор | `polymer.black` | 14,9 × 0,8 × 14,9 | bore 15, face 13,5 |
| `hw.connector.round.plug.18` | Круглый разъём 18: вилка с прямым хвостовиком | `metal.aluminium.matte` | 23 × 45 × 23 | thread 18, flange 28, barrel 14, nutDiameter 23, cable 8,1 |
| `hw.connector.round.plugAngle.18` | Круглый разъём 18: вилка с угловым хвостовиком | `metal.aluminium.matte` | 37,47 × 44,75 × 23 | thread 18, flange 28, barrel 14, nutDiameter 23, cable 8,1 |
| `hw.connector.round.cap.18` | Круглый разъём 18: пылезащитный колпачок | `metal.aluminium.matte` | 25 × 15,8 × 21 | thread 18, flange 28, barrel 14, nutDiameter 23, cable 8,1 |
| `hw.connector.round.rcpt.22` | Круглый разъём 22: розетка с квадратным фланцем | `metal.aluminium.matte` | 32 × 18 × 32 | thread 22, flange 32, barrel 16, nutDiameter 27, cable 9,9 |
| `hw.connector.round.insert.22` | Круглый разъём 22: изолятор | `polymer.black` | 18,9 × 0,8 × 18,9 | bore 19, face 15,5 |
| `hw.connector.round.plug.22` | Круглый разъём 22: вилка с прямым хвостовиком | `metal.aluminium.matte` | 27 × 51 × 27 | thread 22, flange 32, barrel 16, nutDiameter 27, cable 9,9 |
| `hw.connector.round.plugAngle.22` | Круглый разъём 22: вилка с угловым хвостовиком | `metal.aluminium.matte` | 42,63 × 50,77 × 27 | thread 22, flange 32, barrel 16, nutDiameter 27, cable 9,9 |
| `hw.connector.round.cap.22` | Круглый разъём 22: пылезащитный колпачок | `metal.aluminium.matte` | 29 × 17,8 × 25 | thread 22, flange 32, barrel 16, nutDiameter 27, cable 9,9 |
| `hw.connector.round.rcpt.28` | Круглый разъём 28: розетка с квадратным фланцем | `metal.aluminium.matte` | 38 × 21,5 × 38 | thread 28, flange 38, barrel 19, nutDiameter 33, cable 12,6 |
| `hw.connector.round.insert.28` | Круглый разъём 28: изолятор | `polymer.black` | 24,9 × 0,8 × 24,9 | bore 25, face 19 |
| `hw.connector.round.plug.28` | Круглый разъём 28: вилка с прямым хвостовиком | `metal.aluminium.matte` | 33 × 60 × 33 | thread 28, flange 38, barrel 19, nutDiameter 33, cable 12,6 |
| `hw.connector.round.plugAngle.28` | Круглый разъём 28: вилка с угловым хвостовиком | `metal.aluminium.matte` | 50,37 × 59,78 × 33 | thread 28, flange 38, barrel 19, nutDiameter 33, cable 12,6 |
| `hw.connector.round.cap.28` | Круглый разъём 28: пылезащитный колпачок | `metal.aluminium.matte` | 35 × 20,8 × 31 | thread 28, flange 38, barrel 19, nutDiameter 33, cable 12,6 |
| `hw.connector.round.rcpt.36` | Круглый разъём 36: розетка с квадратным фланцем | `metal.aluminium.matte` | 46 × 25,5 × 46 | thread 36, flange 46, barrel 23, nutDiameter 41, cable 16,2 |
| `hw.connector.round.insert.36` | Круглый разъём 36: изолятор | `polymer.black` | 32,9 × 0,8 × 32,9 | bore 33, face 23 |
| `hw.connector.round.plug.36` | Круглый разъём 36: вилка с прямым хвостовиком | `metal.aluminium.matte` | 41 × 72 × 41 | thread 36, flange 46, barrel 23, nutDiameter 41, cable 16,2 |
| `hw.connector.round.plugAngle.36` | Круглый разъём 36: вилка с угловым хвостовиком | `metal.aluminium.matte` | 60,69 × 71,81 × 41 | thread 36, flange 46, barrel 23, nutDiameter 41, cable 16,2 |
| `hw.connector.round.cap.36` | Круглый разъём 36: пылезащитный колпачок | `metal.aluminium.matte` | 43 × 24,8 × 39 | thread 36, flange 46, barrel 23, nutDiameter 41, cable 16,2 |
| `hw.connector.rect.rcpt.9` | Прямоугольный разъём на 9 контактов: розетка | `metal.aluminium.matte` | 30,9 × 7 × 12,5 | flangeWidth 30,9, flangeHeight 12,5, shroudWidth 16,9, holeSpacing 25,1 |
| `hw.connector.rect.insert.9` | Прямоугольный разъём на 9 контактов: изолятор | `polymer.black` | 15,64 × 1,2 × 6,8 | face 7,1 |
| `hw.connector.rect.plug.9` | Прямоугольный разъём на 9 контактов: вилка с кожухом | `metal.aluminium.matte` | 30,9 × 33,4 × 12,5 | flangeWidth 30,9, flangeHeight 12,5, shroudWidth 16,9, holeSpacing 25,1, cable 6,4 |
| `hw.connector.rect.rcpt.15` | Прямоугольный разъём на 15 контактов: розетка | `metal.aluminium.matte` | 39,2 × 7 × 12,5 | flangeWidth 39,2, flangeHeight 12,5, shroudWidth 25,2, holeSpacing 33,4 |
| `hw.connector.rect.insert.15` | Прямоугольный разъём на 15 контактов: изолятор | `polymer.black` | 23,94 × 1,2 × 6,8 | face 7,1 |
| `hw.connector.rect.plug.15` | Прямоугольный разъём на 15 контактов: вилка с кожухом | `metal.aluminium.matte` | 39,2 × 37,5 × 12,5 | flangeWidth 39,2, flangeHeight 12,5, shroudWidth 25,2, holeSpacing 33,4, cable 7 |
| `hw.connector.rect.rcpt.23` | Прямоугольный разъём на 23 контактов: розетка | `metal.aluminium.matte` | 50,3 × 7 × 12,5 | flangeWidth 50,3, flangeHeight 12,5, shroudWidth 36,3, holeSpacing 44,5 |
| `hw.connector.rect.insert.23` | Прямоугольный разъём на 23 контактов: изолятор | `polymer.black` | 35,04 × 1,2 × 6,8 | face 7,1 |
| `hw.connector.rect.plug.23` | Прямоугольный разъём на 23 контактов: вилка с кожухом | `metal.aluminium.matte` | 50,3 × 43,1 × 12,5 | flangeWidth 50,3, flangeHeight 12,5, shroudWidth 36,3, holeSpacing 44,5, cable 7 |
| `hw.connector.rect.rcpt.32` | Прямоугольный разъём на 32 контактов: розетка | `metal.aluminium.matte` | 61,3 × 7 × 12,5 | flangeWidth 61,3, flangeHeight 12,5, shroudWidth 47,3, holeSpacing 55,5 |
| `hw.connector.rect.insert.32` | Прямоугольный разъём на 32 контактов: изолятор | `polymer.black` | 46,04 × 1,2 × 6,8 | face 7,1 |
| `hw.connector.rect.plug.32` | Прямоугольный разъём на 32 контактов: вилка с кожухом | `metal.aluminium.matte` | 61,3 × 48,6 × 12,5 | flangeWidth 61,3, flangeHeight 12,5, shroudWidth 47,3, holeSpacing 55,5, cable 7 |
| `hw.connector.rect.jackpost` | Стойка прямоугольного разъёма | `metal.steel` | 4,8 × 6 × 5,54 | s 4,8, h 6 |
| `hw.connector.rect.jackscrew` | Винт-барашек прямоугольного разъёма | `metal.steel` | 6 × 5,9 × 6 | d 6 |

#### Штуцеры трубопроводов (20)

| Ключ | Название | Материал | Габарит X × Y × Z, мм | Размеры, мм |
|---|---|---|---|---|
| `hw.fitting.union.6` | Ниппельное соединение трубки 6 мм, прямое | `metal.steel` | 39,2 × 17 × 19,63 | tube 6, thread 12, nut 14, body 17, union 19,6, elbow 23, bulkhead 21,9 |
| `hw.fitting.elbow.6` | Уголок трубки 6 мм | `metal.steel` | 31,5 × 31,5 × 16,17 | tube 6, thread 12, nut 14, body 17, union 19,6, elbow 23, bulkhead 21,9 |
| `hw.fitting.tee.6` | Тройник трубки 6 мм | `metal.steel` | 46 × 31,5 × 16,17 | tube 6, thread 12, nut 14, body 17, union 19,6, elbow 23, bulkhead 21,9 |
| `hw.fitting.bulkhead.6` | Проходной штуцер трубки 6 мм | `metal.steel` | 17 × 21,9 × 19,63 | tube 6, thread 12, nut 14, body 17, union 19,6, elbow 23, bulkhead 21,9 |
| `hw.fitting.cap.6` | Проходной штуцер 6 мм с заглушкой | `metal.steel` | 17 × 21,1 × 19,63 | tube 6, thread 12, nut 14, body 17, union 19,6, elbow 23, bulkhead 21,9 |
| `hw.fitting.union.8` | Ниппельное соединение трубки 8 мм, прямое | `metal.steel` | 44,4 × 19 × 21,94 | tube 8, thread 14, nut 17, body 19, union 22,2, elbow 26, bulkhead 24,7 |
| `hw.fitting.elbow.8` | Уголок трубки 8 мм | `metal.steel` | 35,5 × 35,5 × 19,63 | tube 8, thread 14, nut 17, body 19, union 22,2, elbow 26, bulkhead 24,7 |
| `hw.fitting.tee.8` | Тройник трубки 8 мм | `metal.steel` | 52 × 35,5 × 19,63 | tube 8, thread 14, nut 17, body 19, union 22,2, elbow 26, bulkhead 24,7 |
| `hw.fitting.bulkhead.8` | Проходной штуцер трубки 8 мм | `metal.steel` | 19 × 24,7 × 21,94 | tube 8, thread 14, nut 17, body 19, union 22,2, elbow 26, bulkhead 24,7 |
| `hw.fitting.cap.8` | Проходной штуцер 8 мм с заглушкой | `metal.steel` | 19 × 23,9 × 21,94 | tube 8, thread 14, nut 17, body 19, union 22,2, elbow 26, bulkhead 24,7 |
| `hw.fitting.union.10` | Ниппельное соединение трубки 10 мм, прямое | `metal.steel` | 48,2 × 22 × 25,4 | tube 10, thread 16, nut 19, body 22, union 24,1, elbow 28,5, bulkhead 26,7 |
| `hw.fitting.elbow.10` | Уголок трубки 10 мм | `metal.steel` | 39,5 × 39,5 × 21,94 | tube 10, thread 16, nut 19, body 22, union 24,1, elbow 28,5, bulkhead 26,7 |
| `hw.fitting.tee.10` | Тройник трубки 10 мм | `metal.steel` | 57 × 39,5 × 21,94 | tube 10, thread 16, nut 19, body 22, union 24,1, elbow 28,5, bulkhead 26,7 |
| `hw.fitting.bulkhead.10` | Проходной штуцер трубки 10 мм | `metal.steel` | 22 × 26,7 × 25,4 | tube 10, thread 16, nut 19, body 22, union 24,1, elbow 28,5, bulkhead 26,7 |
| `hw.fitting.cap.10` | Проходной штуцер 10 мм с заглушкой | `metal.steel` | 22 × 25,9 × 25,4 | tube 10, thread 16, nut 19, body 22, union 24,1, elbow 28,5, bulkhead 26,7 |
| `hw.fitting.union.12` | Ниппельное соединение трубки 12 мм, прямое | `metal.steel` | 53,4 × 24 × 27,71 | tube 12, thread 18, nut 22, body 24, union 26,7, elbow 31,5, bulkhead 29,4 |
| `hw.fitting.elbow.12` | Уголок трубки 12 мм | `metal.steel` | 43,5 × 43,5 × 25,4 | tube 12, thread 18, nut 22, body 24, union 26,7, elbow 31,5, bulkhead 29,4 |
| `hw.fitting.tee.12` | Тройник трубки 12 мм | `metal.steel` | 63 × 43,5 × 25,4 | tube 12, thread 18, nut 22, body 24, union 26,7, elbow 31,5, bulkhead 29,4 |
| `hw.fitting.bulkhead.12` | Проходной штуцер трубки 12 мм | `metal.steel` | 24 × 29,4 × 27,71 | tube 12, thread 18, nut 22, body 24, union 26,7, elbow 31,5, bulkhead 29,4 |
| `hw.fitting.cap.12` | Проходной штуцер 12 мм с заглушкой | `metal.steel` | 24 × 28,6 × 27,71 | tube 12, thread 18, nut 22, body 24, union 26,7, elbow 31,5, bulkhead 29,4 |

#### Хомуты и скобы (21)

| Ключ | Название | Материал | Габарит X × Y × Z, мм | Размеры, мм |
|---|---|---|---|---|
| `hw.clamp.p.6` | Хомут с подкладкой под трубу 6 мм | `metal.steel` | 9,5 × 9,6 × 20,8 | tube 6, width 9,5, axisHeight 4,8, screwOffset 10,5 |
| `hw.clamp.p.cushion.6` | Подкладка хомута 6 мм | `polymer.rubber` | 10,7 × 8 × 8 | tube 6, cushion 1 |
| `hw.clamp.saddle.6` | Скоба под трубу 6 мм | `metal.steel` | 10 × 7 × 30,2 | tube 6, width 10, axisHeight 3, screwOffset 9,6 |
| `hw.clamp.p.8` | Хомут с подкладкой под трубу 8 мм | `metal.steel` | 9,5 × 11,6 × 22,8 | tube 8, width 9,5, axisHeight 5,8, screwOffset 11,5 |
| `hw.clamp.p.cushion.8` | Подкладка хомута 8 мм | `polymer.rubber` | 10,7 × 10 × 10 | tube 8, cushion 1 |
| `hw.clamp.saddle.8` | Скоба под трубу 8 мм | `metal.steel` | 10 × 9 × 32,2 | tube 8, width 10, axisHeight 4, screwOffset 10,6 |
| `hw.clamp.p.10` | Хомут с подкладкой под трубу 10 мм | `metal.steel` | 9,5 × 13,6 × 24,8 | tube 10, width 9,5, axisHeight 6,8, screwOffset 12,5 |
| `hw.clamp.p.cushion.10` | Подкладка хомута 10 мм | `polymer.rubber` | 10,7 × 12 × 12 | tube 10, cushion 1 |
| `hw.clamp.saddle.10` | Скоба под трубу 10 мм | `metal.steel` | 10 × 11 × 34,2 | tube 10, width 10, axisHeight 5, screwOffset 11,6 |
| `hw.clamp.p.12` | Хомут с подкладкой под трубу 12 мм | `metal.steel` | 9,5 × 15,6 × 26,8 | tube 12, width 9,5, axisHeight 7,8, screwOffset 13,5 |
| `hw.clamp.p.cushion.12` | Подкладка хомута 12 мм | `polymer.rubber` | 10,7 × 14 × 14 | tube 12, cushion 1 |
| `hw.clamp.saddle.12` | Скоба под трубу 12 мм | `metal.steel` | 10 × 13 × 36,2 | tube 12, width 10, axisHeight 6, screwOffset 12,6 |
| `hw.clamp.p.16` | Хомут с подкладкой под трубу 16 мм | `metal.steel` | 12,7 × 21 × 33,6 | tube 16, width 12,7, axisHeight 10,5, screwOffset 16,85 |
| `hw.clamp.p.cushion.16` | Подкладка хомута 16 мм | `polymer.rubber` | 13,9 × 19 × 19 | tube 16, cushion 1,5 |
| `hw.clamp.saddle.16` | Скоба под трубу 16 мм | `metal.steel` | 14 × 17,2 × 40,4 | tube 16, width 14, axisHeight 8, screwOffset 14,7 |
| `hw.clamp.p.20` | Хомут с подкладкой под трубу 20 мм | `metal.steel` | 12,7 × 25 × 37,6 | tube 20, width 12,7, axisHeight 12,5, screwOffset 18,85 |
| `hw.clamp.p.cushion.20` | Подкладка хомута 20 мм | `polymer.rubber` | 13,9 × 23 × 23 | tube 20, cushion 1,5 |
| `hw.clamp.saddle.20` | Скоба под трубу 20 мм | `metal.steel` | 14 × 21,2 × 44,4 | tube 20, width 14, axisHeight 10, screwOffset 16,7 |
| `hw.clamp.p.25` | Хомут с подкладкой под трубу 25 мм | `metal.steel` | 12,7 × 30 × 42,6 | tube 25, width 12,7, axisHeight 15, screwOffset 21,35 |
| `hw.clamp.p.cushion.25` | Подкладка хомута 25 мм | `polymer.rubber` | 13,9 × 28 × 28 | tube 25, cushion 1,5 |
| `hw.clamp.saddle.25` | Скоба под трубу 25 мм | `metal.steel` | 14 × 26,2 × 49,4 | tube 25, width 14, axisHeight 12,5, screwOffset 19,2 |

#### Стяжки и бандажи (10)

| Ключ | Название | Материал | Габарит X × Y × Z, мм | Размеры, мм |
|---|---|---|---|---|
| `hw.tie.strap.6` | Стяжка на жгут 6 мм | `polymer.white` | 4,1 × 11,6 × 8,5 | bundle 6, width 2,5 |
| `hw.tie.lacing.6` | Бандаж из нити на жгут 6 мм | `fabric.beige` | 2,05 × 7,98 × 7,6 | bundle 6, cord 0,8, turns 2 |
| `hw.tie.strap.10` | Стяжка на жгут 10 мм | `polymer.white` | 4,1 × 15,6 × 12 | bundle 10, width 2,5 |
| `hw.tie.lacing.10` | Бандаж из нити на жгут 10 мм | `fabric.beige` | 2,05 × 11,98 × 11,6 | bundle 10, cord 0,8, turns 2 |
| `hw.tie.strap.16` | Стяжка на жгут 16 мм | `polymer.white` | 5,2 × 23,13 × 18,2 | bundle 16, width 3,6 |
| `hw.tie.lacing.16` | Бандаж из нити на жгут 16 мм | `fabric.beige` | 2,56 × 18,47 × 18 | bundle 16, cord 1, turns 2 |
| `hw.tie.strap.25` | Стяжка на жгут 25 мм | `polymer.white` | 5,2 × 32,13 × 27,2 | bundle 25, width 3,6 |
| `hw.tie.lacing.25` | Бандаж из нити на жгут 25 мм | `fabric.beige` | 3,3 × 27,47 × 27 | bundle 25, cord 1, turns 3 |
| `hw.tie.strap.40` | Стяжка на жгут 40 мм | `polymer.white` | 6,4 × 48,89 × 42,6 | bundle 40, width 4,8 |
| `hw.tie.lacing.40` | Бандаж из нити на жгут 40 мм | `fabric.beige` | 3,3 × 42,47 × 42 | bundle 40, cord 1, turns 3 |

#### Петли, замки, ручки (11)

| Ключ | Название | Материал | Габарит X × Y × Z, мм | Размеры, мм |
|---|---|---|---|---|
| `hw.hinge.piano.100` | Петля рояльная 100 мм | `metal.steel` | 100 × 3,2 × 32 | length 100, leafWidth 16, knuckleDiameter 3,2 |
| `hw.hinge.piano.200` | Петля рояльная 200 мм | `metal.steel` | 200 × 3,2 × 32 | length 200, leafWidth 16, knuckleDiameter 3,2 |
| `hw.hinge.piano.400` | Петля рояльная 400 мм | `metal.steel` | 400 × 3,2 × 32 | length 400, leafWidth 16, knuckleDiameter 3,2 |
| `hw.hinge.butt.40` | Петля карточная 40 мм | `metal.steel` | 42,6 × 5 × 36 | length 40, leafWidth 18, knuckleDiameter 5 |
| `hw.hinge.butt.60` | Петля карточная 60 мм | `metal.steel` | 63,2 × 6 × 54 | length 60, leafWidth 27, knuckleDiameter 6 |
| `hw.latch.draw` | Замок рычажный натяжной | `metal.steel` | 56,94 × 9,55 × 16 | length 60, width 16, height 10, keeperOffset 36 |
| `hw.latch.keeper` | Ответная часть рычажного замка | `metal.steel` | 12 × 3 × 13,6 | length 60, width 16 |
| `hw.handle.u.60` | Скоба-ручка, пролёт 60 мм | `metal.aluminium.matte` | 72 × 25 × 12 | span 60, height 25, diameter 6 |
| `hw.handle.u.100` | Скоба-ручка, пролёт 100 мм | `metal.aluminium.matte` | 116 × 32 × 16 | span 100, height 32, diameter 8 |
| `hw.handle.u.150` | Скоба-ручка, пролёт 150 мм | `metal.aluminium.matte` | 170 × 38 × 20 | span 150, height 38, diameter 10 |
| `hw.handle.u.250` | Скоба-ручка, пролёт 250 мм | `metal.aluminium.matte` | 274 × 45 × 24 | span 250, height 45, diameter 12 |

#### Органы управления на панелях (11)

| Ключ | Название | Материал | Габарит X × Y × Z, мм | Размеры, мм |
|---|---|---|---|---|
| `hw.knob.fluted.12` | Ручка рифлёная ⌀12 мм с риской | `polymer.black` | 12 × 12,4 × 12 | diameter 12, height 12 |
| `hw.knob.fluted.20` | Ручка рифлёная ⌀20 мм с риской | `polymer.black` | 20 × 15,4 × 20 | diameter 20, height 15 |
| `hw.knob.skirt.30` | Ручка с юбкой ⌀30 мм | `polymer.black` | 30 × 16,4 × 30 | diameter 18, height 16, skirtDiameter 30 |
| `hw.knob.skirt.40` | Ручка с юбкой ⌀40 мм | `polymer.black` | 40 × 20,4 × 40 | diameter 24, height 20, skirtDiameter 40 |
| `hw.switch.toggle` | Тумблер (рычажок к +X) | `metal.steel` | 14 × 25,05 × 16,17 | bushing 12, lever 16 |
| `hw.switch.toggle.guard` | Защитная скоба тумблера | `metal.steel` | 14 × 22 × 18 | spacing 13, height 22 |
| `hw.button.bezel` | Кнопка: ободок | `metal.steel` | 15 × 3,2 × 15 | diameter 15, height 3,2 |
| `hw.button.cap` | Кнопка: толкатель | `polymer.black` | 9,4 × 5 × 9,4 | diameter 9,4, height 5 |
| `hw.lamp.bezel` | Сигнальная лампа: корпус | `metal.steel` | 14 × 7 × 16,17 | diameter 12, height 7 |
| `hw.lamp.lens` | Сигнальная лампа: линза | `glass.lens` | 8,8 × 3,2 × 8,8 | diameter 8,8, top 8,4 |
| `hw.fuse.cap` | Держатель предохранителя: колпачок | `polymer.black` | 12 × 14,8 × 12 | diameter 12, height 14 |

## 6. Как добавить прототип

**Фурнитура каталога** (повторяющаяся мелочь одного материала):

1. Генератор — в `src/kit/hardware.ts`: функция `(builder, options)` или `(builder, dims, lod)`,
   строящая одну замкнутую сетку в системе прототипа (раздел 2.2) с развёрткой в метрах и уровнями
   детализации 0–3. Размеры — параметрами, ряд типоразмеров — константой `*_SIZES` и функцией
   `*Dims(size)` в метрах. Проверка входа — `positive`, `nonNegative`, `lessThan` из `check.ts`.
2. Строка каталога — в подходящей функции `fastenerSpecs()`, `connectorSpecs()`, `fittingSpecs()`,
   `clampSpecs()`, `hingeAndHandleSpecs()` или `panelSpecs()` в `src/craft/hardware.ts`:

   ```ts
   make(
     HW.myPart(size),                       // ключ hw.<семейство>.<вид>.<размер>
     'fastener',                            // семейство: второе слово ключа
     { ru: 'Название', en: 'Name' },
     M_STEEL,                               // один материал на прототип
     roundBox(r, 0, h),                     // габарит на уровне 0, м — без построения сетки
     { d: …, h: … },                        // основные размеры, м
     (b, lod) => K.myPart(b, { …, lod }),   // генератор
     h,                                     // stackHeight — если на деталь можно ставить следующую
   )
   ```

   Ключ — в объект `HW`, типоразмер — в тип аргумента. Регистрация (`registerHardware`) подхватит
   строку сама.
3. Тесты `tests/kit-hardware.test.ts` проверят каждую строку `HARDWARE` без доработки: сетка замкнута
   на всех уровнях, габарит совпадает с `bounds` в пределах 2 % `size`, площадь развёртки — от 0,7 до
   1,4 площади поверхности, повторная сборка даёт ту же сетку, уровни не тяжелеют, бюджет треугольников
   (уровень 0 — не больше 2500, у вещей крупнее 0,1 м — 5000; уровень 1 — 600, уровни 2–3 — 300;
   у крепежа на уровнях 1 и 2 — 250 и 100). Новый вызов `HW` нужно добавить в список проверки
   «объект HW даёт ключи всех типоразмеров» — иначе тест заметит лишний прототип.
4. Образец — на доску витрины `src/craft/demo/hardware.ts` (семейство или новая панель), затем снимок
   (раздел 7).

**Прототип вне каталога** — сразу в реестр:

```ts
registerPrototype({ key: 'salyut7.antenna.whip', material: 'metal.steel', size: 0.6, build: (lod) => buildMesh((b) => …) })
```

Ключ уникален (повторная регистрация — ошибка), `size` — наибольший габарит в метрах (по нему
прототип отсекается на дальних уровнях), система — начало на посадочной поверхности, +Y — наружу.

## 7. Как посмотреть и снять деталь

Витрина открывается адресом сервера разработки (`npm run dev`) с параметрами:

```
?craft=kitdemo&sky=studio&fit=1&only=demo.plates&dir=0.5,0.6,0.8&lod=0
```

| Параметр | Значение |
|---|---|
| `craft` | аппарат из `src/craft/registry.ts`: `kitdemo` — витрина, `salyut7` — станция (по умолчанию) |
| `only` | показать только детали, идентификатор которых начинается с одной из строк (через запятую): группа `demo.shell`, `demo.paths`, `demo.plates`, `demo.hardware`, `demo.recipes` или образец, например `demo.plates.flange`, `demo.hardware.connectors`, `demo.recipes.pipeRun` |
| `fit` | `1` — поставить камеру так, чтобы показанное целиком попало в кадр |
| `dir` | направление от предмета к камере при `fit=1`, в системе аппарата: `x,y,z` |
| `lod` | уровень детализации `0`…`3` или `auto` (по умолчанию) |
| `sky` | `studio` — тёмный фон без Земли, свет «из-за плеча» камеры; `space` — орбита |
| `sun` | направление на источник света при `sky=studio`: `x,y,z` |
| `pos`, `tgt`, `fov` | положение камеры и точка, на которую она смотрит (м), вертикальный угол поля зрения (градусы) — вместо `fit` |
| `crop` | вырезка 1:1 из большого виртуального кадра: `vw,vh,x,y` — размер виртуального кадра и левый верхний угол вырезки в его пикселях; размер вырезки — `w×h` снимка. Так мелочь видна в полном разрешении |
| `backend` | `webgl2`, `webgpu` или `auto` |

Группы витрины стоят полосами вдоль Z через 4 м: shell — z = 0, paths — 4, plates — 8, hardware — 12,
recipes — 16; образцы группы идут вдоль +X.

Снимок — `tools/shots/shoot.cjs` (сам поднимает сервер разработки и браузер; на машине без
видеокарты — программный рендер):

```
node tools/shots/shoot.cjs --quiet --backend webgl2 --w 1280 --h 720 --out <каталог> --name <имя> \
  --params "craft=kitdemo&sky=studio&only=demo.plates&fit=1&dir=0.5,0.6,0.8&lod=0"
```

Кадр ложится в `<каталог>/<бэкенд>/<имя>.png`, отчёт — в `<каталог>/report.json`. Код завершения 0 —
кадры сняты без ошибок, 2 — есть ошибки страницы, тайм-ауты или сообщения об ошибках в консоли.
Браузеры запускаются строго по одному: программный рендер занимает все ядра, поэтому одновременно
запускать несколько съёмок нельзя. `--backend both` снимает обоими бэкендами, `--dist` — собранный
сайт из `dist/`.

Новую деталь проверяют так: образец на витрине, снимки на уровнях 0, 1 и 2 с двух направлений
(например, `dir=0.5,0.6,0.8` и `dir=-0.7,0.45,-0.55`), один снимок на `webgpu`; каждый кадр
просматривают глазами.

## 8. Известные ограничения

- **Имена параметров в основе набора.** `sweep` называет замкнутость пути `closedPath` (у `tube`
  и остальных — `closed`); сечения проката (`SectionOptions`) и `cheeseHeadSlot` называют скругление
  кромок `edgeRadius`, а не `bevel`. Переименование затронуло бы основу набора и всех её пользователей.
- **Диаметры и радиусы.** Генераторы фурнитуры и таблицы размеров принимают диаметры
  (`headDiameter`, `washerFaceDiameter` — как в стандартах), остальной набор — радиусы.
- **Градусы в `place.ts`.** `polar()` и `surfaceFrame()` принимают градусы, набор — радианы.
- **Направление развёртки.** У `lathe` и тел на нём ось u идёт по окружности, у `revolvedPanel`,
  `blanketPanel` и `bentPlate` — вдоль образующей. Текстура с выраженным направлением (анизотропия
  шлифованного металла, полосы) на корпусе из `lathe` и на панели из `revolvedPanel` окажется повёрнута
  на 90°; для таких материалов направление задаётся по детали (`anisotropyRotation`).
- **Умолчания `creaseAngle` различаются:** плиты — 50°, гнутый лист — 40°, трубы без гибов — 20°,
  `recomputeNormals` — 30°. Смысл везде один: излом круче этого угла — жёсткое ребро.
- **Мелкие отверстия на дальних уровнях.** Отверстия плит и листов строятся на всех уровнях: на уровне
  2 отверстие под заклёпку — шести- или восьмиугольник, хотя сама заклёпка уже не рисуется (прототипы
  мельче 8 мм пропадают с уровня 1, мельче 60 мм — с уровня 2). Отверстия, которые не видны издали,
  лучше не передавать генератору: `ctx.detail(2 * r) ? holes : []`.
- **Плоская фурнитура на кривой поверхности.** Прототипы плоские снизу: на корпусе малого радиуса
  длинная фурнитура поперёк образующей повисает краями на стрелку прогиба l²/(8R) — у рояльной петли
  400 мм на R = 1,45 м это 14 мм, у фланца разъёма 30 мм — 0,08 мм. Длинные вещи на корпусе ставят
  вдоль образующей.
- **Конус и произвольная образующая в `bentPlate`.** Лист точен вдоль образующей, а по окружности
  вдали от опорной точки `origin` растянут (отношение местного радиуса к радиусу касательного
  конуса). Кадры `unrolledToWorld` для такого листа берут с объектом, который вернул `bentPlate`
  (в нём `origin`), иначе — ошибка.
- **Стоимость `bentPlate`.** Лист разбивается почти равносторонними треугольниками с шагом из допуска
  стрелки по радиусу поверхности; длинная узкая полоса на малом радиусе на уровне 0 даёт много
  треугольников. Прямоугольную панель без отверстий дешевле строить `revolvedPanel`.
- **Повторный вход в `shell.ts`.** Генераторы модуля пользуются общими временными буферами, поэтому
  функция образующей (`GeneratrixFunction.r`) или `underlay` не должна сама вызывать генераторы
  `shell.ts` — это испортит внешний вызов. При обычном использовании это незаметно.
- **Зависимость от слоя аппаратов.** `path.ts` импортирует тип `GrabSegment` из `src/craft/part.ts` —
  единственная связь набора с аппаратами (только тип, в сборку не попадает).
- **Касающиеся жилы.** Одинаковые параллельные жилы `cableBundle` без зазора (`gap: 0`) касаются
  по образующим, и сетки получают общие рёбра; для чистой сетки задают зазор в несколько процентов
  радиуса.
- **Витрина без проверки описания.** `validateCraft` требует, чтобы идентификаторы деталей начинались
  с идентификатора аппарата (`kitdemo.`), а у витрины они начинаются с `demo.`; тест проверяет описание
  только у `salyut7`.
