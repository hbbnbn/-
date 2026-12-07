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

Текстуры и каталог звёзд готовит `npm run assets` (`tools/assets/`), в сборку сайта попадают только результаты и транскодер:

| Что | Версия | Лицензия | Для чего |
|---|---|---|---|
| [Basis Universal](https://github.com/BinomialLLC/basis_universal), транскодер (Binomial LLC) | из three.js 0.187.0 (`examples/jsm/libs/basis`) | Apache-2.0 | Распаковка KTX2 в браузере. Сборка копирует `basis_transcoder.js` и `.wasm` в `public/assets/env/basis/`, чтобы ничего не грузилось с чужих серверов. Вместе с ним `KTX2Loader` из three.js использует ktx-parse и zstddec (оба MIT; zstd — BSD) |
| [ktx2-encoder](https://github.com/gz65555/ktx2-encoder) (только при сборке данных) | 0.5.4 | MIT; в составе — кодировщик Basis Universal (Apache-2.0) | Упаковка текстур в KTX2: ETC1S для цвета, ночи и облаков, UASTC для карты нормалей Луны |

## Данные

| Что | Источник | Права | Где лежит |
|---|---|---|---|
| Орбитальные элементы «Салюта-7» (объект 13138), 19.04.1982 – 07.02.1991 | Архив Дж. Макдауэлла, planet4589.org/space/elements/13100/S13138; сами элементы — Космическое командование США | Общественное достояние (данные правительства США) | `public/assets/data/salyut7-elements.bin`, готовится скриптом `tools/data/build-elements.mjs` |
| Цвет поверхности Земли по месяцам 2004 г. (12 карт): основа Blue Marble Next Generation без рельефа | NASA Earth Observatory, Blue Marble: Next Generation (Reto Stöckli, NASA Goddard Space Flight Center), assets.science.nasa.gov | Снимки NASA — общественное достояние в США; поставщик просит указывать «NASA Earth Observatory» | `public/assets/env/base/earth/colour_01.ktx2` … `colour_12.ktx2`; готовит `tools/assets/build.mjs` по `tools/assets/manifest.json` |
| Огни городов ночью, Black Marble 2016 | NASA Earth Observatory, «Earth at Night / Black Marble 2016», Suomi NPP VIIRS (Miguel Román, NASA Goddard Space Flight Center; Joshua Stevens) | Снимки NASA — общественное достояние в США | `public/assets/env/base/earth/night.ktx2` |
| Облака (один снимок, 14.10.2015): прозрачность считается по снимку и основе Земли | NASA's Goddard Space Flight Center, SVS 30763 «Blue Marble 2015», Suomi NPP VIIRS | Материалы SVS — общественное достояние в США; указывать «NASA's Goddard Space Flight Center» | `public/assets/env/base/earth/clouds.ktx2` |
| Маска суши и воды (MODIS Terra L3, 2004) | NASA GIBS, слой MODIS_Terra_L3_Land_Water_Mask, плитки WMTS | Данные NASA EOSDIS без ограничений; GIBS просит фразу благодарности (ниже) | `public/assets/env/base/earth/water.ktx2` (Антарктида достроена по основе Blue Marble) |
| Карта света от Земли для Луны (малая, на ЦП) | Считается из карт цвета и облаков выше | — | `public/assets/env/base/earth/earthshine.bin` |
| Каталог ярких звёзд Yale BSC5 (9096 звёзд с положением) | NASA HEASARC, таблица heasarc_bsc5p; D. Hoffleit, W. H. Warren Jr. | Таблица HEASARC, `table_security = public` | `public/assets/env/base/sky/stars.bin` |
| Цвет Луны, LROC WAC | NASA's Scientific Visualization Studio, CGI Moon Kit (SVS 4720); данные LRO LROC | Материалы SVS — общественное достояние в США; указывать «NASA's Scientific Visualization Studio» | `public/assets/env/base/moon/colour.ktx2` |
| Рельеф Луны, LOLA | NASA's Scientific Visualization Studio, CGI Moon Kit (SVS 4720); данные LRO LOLA | То же | `public/assets/env/base/moon/normal.ktx2` (нормали по высотам) |

Благодарность GIBS: «We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).»

Не используются и в сборку не входят, пока нет решения владельца (правило 2 о лицензиях): рельеф суши и дна GEBCO_08 (сделан GEBCO, а не NASA; поэтому у Земли нет нормалей рельефа) и рассеянный Млечный Путь SVS «Deep Star Maps 2020» (построен в том числе по данным Gaia DR2). Оба источника записаны в `tools/assets/manifest.json` со статусом `pending-owner`.

## Справочные материалы

Сведения о станции, кораблях и выходах в открытый космос собраны в досье `docs/research/` со ссылками
на источники в каждом досье. Фотографии и чертежи используются только как эталон для сравнения и в
репозиторий не входят.

## Формулы и методы

- Юлианская дата, звёздное время, положения Солнца и Луны: J. Meeus, «Astronomical Algorithms», 2-е изд.;
  ряды невысокой точности из «Astronomical Almanac».
- Экспозиция в фотографических единицах: S. Lagarde, C. de Rousiers, «Moving Frostbite to Physically Based
  Rendering», 2014.
