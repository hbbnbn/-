# Команды

Только Node 24: каждую команду начинать с `export PATH=/opt/node24/bin:$PATH` (`node` по умолчанию — 22, он не подходит).

```bash
npm ci                 # зависимости
npm run check          # типы (svelte-check, tsc), линтер, самопроверка правил линтера и check:floor, порядок версий
npm test               # vitest: ядро, сервер, приложение
npm run build          # веб-сборка демо; рабочая — npm run build:work; сервер — npm run build:server
npm run check:floor    # после сборки: нет возможностей новее Chrome 98 / Safari 15.4 (только текущая dist)
npm run check:size     # после сборки: JS первого экрана ≤ 120 КБ gzip (только текущая dist)
npm run check:web      # обе веб-сборки по очереди (work, затем demo), каждая — check:floor и check:size; так в CI
npm run e2e            # Playwright (--trace off), Chromium из окружения; playwright install не запускать
npm run apk:demo       # APK «Тобол демо» → packages/app/dist-apk/; затем, не одновременно, npm run apk:work
tools/verify-apk.sh <apk> demo|work    # проверка готового APK
```

- APK: `export ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64`.
- Gradle — только с init-скриптом зеркала (Maven Central отвечает 429), `npm run apk:*` передаёт его сам:
  `cd packages/app/android && ./gradlew -I ../../../tools/gradle/maven-central-mirror.init.gradle.kts <задача>`.
- Эмулятор Android не запускать (нет KVM).
- Версия — только `packages/app/version.json`; `versionCode` только растёт.
