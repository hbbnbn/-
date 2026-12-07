import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/**
 * Сквозные проверки в Chromium (тот же движок, что Android WebView).
 * Браузер — предустановленный в окружении (PLAYWRIGHT_BROWSERS_PATH); @playwright/test закреплён
 * на той же версии. Приложение должно быть собрано заранее: корневой npm run e2e делает это сам.
 */
const PORT = 4173;
const appDir = fileURLToPath(new URL('../packages/app/', import.meta.url));

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    browserName: 'chromium',
    locale: 'ru-RU',
    // Все города маршрута — UTC+5 (docs/PROMPT.md, раздел 21).
    timezoneId: 'Asia/Yekaterinburg',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    {
      name: 'phone',
      use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    },
    {
      name: 'wide',
      use: { viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    command: 'npm run preview',
    cwd: appDir,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env['CI'],
    timeout: 30_000,
  },
});
