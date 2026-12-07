# takram: атмосфера для WebGPU (вендоренная копия)

Модель атмосферного рассеяния Брюнетона из пакетов takram, вход `/webgpu` (TSL, работает на обоих
бэкендах `WebGPURenderer`). Почему копия, а не зависимость из npm: на three.js r187 пакет без
заплаток падает при импорте, а во время работы скачивает файлы с чужого сервера (правило 8).
Разбор — в досье 05, раздел 4.

| Пакет | Версия | Архив npm | Размер архива | SHA-256 архива |
|---|---|---|---|---|
| @takram/three-atmosphere | 0.19.1 | `takram-three-atmosphere-0.19.1.tgz` | 24 339 745 байт | `7fc3ce70d350bb66a7ea6ef63d57ab46fa94cedf30162c4c02be467c60d79649` |
| @takram/three-geospatial | 0.9.1 | `takram-three-geospatial-0.9.1.tgz` | 203 020 байт | `f755ca3579f76e036938d329f4eef24e95d6ac5af82cf5718a55533bac2bd53d` |

Контрольные суммы совпадают с `dist.integrity` реестра npm (sha512
`k/QAgED7bMkjVzHiBu2QD1Cqg5lcgHLc8vxVeiTTzUE+glZcZOXTjjvi74yjb+eKQHW5wh1WL/DjxVvluAQU0Q==` и
`fB7DAW0afN87e0/CcgZYVkF76yI0SXaRcVuT7M6+5vLZ8ySfJ7br2ceni37GVyY7zO1sLMBtoaMCH1mal/Zf9Q==`).
Исходники: https://github.com/takram-design-engineering/three-geospatial, метки `atmosphere@0.19.1` и
`core@0.9.1` (обе — коммит `2edc360409d64e4bc0559e2f29170bcb15db495f`); файлы LICENSE взяты оттуда же
(в архивах npm их нет).

## Что лежит

| Файл | Откуда |
|---|---|
| `three-atmosphere/build/webgpu.js`, `shared2.js` | `package/build/` архива three-atmosphere + заплатки |
| `three-geospatial/build/webgpu.js`, `index.js`, `shared.js`, `shared2.js`, `shared3.js` | `package/build/` архива three-geospatial + заплатки |
| `three-atmosphere/LICENSE` | `packages/atmosphere/LICENSE`: MIT (Shota Matsuda, 2024) и лицензии заимствований — BSD-3 (Eric Bruneton, 2017; INRIA, 2008), MIT (Epic Games, 2020), Apache-2.0 (Intel, 2017; полный текст Apache-2.0 там же) |
| `three-geospatial/LICENSE` | `packages/core/LICENSE`: MIT (Shota Matsuda, 2024), Apache-2.0 (Sony Interactive Entertainment, 2023) |
| `THIRD-PARTY-NOTICES.txt` | лицензии кода, встроенного сборщиком takram: tiny-invariant 1.3.3, @petamoriken/float16 3.9.3 (обе MIT) |
| `three-atmosphere/build/webgpu.d.ts`, `three-geospatial/build/index.d.ts` | объявления типов, написаны здесь вручную для используемой части (типы из пакета ссылаются на React и на `@takram/*`) |
| `patches/*.patch` | заплатки, единый формат `diff -u`, пути от этого каталога |
| `vendor.mjs` | пересборка из архивов и проверка |
| `netcheck.cjs` | журнал запросов страницы с атмосферой: нет обращений к чужим хостам и к файлам takram |

Взяты только файлы, которые нужны входу `/webgpu`; остальные сборки пакетов (GLSL, React) не нужны.

## Заплатки

Накладываются по порядку имён. Три из них — заплатки досье 05 (раздел 4.3), две нужны только для
вендоринга.

