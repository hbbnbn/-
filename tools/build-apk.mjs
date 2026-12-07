#!/usr/bin/env node
// Сборка APK одной из двух сборок (рецепт — docs/FACTS.md, раздел 10):
//   веб-сборка в режиме сборки → её пороги (нижняя граница браузеров, бюджет размера) → npx cap sync android →
//   gradlew assemble<Flavor>Release с init-скриптом зеркала Maven Central → tools/verify-apk.sh на выходе Gradle →
//   только принятый APK кладётся в packages/app/dist-apk/.
// Запуск: node tools/build-apk.mjs demo|work   (npm run apk:demo, npm run apk:work)
//
// Подпись — из packages/app/android/keystore.properties (в git не попадает). Нет файла — APK собирается
// неподписанным, получает суффикс -unsigned и проверяется без подписи: такой файл годится для проверки сборки (CI),
// но на телефон не ставится.
// Неудачная сборка packages/app/dist-apk/ не трогает: непроверенный APK туда не попадает, прежний остаётся,
// и сообщение об остановке говорит, что в dist-apk лежит не результат этого запуска.
// Веб-часть у сборок общая (android/app/src/main/assets/public), поэтому две сборки нельзя запускать одновременно.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FLAVORS = {
  demo: { gradleTask: ':app:assembleDemoRelease', fileBase: (version) => `tobol-demo-${version}` },
  work: { gradleTask: ':app:assembleWorkRelease', fileBase: (version) => `tobol-${version}` },
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appDir = path.join(root, 'packages/app');
const androidDir = path.join(appDir, 'android');
const initScript = path.join(root, 'tools/gradle/maven-central-mirror.init.gradle.kts');
const keystoreProperties = path.join(androidDir, 'keystore.properties');
const rel = (p) => path.relative(root, p);

/** Что сказать о packages/app/dist-apk, если сборка остановится (задаётся, когда известно имя APK). */
let distNote = '';

function die(message) {
  console.error(`\nСборка APK остановлена: ${message}`);
  if (distNote !== '') console.error(distNote);
  process.exit(1);
}

const flavor = process.argv[2];
if (process.argv.length !== 3 || !Object.hasOwn(FLAVORS, flavor)) {
  console.error('Запуск: node tools/build-apk.mjs demo|work');
  process.exit(2);
}
const { gradleTask, fileBase } = FLAVORS[flavor];

const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor < 24) die(`нужен Node.js 24 или новее, запущен ${process.versions.node} (export PATH=/opt/node24/bin:$PATH).`);
const sdk = process.env['ANDROID_HOME'] ?? process.env['ANDROID_SDK_ROOT'];
if (sdk === undefined || !existsSync(sdk)) die('не задан ANDROID_HOME (или ANDROID_SDK_ROOT) с Android SDK.');
if (!existsSync(initScript)) die(`нет ${rel(initScript)}: без зеркала Maven Central Gradle получает 429.`);

const { versionName } = JSON.parse(readFileSync(path.join(appDir, 'version.json'), 'utf8'));
const signedBuild = existsSync(keystoreProperties);

const distDir = path.join(appDir, 'dist-apk');
const base = fileBase(versionName);
const finalApk = path.join(distDir, `${base}${signedBuild ? '' : '-unsigned'}.apk`);
const otherApk = path.join(distDir, `${base}${signedBuild ? '-unsigned' : ''}.apk`); // тот же APK с другой подписью
distNote = existsSync(finalApk)
  ? `${rel(finalApk)} не изменён: это прежний APK (${statSync(finalApk).mtime.toLocaleString('ru-RU')}), не от этого запуска.`
  : `${rel(finalApk)} не создан: непроверенный APK в ${rel(distDir)} не кладётся.`;

const timings = [];
function step(title, command, args, options = {}) {
  console.log(`\n▶ ${title}: ${command} ${args.join(' ')}`);
  const started = process.hrtime.bigint();
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  const seconds = Number(process.hrtime.bigint() - started) / 1e9;
  timings.push({ title, seconds });
  if (result.error !== undefined) die(`${title}: ${result.error.message}`);
  if (result.status !== 0) die(`${title}: код выхода ${result.status ?? result.signal}.`);
}

