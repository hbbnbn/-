#!/usr/bin/env node
// Самопроверка архитектурных правил линтера (eslint.config.js, правила a–d).
// Каждый пример прогоняется через настоящую конфигурацию с виртуальным путём файла:
// запрещённое должно дать ровно ожидаемые правила, разрешённое — ни одного замечания.
// Так поломка конфигурации (например, блок, который молча заменил no-restricted-syntax) видна сразу.
// Запуск: node tools/check-lint-rules.mjs (входит в npm run check).
import { ESLint } from 'eslint';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const IMPORTS = 'no-restricted-imports';
const SYNTAX = 'no-restricted-syntax';
const PROPS = 'no-restricted-properties';
const GLOBALS = 'no-restricted-globals';
const HTML = 'svelte/no-at-html-tags';
/** Предупреждение самого ESLint: директива в комментарии не действует (linterOptions.noInlineConfig). */
const INLINE = 'noInlineConfig';

/** [правило, путь, код, ожидаемые ruleId] — пустой список значит «замечаний нет». */
const cases = [
  // (a) {@html}
  ['a', 'packages/app/src/screens/Probe.svelte', '<script lang="ts">const html = "<b>x</b>";</script>\n{@html html}\n', [HTML]],

  // (b) плагины только в src/platform
  ['b', 'packages/app/src/screens/probe.ts', "import { App } from '@capacitor/app';\nexport const a = App;\n", [IMPORTS]],
  ['b', 'packages/app/src/lib/probe.ts', "export const load = () => import('@capgo/background-geolocation');\n", [SYNTAX]],
  ['b', 'packages/app/src/screens/Probe.svelte', "<script lang=\"ts\">import { Share } from '@capacitor/share';\nconst s = Share;</script>\n{String(s)}\n", [IMPORTS]],
  ['b', 'packages/app/src/lib/probe.ts', "import type { PluginListenerHandle } from '@capacitor/core';\nexport type H = PluginListenerHandle;\n", [IMPORTS]],
  ['b', 'packages/app/src/platform/probe.ts', "import { App } from '@capacitor/app';\nexport const a = App;\nexport const load = () => import('@capacitor/share');\n", []],

  // (c) ядро: без зависимостей, часов и случайности
  ['c', 'packages/core/src/probe.ts', "import { readFileSync } from 'node:fs';\nexport const r = readFileSync;\n", [IMPORTS]],
  ['c', 'packages/core/src/probe.ts', "import Fastify from 'fastify';\nexport const f = Fastify;\n", [IMPORTS]],
  ['c', 'packages/core/src/probe.ts', "import { BUILD_MODE } from '@tobol/app';\nexport const m = BUILD_MODE;\n", [IMPORTS]],
  ['c', 'packages/core/src/probe.ts', "export { x } from 'some-package';\n", [IMPORTS]],
  ['c', 'packages/core/src/probe.ts', 'export const now = Date.now();\n', [PROPS]],
  ['c', 'packages/core/src/probe.ts', 'export const now = new Date();\n', [SYNTAX]],
  ['c', 'packages/core/src/probe.ts', 'export const now = Date();\n', [SYNTAX]],
  ['c', 'packages/core/src/probe.ts', 'export const r = Math.random();\n', [PROPS]],
  ['c', 'packages/core/src/probe.ts', 'export const id = crypto.randomUUID();\n', [GLOBALS]],
  ['c', 'packages/core/src/probe.ts', 'export const id = globalThis.crypto.randomUUID();\n', [GLOBALS]],
  ['c', 'packages/core/src/probe.ts', "export const load = () => import('./other');\n", [SYNTAX]],
  ['c', 'packages/core/src/time/probe.ts', 'export const now = Date.now();\n', [PROPS]],
  ['c', 'packages/core/src/time/probe.ts', 'export const now = new Date();\n', [SYNTAX]],
  ['c', 'packages/core/src/probe.ts', "import { x } from './time/index';\nexport const y = x;\nexport const epoch = new Date(0).getTime();\n", []],
  // (c) обходы: глобальный объект, Date и Math значением
  ['c', 'packages/core/src/probe.ts', 'export const now = globalThis.Date.now();\n', [GLOBALS]],
  ['c', 'packages/core/src/probe.ts', 'export const c = (globalThis as unknown as { crypto: unknown }).crypto;\n', [GLOBALS]],
  ['c', 'packages/core/src/probe.ts', 'export const c = self.crypto;\nexport const t = window.performance.now();\n', [GLOBALS]],
  ['c', 'packages/core/src/probe.ts', 'const D = Date;\nexport const now = D.now();\n', [SYNTAX]],
  ['c', 'packages/core/src/probe.ts', 'let clock: unknown;\nexport const use = () => {\n  clock = Date;\n  return clock;\n};\n', [SYNTAX]],
  ['c', 'packages/core/src/probe.ts', 'const { random } = Math;\nexport const r = random();\n', [PROPS, SYNTAX]],
  ['c', 'packages/core/src/probe.ts', 'export const read = (f: (d: DateConstructor) => number) => f(Date);\n', [SYNTAX]],
  ['c', 'packages/core/src/probe.ts', 'export const deps = { clock: Date };\n', [SYNTAX]],
  ['c', 'packages/core/src/probe.ts', 'export class Clock extends Date {}\n', [SYNTAX]],
  ['c', 'packages/core/src/probe.ts', 'export const s = Date``;\n', [SYNTAX]],
  ['c', 'packages/core/src/probe.ts', "export const d = new Date(Number('1'));\n", [SYNTAX]],
  ['c', 'packages/core/src/probe.ts', 'export const d = (o: { ms: number }) => new Date(o.ms);\n', [SYNTAX]],
  ['c', 'packages/core/src/time/probe.ts', 'const D = Date;\nexport const now = D.now();\nexport const g = globalThis;\n', [GLOBALS, SYNTAX]],
  [
    'c',
    'packages/core/src/probe.ts',
    'export const ms = (d: Date) => d.getTime();\nexport const isDate = (x: unknown) => x instanceof Date;\n' +
      'export const n = Date.UTC(2026, 11, 7) + Math.floor(1.5);\nexport const o = { Date: 1 }.Date;\n',
    [],
  ],
  // (c) директивы в комментариях не действуют
  ['c', 'packages/core/src/probe.ts', '// eslint-disable-next-line no-restricted-properties\nexport const now = Date.now();\n', [PROPS, INLINE]],
  ['c', 'packages/core/src/probe.ts', "/* eslint-disable no-restricted-imports */\nexport { x } from 'some-package';\n", [IMPORTS, INLINE]],
  ['c', 'packages/core/src/probe.ts', '/* eslint no-restricted-properties: off */\nexport const now = Date.now();\n', [PROPS, INLINE]],

  // (a, b) директивы в комментариях не действуют: в TypeScript, в <script> и в разметке Svelte
  ['a', 'packages/app/src/screens/Probe.svelte', '<script lang="ts">const html = "<b>x</b>";</script>\n<!-- eslint-disable-next-line svelte/no-at-html-tags -->\n{@html html}\n', [HTML, SYNTAX]],
  ['a', 'packages/app/src/platform/Probe.svelte', '<!-- eslint-disable -->\n<script lang="ts">const html = "<b>x</b>";</script>\n{@html html}\n', [HTML, SYNTAX]],
  ['b', 'packages/app/src/screens/probe.ts', "// eslint-disable-next-line no-restricted-imports\nimport { App } from '@capacitor/app';\nexport const a = App;\n", [IMPORTS, INLINE]],
  [
    'b',
    'packages/app/src/screens/Probe.svelte',
    "<script lang=\"ts\">\n// eslint-disable-next-line no-restricted-imports\nimport { Share } from '@capacitor/share';\nconst s = Share;\n</script>\n{String(s)}\n",
    [IMPORTS, INLINE],
  ],

  // (d) разбор дат и часовые пояса — только в packages/core/src/time
  ['d', 'packages/server/src/probe.ts', "export const t = Date.parse('2026-12-07');\n", [SYNTAX]],
  ['d', 'packages/server/src/probe.ts', 'export const parse = Date.parse;\n', [SYNTAX]],
  ['d', 'packages/app/src/lib/probe.ts', "export const d = new Date('2026-12-07T05:00:00Z');\n", [SYNTAX]],
  ['d', 'packages/app/src/lib/probe.ts', 'export const d = (y: number) => new Date(`${y}-01-01`);\n', [SYNTAX]],
  ['d', 'packages/app/src/lib/probe.ts', 'export const d = (ms: number) => new Date(ms);\n', [SYNTAX]],
  ['d', 'packages/app/src/lib/probe.ts', 'export const d = (o: { ms: number }) => new Date(o.ms + 1);\n', [SYNTAX]],
  ['d', 'packages/app/src/lib/probe.ts', 'export const d = new Date(2026, 11, 7);\n', [SYNTAX]],
  ['d', 'packages/core/src/probe.ts', "export const d = new Date('2026-12-07');\n", [SYNTAX]],
  ['d', 'e2e/tests/probe.ts', "export const f = new Intl.DateTimeFormat('ru', { timeZone: 'Asia/Yekaterinburg' });\n", [SYNTAX]],
  ['d', 'tools/probe.mjs', "export const s = new Date(0).toLocaleString('ru', { 'timeZone': 'UTC' });\n", [SYNTAX]],
  ['d', 'packages/app/src/screens/Probe.svelte', "<script lang=\"ts\">const t = Date.parse('2026-12-07');</script>\n{t}\n", [SYNTAX]],
  ['d', 'packages/server/src/probe.ts', "// eslint-disable-next-line no-restricted-syntax\nexport const t = Date.parse('2026-12-07');\n", [SYNTAX, INLINE]],
  ['d', 'packages/app/src/lib/probe.ts', "export const f = new Intl.DateTimeFormat('ru', { hour: '2-digit' });\nexport const epoch = new Date(0);\n", []],
  [
    'd',
    'packages/core/src/time/probe.ts',
    "export const parse = (s: string) => Date.parse(s);\nexport const make = (s: string) => new Date(s);\nexport const f = new Intl.DateTimeFormat('ru', { timeZone: 'Asia/Yekaterinburg' });\n" +
      'export const fromMs = (o: { ms: number }) => new Date(o.ms);\nexport const local = new Date(2026, 11, 7);\n',
    [],
  ],
];

