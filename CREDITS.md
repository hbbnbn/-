# Источники и лицензии

Проект не использует чужих трёхмерных моделей и текстур, снятых с фотографий: геометрию и материалы
генерирует код этого репозитория. Ниже — всё стороннее, что входит в сборку или использовалось при работе.

## Библиотеки

| Что | Версия | Лицензия | Для чего |
|---|---|---|---|
| [three.js](https://threejs.org/) | 0.187.0 | MIT | Рендер (WebGPU и WebGL2), математика |
| [satellite.js](https://github.com/shashwatak/satellite-js) | 7.2.0 | MIT | Модель движения SGP4 для исторических орбитальных элементов |
| [@takram/three-atmosphere](https://github.com/takram-design-engineering/three-geospatial) | 0.19.1 | MIT; в составе — код Э. Брюнетона и INRIA (BSD-3), Epic Games (MIT), Intel (Apache-2.0), tiny-invariant 1.3.3 (MIT) | Атмосферное рассеяние (модель Брюнетона): небо, свет атмосферы для Земли, воздушная перспектива. Копия с заплатками в `vendor/takram/` |
| [@takram/three-geospatial](https://github.com/takram-design-engineering/three-geospatial) | 0.9.1 | MIT; в составе — код Sony Interactive Entertainment (Apache-2.0), tiny-invariant 1.3.3 и @petamoriken/float16 3.9.3 (MIT) | Общие узлы и эллипсоид для three-atmosphere. Копия с заплатками в `vendor/takram/` |

Инструменты разработки (в сборку не входят): TypeScript (Apache-2.0), Vite (MIT), Vitest (MIT), Playwright (Apache-2.0).

## Данные

| Что | Источник | Права | Где лежит |
|---|---|---|---|
| Орбитальные элементы «Салюта-7» (объект 13138), 19.04.1982 – 07.02.1991 | Архив Дж. Макдауэлла, planet4589.org/space/elements/13100/S13138; сами элементы — Космическое командование США | Общественное достояние (данные правительства США) | `public/assets/data/salyut7-elements.bin`, готовится скриптом `tools/data/build-elements.mjs` |

Данные о Земле, Луне и звёздах (NASA, общественное достояние) будут перечислены здесь по мере добавления.

## Справочные материалы

Сведения о станции, кораблях и выходах в открытый космос собраны в досье `docs/research/` со ссылками
на источники в каждом досье. Фотографии и чертежи используются только как эталон для сравнения и в
репозиторий не входят.

## Формулы и методы

- Юлианская дата, звёздное время, положения Солнца и Луны: J. Meeus, «Astronomical Algorithms», 2-е изд.;
  ряды невысокой точности из «Astronomical Almanac».
- Экспозиция в фотографических единицах: S. Lagarde, C. de Rousiers, «Moving Frostbite to Physically Based
  Rendering», 2014.
