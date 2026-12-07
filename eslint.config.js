// @ts-check
/**
 * ESLint (flat config): typescript-eslint + eslint-plugin-svelte и правила, которые держат архитектуру.
 *
 *  (a) svelte/no-at-html-tags — {@html} запрещён: любой текст выводится экранированным.
 *  (b) Плагины Capacitor (@capacitor/*, @capgo/*) импортирует только packages/app/src/platform/**.
 *  (c) packages/core/src — без зависимостей и без часов: только относительные импорты; нет Date.now(),
 *      new Date() без аргументов, Date(), Math.random(), crypto, динамического import().
 *      Время, идентификаторы и случайность передаются в ядро снаружи.
 *      Вторая линия: tsconfig ядра (rootDir: src, без типов Node и DOM).
 *  (d) Вне packages/core/src/time/** — нет Date.parse, new Date(строка | шаблон | переменная),
 *      Intl.DateTimeFormat и toLocale…String с timeZone: разбор дат и часовые пояса — в одном модуле.
 *      Селекторы намеренно простые: ловят прямую запись (опции, переданные переменной, не ловят).
 *
 * Важно: в flat config правило с тем же именем из более позднего блока ЗАМЕНЯЕТ опции более раннего,
 * поэтому no-restricted-syntax собран для каждой зоны целиком (блоки «Зона …» ниже).
 * tools/check-lint-rules.mjs (часть npm run check) проверяет, что каждое правило срабатывает в своей зоне.
 */
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import svelteConfig from './packages/app/svelte.config.js';

// Шаблоны с расширениями: шаблон вида «src/**» заставил бы ESLint читать и README.md.
const TIME_MODULE = 'packages/core/src/time/**/*.{ts,js,mjs}';
const CORE_SRC = 'packages/core/src/**/*.{ts,js,mjs}';
const APP_SRC = 'packages/app/src/**/*.{ts,js,svelte}';
const APP_PLATFORM = 'packages/app/src/platform/**';
const ALL_CODE = ['**/*.{js,mjs,cjs,ts,mts,cts,svelte}'];

/** (d) Разбор дат из строк и часовые пояса — только в packages/core/src/time. */
const DATE_PARSING = [
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='parse']",
    message: 'Date.parse — только в packages/core/src/time (разбор дат из строк — в одном модуле).',
  },
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=1][arguments.0.type='Literal'][arguments.0.raw=/^['\"]/]",
    message: 'new Date(строка) — только в packages/core/src/time (разбор дат из строк — в одном модуле).',
  },
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=1][arguments.0.type=/^(?:TemplateLiteral|Identifier)$/]",
    message: 'new Date(переменная) — только в packages/core/src/time: время хранится меткой UTC в мс, превращение в дату — там.',
  },
  {
    selector:
      ":matches(NewExpression, CallExpression)[callee.object.name='Intl'][callee.property.name='DateTimeFormat'] Property:matches([key.name='timeZone'], [key.value='timeZone'])",
    message: 'Intl.DateTimeFormat с timeZone — только в packages/core/src/time (часовые пояса — в одном модуле).',
  },
  {
    selector:
      "CallExpression[callee.property.name=/^toLocale(?:Date|Time)?String$/] Property:matches([key.name='timeZone'], [key.value='timeZone'])",
    message: 'toLocale…String с timeZone — только в packages/core/src/time (часовые пояса — в одном модуле).',
  },
];

/** (c) Ядро не читает часы и не грузит модули динамически. */
const CORE_PURITY = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: 'Ядро не читает часы: new Date() без аргументов запрещён, «сейчас» передаётся аргументом.',
  },
  {
    selector: "CallExpression[callee.name='Date']",
    message: 'Ядро не читает часы: Date() запрещён, «сейчас» передаётся аргументом.',
  },
  {
    selector: 'ImportExpression',
    message: 'Ядро без зависимостей: динамический import() запрещён.',
  },
];

/** (b) Динамический import плагина вне src/platform. */
const NATIVE_DYNAMIC_IMPORT = [
  {
    selector: 'ImportExpression[source.value=/^@(?:capacitor|capgo)\\//]',
    message: 'Плагины Capacitor — только в packages/app/src/platform (интерфейс Platform).',
  },
];

export default defineConfig([
  globalIgnores([
    '**/node_modules/',
    '**/dist/',
    '**/dist-apk/',
    '**/coverage/',
    '**/.vite/',
    '**/test-results/',
    '**/playwright-report/',
    'packages/app/android/',
  ]),

  js.configs.recommended,
  tseslint.configs.recommended,
  svelte.configs.recommended,

  {
    name: 'tobol/language',
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },
  {
    name: 'tobol/node-globals',
    files: ['tools/**/*.{js,mjs}', '**/*.config.{js,mjs,ts}', 'packages/server/**/*.{ts,mjs}', 'e2e/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    name: 'tobol/browser-globals',
    files: ['packages/app/src/**/*.{ts,svelte}'],
    languageOptions: { globals: globals.browser },
  },
  {
    name: 'tobol/svelte-typescript',
    files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
    languageOptions: {
      parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.svelte'], svelteConfig },
    },
  },
  {
    name: 'tobol/svelte-files',
    files: ['**/*.svelte'],
    // Имена в <script lang="ts"> проверяет svelte-check; no-undef не понимает типы TypeScript.
    rules: { 'no-undef': 'off' },
  },
  {
    name: 'tobol/common-rules',
    rules: {
      // (a)
      'svelte/no-at-html-tags': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },

  // ── Зона «весь код»: (d)
  {
    name: 'tobol/zone-all',
    files: ALL_CODE,
    ignores: [TIME_MODULE],
    rules: { 'no-restricted-syntax': ['error', ...DATE_PARSING] },
  },

  // ── Зона «приложение вне src/platform»: (b) + (d)
  {
    name: 'tobol/zone-app',
    files: [APP_SRC],
    ignores: [APP_PLATFORM],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^@(?:capacitor|capgo)/',
              message: 'Плагины Capacitor — только в packages/app/src/platform (интерфейс Platform).',
            },
          ],
        },
      ],
      'no-restricted-syntax': ['error', ...DATE_PARSING, ...NATIVE_DYNAMIC_IMPORT],
    },
  },

  // ── Зона «ядро»: (c) + (d)
  {
    name: 'tobol/zone-core',
    files: [CORE_SRC],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!\\.{1,2}/)',
              message: 'Ядро без зависимостей: только относительные импорты внутри packages/core (ни node:*, ни пакетов npm, ни других пакетов репозитория).',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'Ядро не читает часы: «сейчас» передаётся аргументом.' },
        { object: 'Math', property: 'random', message: 'Случайность передаётся в ядро снаружи (генератор идентификаторов).' },
        { object: 'globalThis', property: 'crypto', message: 'crypto в ядре запрещён: идентификаторы и случайность передаются снаружи.' },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'crypto', message: 'crypto в ядре запрещён: идентификаторы и случайность передаются снаружи.' },
        { name: 'performance', message: 'Ядро не читает часы: время передаётся аргументом.' },
      ],
      'no-restricted-syntax': ['error', ...CORE_PURITY, ...DATE_PARSING],
    },
  },

  // ── Зона «модуль времени ядра»: (c) без (d)
  {
    name: 'tobol/zone-core-time',
    files: [TIME_MODULE],
    rules: { 'no-restricted-syntax': ['error', ...CORE_PURITY] },
  },
]);
