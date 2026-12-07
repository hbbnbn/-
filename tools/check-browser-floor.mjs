#!/usr/bin/env node
// Проверка нижней границы браузеров (docs/FACTS.md, раздел 6): Android WebView / Chrome 98 и Safari 15.4.
// Сборка понижает синтаксис сама (build.target в vite.config.ts), а возможности из списка ниже
// понизить нельзя: без запасного варианта они ломают экран на старом телефоне. Скрипт ищет их
// в готовых JS, CSS и HTML и падает с указанием файла, строки и фрагмента.
//
// Запасной вариант в CSS — блок @supports, условие которого проверяет именно эту возможность (guard в FEATURES):
// :has() — внутри @supports selector(:has(…)), 100dvh — внутри @supports (height: 100dvh) и т. п.
// Условие с not или or не в счёт: такой блок может примениться там, где возможности нет. Внутри любого другого
// @supports находка остаётся. Сама проверка в условии (@supports not selector(:has(a))) находкой не считается.
// У вложенности CSS запасного варианта нет.
// Запасной вариант в JS (проверка наличия возможности) нужно согласовать и внести в ALLOWED с причиной.
//
// Проверяется одна веб-сборка — та, что сейчас лежит в каталоге; её режим (demo или work) печатается в итоге.
// Обе сборки по очереди проверяет npm run check:web, веб-часть каждого APK — tools/build-apk.mjs.
//
// Запуск: node tools/check-browser-floor.mjs [каталог]   (по умолчанию packages/app/dist)
//         node tools/check-browser-floor.mjs --self-test (примеры SELF_TEST; входит в npm run check)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Возможности, которых нет в Chrome 98 или Safari 15.4. kinds: где искать.
 * guard(условие, находка): проверяет ли условие @supports (без пробелов, в нижнем регистре) эту возможность.
 */