console.log(`Сборка APK «${flavor}», версия ${versionName}, ${signedBuild ? 'с подписью из android/keystore.properties' : 'БЕЗ ПОДПИСИ (нет android/keystore.properties)'}.`);

step(`веб-сборка (режим ${flavor})`, 'npm', ['run', `build:${flavor}`], { cwd: appDir });
// Веб-часть APK проходит те же пороги, что и веб-версия: у каждого режима свой код (BUILD_MODE — константа сборки).
step('нижняя граница браузеров', process.execPath, [path.join(root, 'tools/check-browser-floor.mjs')], { cwd: root });
step('бюджет размера', process.execPath, [path.join(root, 'tools/check-size.mjs')], { cwd: root });
step('перенос в Android', 'npx', ['cap', 'sync', 'android'], {
  cwd: appDir,
  env: { ...process.env, CAP_TELEMETRY_DISABLED: '1' },
});

// Веб-часть общая для двух сборок: убедиться, что в Android лежит сборка нужного режима.
const syncedHtml = readFileSync(path.join(androidDir, 'app/src/main/assets/public/index.html'), 'utf8');
if (!syncedHtml.includes(`<meta name="tobol-mode" content="${flavor}"`)) {
  die(`в android/app/src/main/assets/public лежит веб-сборка не режима «${flavor}» — не запущена ли параллельно другая сборка?`);
}

// Старые файлы этой сборки убираются, чтобы не принять прошлый APK за новый.
const outputDir = path.join(androidDir, 'app/build/outputs/apk', flavor, 'release');
rmSync(outputDir, { recursive: true, force: true });
step(`Gradle ${gradleTask}`, './gradlew', ['-I', initScript, gradleTask], { cwd: androidDir });

const metadataPath = path.join(outputDir, 'output-metadata.json');
if (!existsSync(metadataPath)) die(`Gradle не оставил ${rel(metadataPath)}.`);
const metadata = JSON.parse(readFileSync(metadataPath, 'utf8'));
const outputs = metadata.elements ?? [];
if (outputs.length !== 1) die(`ожидался один APK в ${rel(outputDir)}, найдено: ${outputs.length}.`);
const builtApk = path.join(outputDir, outputs[0].outputFile);
const builtUnsigned = builtApk.endsWith('-unsigned.apk');
if (signedBuild && builtUnsigned) die('android/keystore.properties есть, а Gradle собрал неподписанный APK — проверьте app/build.gradle.');
if (!signedBuild && !builtUnsigned) die('android/keystore.properties нет, а APK назван подписанным — проверьте app/build.gradle.');

// Проверяется выход Gradle: в dist-apk попадает только APK, который принял tools/verify-apk.sh.
step('проверка APK', 'bash', [path.join(root, 'tools/verify-apk.sh'), builtApk, flavor, ...(signedBuild ? [] : ['--allow-unsigned'])], {
  cwd: root,
});

// Копия во временный файл рядом и переименование: под итоговым именем не бывает недописанного APK.
mkdirSync(distDir, { recursive: true });
const partialApk = `${finalApk}.partial`;
try {
  copyFileSync(builtApk, partialApk);
  renameSync(partialApk, finalApk);
} catch (error) {
  rmSync(partialApk, { force: true });
  die(`не удалось положить APK в ${rel(distDir)}: ${error instanceof Error ? error.message : String(error)}`);
}
rmSync(otherApk, { force: true }); // прежний APK той же версии с другой подписью — не от этого запуска

console.log('\nВремя по шагам:');
for (const t of timings) console.log(`  ${t.title}: ${t.seconds.toFixed(1)} с`);
console.log(`\nГотово: ${rel(finalApk)} (${statSync(finalApk).size} байт).`);
if (!signedBuild) {
  console.log(
    '\nВНИМАНИЕ: APK НЕ ПОДПИСАН — нет packages/app/android/keystore.properties.\n' +
      'Такой файл не устанавливается на телефон; он доказывает только, что сборка проходит.\n' +
      'Подписанный APK: положите keystore.properties (storeFile, storePassword, keyAlias, keyPassword) и повторите.',
  );
}
