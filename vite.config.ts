import { defineConfig } from 'vitest/config'

// Относительная база: сайт работает из любого подкаталога (GitHub Pages отдаёт его из /<репозиторий>/).
export default defineConfig({
  base: './',
  build: {
    target: 'es2023',
    sourcemap: true,
    chunkSizeWarningLimit: 4000,
  },
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