| Файл | Что делает |
|---|---|
| `00-vendor-imports.patch` | Импорты `@takram/three-geospatial` → относительные пути к соседнему каталогу; `three/src/nodes/core/NodeUtils.js` → `NodeUtils` из `three/webgpu` (иначе в сборку попадают вторые копии классов three из `src/`); убраны ссылки на карты исходников, которых здесь нет |
| `01-struct-layout.patch` | Досье 05: с r185 `struct()` возвращает Proxy без `.layout` — без заплатки импорт падает (`Cannot read properties of undefined (reading 'name')`, затем `Unsupported layout type`) |
| `02-luminance-scale-uniform.patch` | Досье 05: `luminanceScale` из константы 1,3207e-5 стал uniform `atmosphereContext.luminanceScaleUniform` — экспозиция приложения управляет небом во время работы |
| `03-local-assets.patch` | Досье 05: адреса `stars.bin` и `stbn.bin` — не media.githubusercontent.com, а `${import.meta.env.BASE_URL}assets/takram/…` (сайт живёт в подкаталоге) |
| `04-tempnode.patch` | В r187 `TempNode` устарел и пишет предупреждение в консоль при каждом создании узла (съёмка считает предупреждения ошибками); подставлен тот же класс без предупреждения |

Файлы `stars.bin` и `stbn.bin` в сайт не входят: `FarEnvironment` (`src/space/environment.ts`)
не берёт у takram звёзды, Солнце и Луну (их рисуют свои части) и выключает `raymarchScattering`
(шумовая текстура STBN), поэтому эти файлы не запрашиваются. Если они понадобятся, их место —
`public/assets/takram/`; у `stbn.bin` лицензия не установлена (досье 05, раздел 7). В собранном
сайте адреса из заплатки 03 становятся относительными (`./assets/takram/stars.bin`): проверено
сборкой страницы лаборатории с `base: './'`.

Проверка запросов — `node vendor/takram/netcheck.cjs` (браузер с программным рендером: на общей
машине — под той же блокировкой, что съёмка кадров). Скрипт поднимает сервер разработки на
127.0.0.1, открывает `lab/sky.html` (проверочная Земля со светом атмосферы, воздушная перспектива,
пластины у камеры) на обоих бэкендах, пропускает только запросы к 127.0.0.1, а остальные обрывает и
записывает. Итог прогона 7 декабря 2026 года (параметры по умолчанию, 640×360): на WebGL2 и на
WebGPU — по 43 запроса, все к 127.0.0.1 (модули страницы и `assets/data/salyut7-elements.bin`);
к чужим хостам и к `assets/takram/` — ни одного; кадр готов на заказанном бэкенде, код завершения 0.

## Пересборка и проверка

```sh
npm pack @takram/three-atmosphere@0.19.1 @takram/three-geospatial@0.9.1 --pack-destination /tmp/takram
node vendor/takram/vendor.mjs /tmp/takram --check   # сравнить с тем, что лежит здесь
node vendor/takram/vendor.mjs /tmp/takram           # записать заново
```

Скрипт проверяет SHA-256 архивов, распаковывает нужные файлы (только встроенными модулями Node,
ничего из архива не исполняется) и накладывает заплатки строго, без сдвигов контекста. Те же
заплатки накладываются и обычной командой из распакованного архива:

```sh
mkdir -p /tmp/takram/x/three-atmosphere /tmp/takram/x/three-geospatial
tar -xzf /tmp/takram/takram-three-atmosphere-0.19.1.tgz -C /tmp/takram/x/three-atmosphere --strip-components=1
tar -xzf /tmp/takram/takram-three-geospatial-0.9.1.tgz -C /tmp/takram/x/three-geospatial --strip-components=1
cd /tmp/takram/x && for p in <репозиторий>/vendor/takram/patches/*.patch; do patch -p1 < "$p"; done
```

Переход на новую версию: поменять версии, имена архивов и SHA-256 в `vendor.mjs` и в этой таблице,
запустить скрипт; если заплатка не легла — поправить её по новой сборке (`diff -u` старого и нового
файла) и перепроверить кадрами `lab/sky.html` на обоих бэкендах и журналом запросов (`netcheck.cjs`).
