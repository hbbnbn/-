// @ts-check
/**
 * ESLint (flat config): typescript-eslint + eslint-plugin-svelte и правила, которые держат архитектуру.
 *
 *  (a) svelte/no-at-html-tags — {@html} запрещён: любой текст выводится экранированным.
 *  (b) Плагины Capacitor (@capacitor/*, @capgo/*) импортирует только packages/app/src/platform/**.
 *  (c) packages/core/src — без зависимостей и без часов: только относительные импорты; нет Date.now(),
 *      new Date() без аргументов, Date(), Math.random(), crypto, performance, динамического import().
 *      Простые обходы тоже закрыты: globalThis, self, window, global запрещены, а Date и Math нельзя
 *      передавать значением (const D = Date, f(Math), { clock: Date }, class … extends Date).
 *      Время, идентификаторы и случайность передаются в ядро снаружи.
 *      Вторая линия: tsconfig ядра (rootDir: src, без типов Node и DOM).
 *  (d) Вне packages/core/src/time/** — нет Date.parse, new Date(…) с аргументами (кроме числа-литерала,
 *      например new Date(0)), Intl.DateTimeFormat и toLocale…String с timeZone: разбор дат, местное время
 *      устройства и часовые пояса — в одном модуле.
 *      Селекторы намеренно простые: ловят прямую запись (опции, переданные переменной, не ловят).
 *
 * Комментарии-директивы ESLint (eslint-disable…, eslint-enable, «eslint <правило>: off», global) не действуют
 * нигде — linterOptions.noInlineConfig: иначе любое правило a–d выключается одной строкой. ESLint предупреждает
 * о таком комментарии, и npm run lint (--max-warnings 0) падает. Исключение из правила — только блоком в этом
 * файле, с причиной. Директивы в разметке Svelte (<!-- eslint-disable … -->) обрабатывает не ESLint,
 * а правило плагина svelte/comment-directive, на которое noInlineConfig не действует: оно выключено,
 * а такой комментарий — ошибка (INLINE_DIRECTIVES).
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
    // и вызов Date.parse(s), и ссылка на него: const parse = Date.parse
    selector: "MemberExpression[object.name='Date']:matches([property.name='parse'], [property.value='parse'])",
    message: 'Date.parse — только в packages/core/src/time (разбор дат из строк — в одном модуле).',
  },
  {
    // new Date('…'), new Date(`…`), new Date(ms), new Date(o.ms), new Date(Number(s)), new Date(год, месяц, день);
    // можно только new Date(число-литерал), например new Date(0)
    selector:
      "NewExpression[callee.name='Date'][arguments.length>0]:not([arguments.length=1][arguments.0.type='Literal'][arguments.0.raw=/^[0-9]/])",
    message:
      'new Date(…) с аргументами — только в packages/core/src/time: время хранится меткой UTC в мс, разбор строк, местное время и превращение в дату — там (можно new Date(0)).',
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

/**
 * (c) Места, где идентификатор стоит значением, а не «Date.метод» или «new Date(…)»: псевдоним, аргумент,
 * элемент массива, свойство объекта, возврат, наследование, вызов шаблоном. Так Date и Math уводят
 * от правил no-restricted-properties: const D = Date; D.now().
 */
const VALUE_POSITIONS = [
  'VariableDeclarator > Identifier.init',
  'AssignmentExpression > Identifier.right',
  'AssignmentPattern > Identifier.right',
  'CallExpression > Identifier.arguments',
  'NewExpression > Identifier.arguments',
  'ArrayExpression > Identifier.elements',
  'Property > Identifier.value',
  'ReturnStatement > Identifier.argument',
  'ArrowFunctionExpression > Identifier.body',
  'SpreadElement > Identifier.argument',
  'SequenceExpression > Identifier.expressions',
  'ConditionalExpression > Identifier',
  'LogicalExpression > Identifier',
  'ClassDeclaration > Identifier.superClass',
  'ClassExpression > Identifier.superClass',
  'TaggedTemplateExpression > Identifier.tag',
  'ExportDefaultDeclaration > Identifier.declaration',
  'TSAsExpression > Identifier.expression',
  'TSSatisfiesExpression > Identifier.expression',
  'TSNonNullExpression > Identifier.expression',
  'TSTypeAssertion > Identifier.expression',
].join(', ');

/** (c) Ядро не читает часы, не берёт случайность и не грузит модули динамически. */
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
    selector: `:matches(${VALUE_POSITIONS})[name=/^(?:Date|Math)$/]`,
    message:
      'Ядро: Date и Math нельзя передавать значением (псевдоним, аргумент, свойство, наследование) — так обходят запрет часов и случайности. Можно Date.UTC(…), Math.floor(…), new Date(0).',
  },
  {
    selector: 'ImportExpression',
    message: 'Ядро без зависимостей: динамический import() запрещён.',
  },
];

/**
 * Директива ESLint в комментарии разметки Svelte. Её исполняет svelte/comment-directive (выключено ниже):
 * без этого запрета такой комментарий молча ничего бы не делал.
 */
const INLINE_DIRECTIVES = [
  {
    selector: 'SvelteHTMLComment[value=/^\\s*eslint-(?:disable|enable)/]',
    message: 'Директивы ESLint в комментариях не действуют: исключение из правила — только блоком в eslint.config.js, с причиной.',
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
    // Директивы в комментариях не действуют во всём коде (см. шапку файла).
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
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
    rules: {
      // Имена в <script lang="ts"> проверяет svelte-check; no-undef не понимает типы TypeScript.
      'no-undef': 'off',
      // Исполняет <!-- eslint-disable … --> в разметке в обход noInlineConfig; такие комментарии ловит INLINE_DIRECTIVES.
      'svelte/comment-directive': 'off',
    },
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
    rules: { 'no-restricted-syntax': ['error', ...DATE_PARSING, ...INLINE_DIRECTIVES] },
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
      'no-restricted-syntax': ['error', ...DATE_PARSING, ...NATIVE_DYNAMIC_IMPORT, ...INLINE_DIRECTIVES],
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
      ],
      'no-restricted-globals': [
        'error',
        { name: 'crypto', message: 'crypto в ядре запрещён: идентификаторы и случайность передаются снаружи.' },
        { name: 'performance', message: 'Ядро не читает часы: время передаётся аргументом.' },
        // Глобальный объект — обход всех запретов ядра: globalThis.Date.now(), globalThis.crypto.
        ...['globalThis', 'self', 'window', 'global'].map((name) => ({
          name,
          message: `${name} в ядре запрещён: через глобальный объект обходят запреты часов, случайности и crypto.`,
        })),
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
