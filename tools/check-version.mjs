#!/usr/bin/env node
// Проверка единственного источника версии: packages/app/version.json.
//  - versionName — «X.Y.Z»; versionCode — целое от 1 до 2 100 000 000 (предел Android);
//  - versionCode только растёт: не меньше, чем в коммите для сравнения (по умолчанию HEAD), а если
//    versionName изменилась — строго больше. Без истории git сравнение пропускается с пометкой.
// Запуск: node tools/check-version.mjs [коммит]   (без аргумента входит в npm run check;
//   CI сравнивает с предыдущим коммитом: node tools/check-version.mjs HEAD^)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELATIVE = 'packages/app/version.json';
const ref = process.argv[2] ?? 'HEAD';
const MAX_VERSION_CODE = 2_100_000_000;

function fail(message) {
  console.error(`version.json: ${message}`);
  process.exit(1);
}

function validate(version, where) {
  if (typeof version !== 'object' || version === null) fail(`${where}: ожидается объект`);
  const { versionName, versionCode } = version;
  if (typeof versionName !== 'string' || !/^\d+\.\d+\.\d+$/.test(versionName)) {
    fail(`${where}: versionName должна быть вида 1.2.3, получено ${JSON.stringify(versionName)}`);
  }
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > MAX_VERSION_CODE) {
    fail(`${where}: versionCode должен быть целым от 1 до ${MAX_VERSION_CODE}, получено ${JSON.stringify(versionCode)}`);
  }
  return { versionName, versionCode };
}

const current = validate(JSON.parse(readFileSync(path.join(root, RELATIVE), 'utf8')), 'рабочая копия');

const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
try {
  git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
} catch {
  // Без коммитов (новый репозиторий) сравнивать не с чем; явно названный коммит обязан найтись.
  if (process.argv[2] === undefined) {
    console.log(`version.json: ${current.versionName} (${current.versionCode}); коммитов ещё нет — сравнивать не с чем.`);
    process.exit(0);
  }
  fail(`коммит ${ref} не найден (в CI нужна история глубиной 2: actions/checkout с fetch-depth: 2).`);
}

let committed;
try {
  const text = git(['show', `${ref}:${RELATIVE}`]);
  committed = validate(JSON.parse(text), ref);
} catch {
  console.log(`version.json: ${current.versionName} (${current.versionCode}); в ${ref} файла нет — сравнивать не с чем.`);
  process.exit(0);
}

if (current.versionCode < committed.versionCode) {
  fail(`versionCode уменьшился: ${committed.versionCode} → ${current.versionCode}. Он только растёт, иначе APK не встанет поверх установленного.`);
}
if (current.versionName !== committed.versionName && current.versionCode === committed.versionCode) {
  fail(`versionName изменилась (${committed.versionName} → ${current.versionName}), а versionCode остался ${current.versionCode}: увеличьте и его.`);
}
console.log(`version.json: ${current.versionName} (${current.versionCode}); в ${ref} — ${committed.versionName} (${committed.versionCode}). Порядок версий соблюдён.`);