/** ruleId замечания; у предупреждений самого ESLint ruleId нет. */
function ruleOf(message) {
  if (message.ruleId !== null) return message.ruleId;
  if (message.fatal) return 'fatal';
  return message.message.includes("'noInlineConfig'") ? INLINE : 'eslint';
}

const eslint = new ESLint({ cwd: root });
let failures = 0;

for (const [rule, file, code, expected] of cases) {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  const fatal = result.messages.filter((m) => m.fatal);
  const got = [...new Set(result.messages.map(ruleOf))].sort();
  const want = [...expected].sort();
  const ok = fatal.length === 0 && JSON.stringify(got) === JSON.stringify(want);
  const label = `(${rule}) ${file}: ${code.split('\n')[0]}`;
  if (ok) {
    console.log(`  ok    ${label} → ${want.length > 0 ? want.join(', ') : 'разрешено'}`);
  } else {
    failures += 1;
    console.error(`  FAIL  ${label}\n        ожидалось: ${want.join(', ') || 'нет замечаний'}; получено: ${got.join(', ') || 'нет замечаний'}`);
    for (const m of result.messages) console.error(`        ${m.line}:${m.column} ${ruleOf(m)}: ${m.message}`);
  }
}

if (failures > 0) {
  console.error(`\nПравила линтера: ${failures} из ${cases.length} примеров не совпали с ожиданием.`);
  process.exit(1);
}
console.log(`\nПравила линтера: все ${cases.length} примеров ведут себя как задумано.`);
