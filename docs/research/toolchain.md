# Сборка APK в окружении разработки: что проверено

> Проверка от 7 декабря 2026 года, выполнена в контейнере разработки (Linux x86_64, 4 ядра, 15 ГБ памяти,
> без аппаратной виртуализации, исходящий HTTPS — только через прокси окружения). Выжимка — `docs/FACTS.md`,
> раздел 10. Здесь — версии, команды, замеры и подводные камни.

## Кратко

- Подписанный release-APK на Capacitor 9 со Svelte 5 собирается здесь за 1–2 минуты с нуля и за секунды после
  правки веб-части. Подпись (схемы v2 и v3), выравнивание и манифест проверены инструментами SDK.
- Эмулятор Android здесь не работает (нет KVM): экраны проверяются в Chromium через Playwright, APK — статически.
- Два обязательных обхода: Node 24 первым в `PATH` и init-скрипт зеркала Maven Central для Gradle.

## Версии

| Что | Версия | Как проверено |
|---|---|---|
| Node.js | 24 (лежит в `/opt/node24/bin`; по умолчанию в окружении — 22) | Capacitor CLI 9.1.1 требует `node >= 24` |
| Java | OpenJDK 21 | сборка Gradle |
| Android SDK | платформа 37, build-tools 37.0.0, platform-tools 37 | `/opt/android-sdk` |
| Gradle (обёртка) | 9.8.2 | шаблон Capacitor 9 |
| Android Gradle Plugin | 9.4.1 | шаблон Capacitor 9 |
| `@capacitor/core`, `android`, `cli` | 9.1.1 | сборка |
| Плагины Capacitor | 9.0.x: app 9.0.2, browser 9.0.2, haptics 9.0.0, local-notifications 9.0.0, network 9.0.2, preferences 9.0.2, share 9.0.2, splash-screen 9.0.2, status-bar 9.0.2 | один release-APK со всеми |
| `@capacitor/geolocation` 9.0.0, `@capacitor/push-notifications` 9.0.2 | собираются, но тянут сервисы Google (`play-services-location`, `firebase-messaging`) | в первую версию не подключаются |
| `@capgo/background-geolocation` | 9.0.1 | собирается с AGP 9 |
| `@capacitor-community/background-geolocation` | 1.3.2 | **не собирается**: AGP 9 запрещает `proguard-android.txt` |
| Svelte | 5.60.x | `svelte-check` без ошибок |
| Vite / `@sveltejs/vite-plugin-svelte` | 8.4.x / 7.3.x | сборка |
| TypeScript | ~6.0.3 | `svelte-check` 4.7 поддерживает только TS 5 и 6 — TypeScript 7 не ставить |
| Vitest | 5.1.x | по реестру |
| Leaflet / `idb` | 1.9.4 / 8.0.4 | по реестру |
| Playwright | предустановлен в окружении | не переустанавливать |

Серверные пакеты (Fastify 5 и другие) сверяются с реестром (`npm view`) при создании каркаса.

## Рецепт

1. Окружение:
   ```bash
   export PATH=/opt/node24/bin:$PATH
   export ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk
   export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
   export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/build-tools/37.0.0:$PATH"
   ```
   `local.properties` не нужен и в репозиторий не кладётся.
2. Веб-часть: `npm run build` (Vite) → `npx cap sync android`.
3. Gradle — только с init-скриптом зеркала Maven Central (`tools/gradle/maven-central-mirror.init.gradle.kts`):
   ```bash
   cd android && ./gradlew -I ../tools/gradle/maven-central-mirror.init.gradle.kts assembleRelease
   ```
   Причина: все запросы контейнера идут с одного адреса, и Maven Central регулярно отвечает 429 «Too Many Requests».
   Скрипт подменяет `mavenCentral()` на зеркало Google (`https://maven-central.storage-download.googleapis.com/maven2/`)
   и добавляет настоящий Maven Central последним — для слишком свежих артефактов.
