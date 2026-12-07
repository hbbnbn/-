#!/usr/bin/env node
// Бюджет лёгкости веб-сборки (docs/PROMPT.md, 13.3): размеры частей после gzip.
//  - JS первого экрана ≤ 120 КБ gzip. Первый экран — точка входа index.html и всё, что она
//    импортирует статически (по .vite/manifest.json). Части, загружаемые через import(), сюда не входят:
//    карта, экраны диспетчера и водителя, демо-данные и нативная часть должны быть ленивыми.
//  - Каждая отдельная часть JS ≤ 120 КБ gzip (порог каждой части сборки, docs/PROMPT.md, 19).
// 1 КБ = 1024 байта; gzip — zlib с уровнем по умолчанию, как у обычного веб-сервера.
// Проверяется одна веб-сборка — та, что сейчас лежит в каталоге; её режим (demo или work) печатается.
// Обе сборки по очереди проверяет npm run check:web, веб-часть каждого APK — tools/build-apk.mjs.
// Запуск: node tools/check-size.mjs [каталог]   (по умолчанию packages/app/dist)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const KB = 1024;
const FIRST_SCREEN_JS_LIMIT = 120 * KB;
const CHUNK_JS_LIMIT = 120 * KB;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.resolve(root, process.argv[2] ?? 'packages/app/dist');
const manifestPath = path.join(distDir, '.vite', 'manifest.json');

let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
} catch {
  console.error(`Нет ${path.relative(root, manifestPath)}: сначала npm run build (build.manifest включён в vite.config.ts).`);
  process.exit(1);
}

/** «сборка demo» или «сборка work» — по метке tobol-mode в index.html (vite.config.ts). */
function buildLabelOf(dir) {
  try {
    const mode = /<meta name="tobol-mode" content="([^"]*)"/.exec(readFileSync(path.join(dir, 'index.html'), 'utf8'))?.[1];
    if (mode !== undefined) return `сборка ${mode}`;
  } catch {
    // нет index.html — ниже это видно по метке
  }
  return 'сборка без метки режима';
}
const label = buildLabelOf(distDir);

const entries = Object.entries(manifest).filter(([, chunk]) => chunk.isEntry === true);
if (entries.length !== 1) {
  console.error(`Ожидалась одна точка входа в манифесте, найдено: ${entries.length}.`);
  process.exit(1);
}

// Статический граф импорта точки входа = то, что браузер загрузит до первого экрана.
const firstScreenJs = new Set();
const firstScreenCss = new Set();
const visit = (key) => {
  const chunk = manifest[key];
  if (chunk === undefined || firstScreenJs.has(chunk.file)) return;
  firstScreenJs.add(chunk.file);
  for (const css of chunk.css ?? []) firstScreenCss.add(css);
  for (const dep of chunk.imports ?? []) visit(dep);
};
visit(entries[0][0]);

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === '.vite' ? [] : walk(full);
    return /\.(?:js|css)$/.test(name) ? [full] : [];
  });
}

const rows = walk(distDir).map((full) => {
  const bytes = readFileSync(full);
  const file = path.relative(distDir, full).split(path.sep).join('/');
  return { file, raw: bytes.length, gzip: gzipSync(bytes).length, isJs: file.endsWith('.js') };
});
rows.sort((a, b) => b.gzip - a.gzip);

const kb = (n) => `${(n / KB).toFixed(1).replace('.', ',')} КБ`;
const pad = (s, n) => (s.length >= n ? s : s + ' '.repeat(n - s.length));
const lpad = (s, n) => (s.length >= n ? s : ' '.repeat(n - s.length) + s);

console.log(`Части сборки ${path.relative(root, distDir)}, ${label} (gzip; 1 КБ = 1024 байта):`);
const width = Math.max(...rows.map((r) => r.file.length), 10) + 2;
for (const r of rows) {
  const mark = firstScreenJs.has(r.file) || firstScreenCss.has(r.file) ? 'первый экран' : 'лениво или по требованию';
  console.log(`  ${pad(r.file, width)}${lpad(kb(r.raw), 10)}${lpad(kb(r.gzip), 10)}  ${mark}`);
}

const problems = [];
const missing = [...firstScreenJs].filter((f) => !rows.some((r) => r.file === f));
if (missing.length > 0) problems.push(`в манифесте есть, а на диске нет: ${missing.join(', ')}`);

const firstJs = rows.filter((r) => firstScreenJs.has(r.file)).reduce((sum, r) => sum + r.gzip, 0);
const firstCss = rows.filter((r) => firstScreenCss.has(r.file)).reduce((sum, r) => sum + r.gzip, 0);
if (firstJs > FIRST_SCREEN_JS_LIMIT) problems.push(`JS первого экрана ${kb(firstJs)} gzip — больше ${kb(FIRST_SCREEN_JS_LIMIT)}`);
for (const r of rows) {
  if (r.isJs && r.gzip > CHUNK_JS_LIMIT) problems.push(`часть ${r.file}: ${kb(r.gzip)} gzip — больше ${kb(CHUNK_JS_LIMIT)}`);
}

console.log(`\nJS первого экрана: ${kb(firstJs)} gzip из ${kb(FIRST_SCREEN_JS_LIMIT)} (${firstScreenJs.size} файл.); CSS первого экрана: ${kb(firstCss)} gzip.`);
if (problems.length > 0) {
  console.error(`\nБюджет размера нарушен (${label}):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  console.error('Вынесите тяжёлое в ленивые части (import()) или уберите лишнюю зависимость.');
  process.exit(1);
}
console.log(`Бюджет размера соблюдён (${label}).`);
