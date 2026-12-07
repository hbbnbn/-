#!/usr/bin/env node
// Проверка нижней границы браузеров (docs/FACTS.md, раздел 6): Android WebView / Chrome 98 и Safari 15.4.
// Сборка понижает синтаксис сама (build.target в vite.config.ts), а возможности из списка ниже
// понизить нельзя: без запасного варианта они ломают экран на старом телефоне. Скрипт ищет их
// в готовых JS, CSS и HTML и падает с указанием файла, строки и фрагмента.
//
// Запасной вариант в CSS — блок @supports: внутри него находки не считаются (кроме вложенности CSS).
// Запасной вариант в JS (проверка наличия возможности) нужно согласовать и внести в ALLOWED с причиной.
//
// Запуск: node tools/check-browser-floor.mjs [каталог]   (по умолчанию packages/app/dist)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.resolve(root, process.argv[2] ?? 'packages/app/dist');

/** Возможности, которых нет в Chrome 98 или Safari 15.4. kinds: где искать. */
const FEATURES = [
  { name: 'селектор :has()', kinds: ['css', 'js'], re: /:has\(/g },
  { name: 'контейнерные запросы @container', kinds: ['css'], re: /@container\b/g },
  { name: 'единицы dvh/svh/lvh (и dvw…)', kinds: ['css'], re: /(?<![\w-])\d*\.?\d+(?:d|s|l)v(?:h|w|i|b|min|max)\b/g },
  { name: 'color-mix()', kinds: ['css', 'js'], re: /\bcolor-mix\(/g },
  { name: 'light-dark()', kinds: ['css', 'js'], re: /\blight-dark\(/g },
  { name: 'Array.prototype.toSorted/toReversed/toSpliced', kinds: ['js'], re: /\.(?:toSorted|toReversed|toSpliced)\(/g },
  { name: 'Object.groupBy / Map.groupBy', kinds: ['js'], re: /\b(?:Object|Map)\.groupBy\b/g },
  { name: 'Promise.withResolvers', kinds: ['js'], re: /\bPromise\.withResolvers\b/g },
  { name: 'AbortSignal.any / AbortSignal.timeout', kinds: ['js'], re: /\bAbortSignal\.(?:any|timeout)\b/g },
  { name: 'popover (API и атрибут)', kinds: ['js', 'html'], re: /\b(?:showPopover|hidePopover|togglePopover|popovertarget(?:action)?)\b|\bpopover(?==|[\s>/])|['"`]popover['"`]/g },
  { name: 'popover (селектор :popover-open)', kinds: ['css', 'js'], re: /:popover-open\b/g },
  { name: 'View Transitions', kinds: ['js'], re: /\bstartViewTransition\b/g },
  { name: 'View Transitions (CSS)', kinds: ['css', 'js'], re: /::view-transition|\bview-transition-name\b|@view-transition\b/g },
];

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
 * и диапазоны @supports, внутри которых новые возможности считаются запасным вариантом.
 */
function analyzeCssBlocks(text) {
  const nesting = [];
  const supportsRanges = [];
  const stack = []; // { kind: 'rule' | 'group' | 'keyframes' | 'keyframe' | 'decl', start, supports }
  let preludeStart = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '{') {
      const prelude = text.slice(preludeStart, i).trim();
      const parent = stack[stack.length - 1];
      let kind;
      if (prelude.startsWith('@')) {
        const name = /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? '';
        kind = GROUP_AT_RULES.has(name) ? 'group' : /keyframes$/.test(name) ? 'keyframes' : 'decl';
        if (parent?.kind === 'rule') nesting.push({ index: i, why: `@${name} внутри правила` });
        stack.push({ kind, start: preludeStart, supports: name === 'supports' });
      } else {
        kind = parent?.kind === 'keyframes' ? 'keyframe' : 'rule';
        if (parent?.kind === 'rule') nesting.push({ index: i, why: 'правило внутри правила' });
        else if (kind === 'rule' && /(^|[\s,>+~(])&/.test(prelude)) nesting.push({ index: i, why: 'селектор «&»' });
        stack.push({ kind, start: preludeStart, supports: false });
      }
      preludeStart = i + 1;
    } else if (c === '}') {
      const frame = stack.pop();
      if (frame?.supports) supportsRanges.push([frame.start, i]);
      preludeStart = i + 1;
    } else if (c === ';') {
      preludeStart = i + 1;
    }
  }
  return { nesting, supportsRanges };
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

const findings = [];
let scanned = 0;
let files;
try {
  files = walk(distDir);
} catch {
  console.error(`Нет каталога сборки ${path.relative(root, distDir)}: сначала npm run build.`);
  process.exit(1);
}

for (const file of files) {
  const original = readFileSync(file, 'utf8');
  const rel = path.relative(distDir, file);
  scanned += 1;
  for (const part of partsOf(file, original)) {
    const text = part.kind === 'css' ? blankCssCommentsAndStrings(part.text) : part.text;
    let supportsRanges = [];
    if (part.kind === 'css') {
      const blocks = analyzeCssBlocks(text);
      supportsRanges = blocks.supportsRanges;
      for (const n of blocks.nesting) {
        findings.push({ file: rel, feature: 'вложенность CSS', where: lineCol(original, part.offset + n.index), text: `${n.why}: ${snippet(original, part.offset + n.index, 1)}` });
      }
    }
    for (const feature of FEATURES) {
      if (!feature.kinds.includes(part.kind)) continue;
      for (const m of text.matchAll(feature.re)) {
        if (supportsRanges.some(([from, to]) => m.index >= from && m.index <= to)) continue;
        if (ALLOWED.some((a) => a.feature === feature.name && a.file.test(rel))) continue;
        const at = part.offset + m.index;
        findings.push({ file: rel, feature: feature.name, where: lineCol(original, at), text: snippet(original, at, m[0].length) });
      }
    }
  }
}

if (scanned === 0) {
  console.error(`В ${path.relative(root, distDir)} нет JS, CSS и HTML: сначала npm run build.`);
  process.exit(1);
}
if (findings.length > 0) {
  console.error(`Нижняя граница браузеров (Chrome 98, Safari 15.4) нарушена: ${findings.length} находок.\n`);
  for (const f of findings) console.error(`  ${f.file}:${f.where}  ${f.feature}\n    ${f.text}\n`);
  console.error('Замените возможность на поддерживаемую или добавьте запасной вариант (docs/FACTS.md, раздел 6).');
  process.exit(1);
}
console.log(`Нижняя граница браузеров (Chrome 98, Safari 15.4): проверено файлов — ${scanned} в ${path.relative(root, distDir)}, запрещённых возможностей нет.`);