4. `android/gradle.properties` — добавить к шаблону:
   ```properties
   org.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g -Dfile.encoding=UTF-8
   org.gradle.parallel=true
   org.gradle.caching=true
   org.gradle.configuration-cache=true
   systemProp.org.gradle.internal.network.retry.max.attempts=6
   systemProp.org.gradle.internal.network.retry.initial.backOff=2000
   ```
   Прокси и хранилище сертификатов сюда не прописываются: их передаёт окружение через `JAVA_TOOL_OPTIONS`.
5. `android/app/build.gradle`:
   - подпись release из `android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`);
     файл и ключ — в `.gitignore`; `enableV2Signing = true`, `enableV3Signing = true`
     (при minSdk ≥ 24 по умолчанию включена только v2);
   - `minifyEnabled true` (R8, уже в шаблоне), `shrinkResources = true`;
   - `androidResources { localeFilters.addAll(['ru', 'en']) }` — убирает около 85 переводов AppCompat.
6. Проверка готового файла:
   ```bash
   apksigner verify --verbose --print-certs app-release.apk   # v2 и v3, отпечаток сертификата
   zipalign -c -P 16 -v 4 app-release.apk                     # выравнивание, страницы 16 КБ
   aapt2 dump badging app-release.apk                         # minSdk 26, target 37, разрешения
   ```

## Замеры

| Что | Время или размер |
|---|---|
| Первая сборка release (загрузка зависимостей) | 1 мин 24 с |
| Чистая сборка, холодный демон | 47 с |
| Чистая сборка, тёплый демон, после настройки `gradle.properties` | 17 с |
| С кэшем сборки / без изменений / после правки веб-части | 1–2 с |
| Release с 11 плагинами (первая) | 1 мин 53 с |
| `svelte-check` | 2,3 с |
| `vite build` пробного экрана | 0,2 с (JS 44,9 КБ, 18,5 КБ gzip) |
| APK: пустое приложение | 881 КБ |
| APK: 11 плагинов (с сервисами Google от geolocation и push) | 2,2 МБ |

## Подводные камни

- **Node 22 по умолчанию.** Capacitor CLI 9 на нём не запускается; `node:sqlite` на 22 выдаёт предупреждение
  об экспериментальности. Все команды — под Node 24 (`engines` и `engine-strict`).
- **Maven Central 429** — см. шаг 3; при пропуске скрипта сборка падает случайным образом.
- **AGP 9 и старые плагины.** Плагин, который в своём `build.gradle` ссылается на `proguard-android.txt`, не собирается
  вовсе (так падает `@capacitor-community/background-geolocation` 1.3.2). Перед добавлением любого стороннего плагина —
  пробная release-сборка.
- **Сервисы Google.** `@capacitor/geolocation` и `@capacitor/push-notifications` добавляют библиотеки Google
  и Firebase; на Huawei без сервисов Google они не работают, а APK растёт. В первой версии не подключаются.
- **Эмулятор.** Без KVM образ Android 14 грузится 4–7 минут, снимки экрана чёрные, система перезапускается.
  Пользоваться нельзя; допустима одна попытка не дольше часа (раздел 17.5 промта).
- **Схема подписи.** Без явного `enableV3Signing` APK подписан только по схеме v2.
- **Предупреждения JVM.** Окружение печатает строки `Picked up ...` в stderr каждой Java-программы — их нужно
  отфильтровать перед разбором вывода инструментов.

## Нативный вариант (проверен, не выбран)

Параллельно проверено, что здесь собирается нативное приложение на Kotlin и Jetpack Compose (AGP 9.5.3, Kotlin 2.5.0,
Compose BOM 2026.12.00): подписанный R8-APK 964 КБ, модульные тесты и снимки экранов через Robolectric и Roborazzi
работают. Не выбран: два отдельных клиента (Android и веб для iPhone и компьютера) вместо одного кода заметно
увеличили бы объём работы без выигрыша для пользователей этого проекта.
