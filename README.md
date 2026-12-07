# «Тобол»

Поездки и посылки Костанай — Курган — Тюмень: приложение для пассажиров, водителей и диспетчера.
Сейчас в репозитории каркас: инструменты, проверки и пустой первый экран. Что строим и почему —
[`docs/PROMPT.md`](docs/PROMPT.md), проверенные факты и рецепт сборки APK — [`docs/FACTS.md`](docs/FACTS.md).

## Состав

| Папка | Что |
|---|---|
| `packages/core` | Ядро: правила предметной области без сети, времени и случайности (`@tobol/core`) |
| `packages/server` | Сервер: Fastify 5 и `node:sqlite`, собирается в один файл `dist/server.mjs` |
| `packages/app` | Приложение: Svelte 5 + Vite; внутри `android/` — проект Capacitor 9 с двумя сборками |
| `e2e` | Сквозные проверки в Chromium (Playwright): телефон 390×844 и широкий экран 1440×900 |
| `tools` | Проверки сборки: нижняя граница браузеров, размер, версия, правила линтера, сборка и проверка APK |

## Что нужно

- Node.js 24 и новее (`engines` и `engine-strict` не дадут поставить зависимости на старом).
- Для APK: Java 21 и Android SDK (платформа 37, build-tools 37.0.0); переменные `ANDROID_HOME` и `JAVA_HOME`.

## Команды

```bash
npm ci                 # зависимости
npm run check          # типы, линтер, правила границ модулей, порядок версий
npm test               # тесты ядра, сервера и приложения
npm run build          # веб-сборка демо (рабочая — npm run build:work)
npm run check:floor    # нет возможностей новее Chrome 98 и Safari 15.4 (в текущей сборке)
npm run check:size     # JS первого экрана ≤ 120 КБ gzip (в текущей сборке)
npm run check:web      # обе веб-сборки по очереди с этими двумя проверками — так в CI
npm run e2e            # сквозные проверки (собирает приложение сам)
npm run build:server   # сервер одним файлом; запуск: npm run start --workspace @tobol/server
npm run apk:demo       # APK «Тобол демо» → packages/app/dist-apk/tobol-demo-<версия>.apk
npm run apk:work       # APK «Тобол»      → packages/app/dist-apk/tobol-<версия>.apk
```

Сервер слушает `127.0.0.1:8080`; переменные `PORT`, `HOST`, `DB_PATH` (по умолчанию `data/tobol.sqlite`).
Проверка живости: `GET /api/health` → `{"ok":true}`.

## Две сборки приложения

| | «Тобол демо» | «Тобол» |
|---|---|---|
| Пакет | `app.kktreis.demo` | `app.kktreis` |
| Веб-сборка | `vite build --mode demo` | `vite build --mode work` |
| Разрешения | `android/permissions-demo.txt` — без геопозиции, уведомлений и фоновой работы | `android/permissions-work.txt` |

Код сборок различается (режим — константа сборки), поэтому пороги проверяются у каждой: `npm run check:web`
и сборка APK. Веб-часть у сборок общая, поэтому APK собираются по очереди. `npm run apk:*` делает всё сам:
веб-сборка → `check:floor` и `check:size` → `npx cap sync android` → Gradle (с зеркалом Maven Central
из `tools/gradle/`) → `tools/verify-apk.sh` (подпись v2 и v3, выравнивание, пакет и версии, разрешения ровно
по списку, веб-сборка и конфигурация внутри, классы плагинов после R8, размер ≤ 8 МБ) → и только принятый APK
кладётся в `packages/app/dist-apk/`. Неудачная сборка `dist-apk/` не трогает.

## Версия и подпись

- Версия — только в `packages/app/version.json` (`versionName` и `versionCode`). `versionCode` только растёт:
  иначе новый APK не встанет поверх установленного. `npm run check` сверяет его с последним коммитом.
- Подпись release — из `packages/app/android/keystore.properties`:
  ```properties
  storeFile=/путь/к/ключу.p12
  storePassword=…
  keyAlias=…
  keyPassword=…
  ```
  Ни этот файл, ни ключ в репозиторий не попадают (`.gitignore`): репозиторий публичный. Без файла APK собирается
  неподписанным (`…-unsigned.apk`) — так работает CI; на телефон такой APK не ставится.
- Ключ создаётся один раз и не меняется никогда. Его отпечаток SHA-256 (не секрет) кладётся
  в `packages/app/android/release-cert.sha256` — тогда проверка APK падает, если он подписан другим ключом.