const FEATURES = [
  { name: 'селектор :has()', kinds: ['css', 'js'], re: /:has\(/g, guard: (c) => c.includes('selector(:has(') },
  {
    name: 'контейнерные запросы @container',
    kinds: ['css'],
    re: /@container\b/g,
    guard: (c) => /\(container(?:-type|-name)?:/.test(c),
  },
  {
    name: 'единицы dvh/svh/lvh (и dvw…)',
    kinds: ['css'],
    re: /(?<![\w-])\d*\.?\d+(?:d|s|l)v(?:h|w|i|b|min|max)\b/g,
    // та же единица: 100dvh внутри @supports (height: 100dvh)
    guard: (c, found) => new RegExp(`\\d${/[a-z]+$/.exec(found)?.[0] ?? '-'}(?![\\w-])`).test(c),
  },
  { name: 'color-mix()', kinds: ['css', 'js'], re: /\bcolor-mix\(/g, guard: (c) => c.includes('color-mix(') },
  { name: 'light-dark()', kinds: ['css', 'js'], re: /\blight-dark\(/g, guard: (c) => c.includes('light-dark(') },
  { name: 'Array.prototype.toSorted/toReversed/toSpliced', kinds: ['js'], re: /\.(?:toSorted|toReversed|toSpliced)\(/g },
  { name: 'Object.groupBy / Map.groupBy', kinds: ['js'], re: /\b(?:Object|Map)\.groupBy\b/g },
  { name: 'Promise.withResolvers', kinds: ['js'], re: /\bPromise\.withResolvers\b/g },
  { name: 'AbortSignal.any / AbortSignal.timeout', kinds: ['js'], re: /\bAbortSignal\.(?:any|timeout)\b/g },
  { name: 'popover (API и атрибут)', kinds: ['js', 'html'], re: /\b(?:showPopover|hidePopover|togglePopover|popovertarget(?:action)?)\b|\bpopover(?==|[\s>/])|['"`]popover['"`]/g },
  {
    name: 'popover (селектор :popover-open)',
    kinds: ['css', 'js'],
    re: /:popover-open\b/g,
    guard: (c) => c.includes('selector(:popover-open'),
  },
  { name: 'View Transitions', kinds: ['js'], re: /\bstartViewTransition\b/g },
  {
    name: 'View Transitions (CSS)',
    kinds: ['css', 'js'],
    re: /::view-transition|\bview-transition-name\b|@view-transition\b/g,
    guard: (c) => c.includes('view-transition'),
  },
];
const NESTING = 'вложенность CSS';

/** Согласованные исключения: { feature: имя из FEATURES, file: RegExp по пути внутри dist, reason }. Пока нет. */
const ALLOWED = [];

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === '.vite') continue; // служебный манифест сборки
      files.push(...walk(full));
    } else if (/\.(?:js|mjs|css|html)$/.test(name)) {
      files.push(full);
    }
  }
  return files;
}

/** Комментарии и содержимое строк CSS заменяются пробелами той же длины: смещения сохраняются. */
function blankCssCommentsAndStrings(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      const stop = end === -1 ? css.length : end + 2;
      out += ' '.repeat(stop - i);
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
      const stop = Math.min(j + 1, css.length);
      out += c + ' '.repeat(Math.max(0, stop - i - 2)) + (stop - i >= 2 ? css[stop - 1] : '');
      i = stop;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

const GROUP_AT_RULES = new Set(['media', 'supports', 'layer', 'container', 'document', 'scope', 'starting-style']);

/**
 * Разбирает блоки CSS: находит вложенность (блок внутри обычного правила или «&» в селекторе)
 * и блоки @supports: from — начало «@supports», open — «{», close — «}», condition — условие.
 */
function analyzeCssBlocks(text) {
  const nesting = [];
  const supports = [];
  const stack = []; // { kind: 'rule' | 'group' | 'keyframes' | 'keyframe' | 'decl', supports?: { from, open, condition } }
  let preludeStart = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '{') {
      const prelude = text.slice(preludeStart, i).trim();
      const parent = stack[stack.length - 1];
      if (prelude.startsWith('@')) {
        const name = /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? '';
        const kind = GROUP_AT_RULES.has(name) ? 'group' : /keyframes$/.test(name) ? 'keyframes' : 'decl';
        if (parent?.kind === 'rule') nesting.push({ index: i, why: `@${name} внутри правила` });
        const frame = { kind };
        if (name === 'supports') frame.supports = { from: preludeStart, open: i, condition: prelude.slice('@supports'.length) };
        stack.push(frame);
      } else {
        const kind = parent?.kind === 'keyframes' ? 'keyframe' : 'rule';
        if (parent?.kind === 'rule') nesting.push({ index: i, why: 'правило внутри правила' });
        else if (kind === 'rule' && /(^|[\s,>+~(])&/.test(prelude)) nesting.push({ index: i, why: 'селектор «&»' });
        stack.push({ kind });
      }
      preludeStart = i + 1;
    } else if (c === '}') {
      const frame = stack.pop();
      if (frame?.supports !== undefined) supports.push({ ...frame.supports, close: i });
      preludeStart = i + 1;
    } else if (c === ';') {
      preludeStart = i + 1;
    }
  }
  return { nesting, supports };
}

/** Проверяет ли условие @supports возможность так, что блок применяется только там, где она есть. */
function guards(condition, feature, found) {
  if (feature.guard === undefined) return false;
  if (/(?:^|[\s()])(?:not|or)(?=[\s(])/i.test(condition)) return false; // not и or не гарантируют возможность
  return feature.guard(condition.replace(/\s+/g, '').toLowerCase(), found.toLowerCase());
}

/** Находка — проверка в условии @supports или использование внутри @supports, который проверяет её же. */
function isFallback(supports, feature, match) {
  return supports.some(
    (s) =>
      (match.index >= s.from && match.index < s.open) ||
      (match.index > s.open && match.index < s.close && guards(s.condition, feature, match[0])),
  );
}

function lineCol(text, index) {
  const before = text.slice(0, index);
  const line = before.split('\n').length;
  return `${line}:${index - before.lastIndexOf('\n')}`;
}

function snippet(text, index, length) {
  const from = Math.max(0, index - 40);
  const to = Math.min(text.length, index + length + 40);
  return `${from > 0 ? '…' : ''}${text.slice(from, to).replace(/\s+/g, ' ')}${to < text.length ? '…' : ''}`;
}

/** Части файла по видам: HTML отдаёт встроенные <style> как css и <script> как js. */
function partsOf(file, text) {
  if (file.endsWith('.css')) return [{ kind: 'css', text, offset: 0 }];
  if (file.endsWith('.js') || file.endsWith('.mjs')) return [{ kind: 'js', text, offset: 0 }];
  const parts = [{ kind: 'html', text, offset: 0 }];
  for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) parts.push({ kind: 'css', text: m[1], offset: m.index + m[0].indexOf(m[1]) });
  for (const m of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) parts.push({ kind: 'js', text: m[1], offset: m.index + m[0].indexOf(m[1]) });
  return parts;
}

/** Находки в одном файле; rel — путь внутри каталога сборки (по нему выбираются вид и исключения). */
function scan(rel, original) {
  const found = [];
  for (const part of partsOf(rel, original)) {
    const text = part.kind === 'css' ? blankCssCommentsAndStrings(part.text) : part.text;
    let supports = [];
    if (part.kind === 'css') {
      const blocks = analyzeCssBlocks(text);
      supports = blocks.supports;
      for (const n of blocks.nesting) {
        found.push({ file: rel, feature: NESTING, where: lineCol(original, part.offset + n.index), text: `${n.why}: ${snippet(original, part.offset + n.index, 1)}` });
      }
    }
    for (const feature of FEATURES) {
      if (!feature.kinds.includes(part.kind)) continue;
      for (const m of text.matchAll(feature.re)) {
        if (isFallback(supports, feature, m)) continue;
        if (ALLOWED.some((a) => a.feature === feature.name && a.file.test(rel))) continue;
        const at = part.offset + m.index;
        found.push({ file: rel, feature: feature.name, where: lineCol(original, at), text: snippet(original, at, m[0].length) });
      }
    }
  }
  return found;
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

const HAS = FEATURES[0].name;
const CONTAINER = FEATURES[1].name;
const UNITS = FEATURES[2].name;
const LIGHT_DARK = FEATURES[4].name;

/** Примеры для --self-test: [файл, текст, ожидаемые находки]. Пустой список — находок нет. */
const SELF_TEST = [
  ['a.css', '.a{color:red}', []],
  ['a.css', '.a:has(>b){color:red}', [HAS]],
  ['a.css', '@supports selector(:has(a)){.a:has(>b){color:red}}', []],
  ['a.css', '@supports (display:grid) and selector(:has(a)){.a:has(>b){color:red}}', []],
  ['a.css', '@supports (display:grid){.probe-sup:has(>a){color:red}}', [HAS]],
  ['a.css', '@supports (display:grid){@supports selector(:has(a)){.a:has(>b){color:red}}}', []],
  ['a.css', '@supports selector(:has(a)){@supports (display:grid){.a:has(>b){color:red}}}', []],
  ['a.css', '@supports not selector(:has(a)){.a{color:red}}', []],
  ['a.css', '@supports not selector(:has(a)){.a:has(>b){color:red}}', [HAS]],
  ['a.css', '@supports (display:grid) or selector(:has(a)){.a:has(>b){color:red}}', [HAS]],
  ['a.css', '@supports selector(:has(a)){.a{color:red}}.b:has(>c){color:red}', [HAS]],
  ['a.css', '@supports (height:100dvh){.a{height:100dvh}}', []],
  ['a.css', '@supports (height:100dvh){.a{height:100svh}}', [UNITS]],
  ['a.css', '@supports (display:grid){.a{height:100dvh}}', [UNITS]],
  ['a.css', '@supports (color:color-mix(in srgb,red,blue)){.a{color:color-mix(in srgb,red,blue)}}', []],
  ['a.css', '@supports (color:color-mix(in srgb,red,blue)){.a{color:light-dark(red,blue)}}', [LIGHT_DARK]],
  ['a.css', '@supports (container-type:inline-size){@container (min-width:1px){.a{color:red}}}', []],
  ['a.css', '@supports (display:grid){@container (min-width:1px){.a{color:red}}}', [CONTAINER]],
  ['a.css', '.a{.b{color:red}}', [NESTING]],
  ['a.css', '@supports (display:grid){.a{&:hover{color:red}}}', [NESTING]],
  ['a.css', '/* .a:has(b) */.a{content:":has("}', []],
  ['a.js', 'const b=a.toSorted();', ['Array.prototype.toSorted/toReversed/toSpliced']],
  ['a.js', 'fetch(u,{signal:AbortSignal.timeout(15e3)})', ['AbortSignal.any / AbortSignal.timeout']],
  ['a.html', '<div popover></div>', ['popover (API и атрибут)']],
  ['a.html', '<style>@supports (display:grid){.a:has(>b){color:red}}</style>', [HAS]],
];

function selfTest() {
  let failures = 0;
  for (const [file, text, expected] of SELF_TEST) {
    const got = scan(file, text).map((f) => f.feature).sort();
    const want = [...expected].sort();
    if (JSON.stringify(got) === JSON.stringify(want)) {
      console.log(`  ok    ${file}: ${text} → ${want.join(', ') || 'нет находок'}`);
    } else {
      failures += 1;
      console.error(`  FAIL  ${file}: ${text}\n        ожидалось: ${want.join(', ') || 'нет находок'}; получено: ${got.join(', ') || 'нет находок'}`);
    }
  }
  if (failures > 0) {
    console.error(`\nПроверка нижней границы браузеров: ${failures} из ${SELF_TEST.length} примеров не совпали с ожиданием.`);
    process.exit(1);
  }
  console.log(`\nПроверка нижней границы браузеров: все ${SELF_TEST.length} примеров ведут себя как задумано.`);
}

function main(dirArgument) {
  const distDir = path.resolve(root, dirArgument ?? 'packages/app/dist');
  const shownDir = path.relative(root, distDir);
  let files;
  try {
    files = walk(distDir);
  } catch {
    console.error(`Нет каталога сборки ${shownDir}: сначала npm run build.`);
    process.exit(1);
  }
  if (files.length === 0) {
    console.error(`В ${shownDir} нет JS, CSS и HTML: сначала npm run build.`);
    process.exit(1);
  }
  const label = buildLabelOf(distDir);
  const findings = files.flatMap((file) => scan(path.relative(distDir, file), readFileSync(file, 'utf8')));
  if (findings.length > 0) {
    console.error(`Нижняя граница браузеров (Chrome 98, Safari 15.4) нарушена, ${label}: ${findings.length} находок.\n`);
    for (const f of findings) console.error(`  ${f.file}:${f.where}  ${f.feature}\n    ${f.text}\n`);
    console.error('Замените возможность на поддерживаемую или добавьте запасной вариант (docs/FACTS.md, раздел 6).');
    process.exit(1);
  }
  console.log(
    `Нижняя граница браузеров (Chrome 98, Safari 15.4), ${label}: проверено файлов — ${files.length} в ${shownDir}, запрещённых возможностей нет.`,
  );
}

if (process.argv[2] === '--self-test') selfTest();
else main(process.argv[2]);
