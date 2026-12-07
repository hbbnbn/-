// Сборка сервера в один файл: dist/server.mjs (плюс карта исходников).
// Зависимости (Fastify и др.) входят в файл; встроенные модули Node (node:*) остаются внешними.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  sourcemap: true,
  legalComments: 'eof',
  logLevel: 'info',
  // Пакеты CommonJS внутри ESM-файла вызывают require(): даём им настоящий.
  banner: {
    js: "import { createRequire as __tobolCreateRequire } from 'node:module';\nconst require = __tobolCreateRequire(import.meta.url);",
  },
});
