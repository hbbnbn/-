import { svelte } from '@sveltejs/vite-plugin-svelte';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import brand from './brand.json' with { type: 'json' };
import version from './version.json' with { type: 'json' };

/** Две сборки из одного кода: demo — «Тобол демо» (без сервера), work — рабочая «Тобол». */
type AppMode = 'demo' | 'work';

/**
 * Нижняя граница браузеров (docs/FACTS.md, раздел 6): Android WebView / Chrome 98 и Safari 15.4 на iPhone.
 * Синтаксис понижается до этой границы при сборке; API из запретного списка ищет tools/check-browser-floor.mjs.
 */
const BROWSER_FLOOR = ['chrome98', 'safari15.4', 'ios15.4'];

function resolveAppMode(mode: string, isProductionBuild: boolean): AppMode {
  if (mode === 'demo' || mode === 'work') return mode;
  if (isProductionBuild) {
    throw new Error(`Сборка приложения требует --mode demo или --mode work (получено «${mode}»).`);
  }
  return 'demo'; // vite dev, vite preview и vitest без явного режима
}

/** Заголовок страницы и метка сборки в index.html; verify-apk.sh сверяет метку с вариантом APK. */
function htmlBuildInfo(appMode: AppMode): Plugin {
  const values: Record<string, string> = {
    '__TOBOL_TITLE__': appMode === 'demo' ? brand.demoName : brand.name,
    '__TOBOL_MODE__': appMode,
    '__TOBOL_VERSION__': version.versionName,
  };
  return {
    name: 'tobol-html-build-info',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        let result = html;
        for (const [token, value] of Object.entries(values)) result = result.replaceAll(token, value);
        if (result.includes('__TOBOL_')) throw new Error('index.html: остался неизвестный маркер __TOBOL_…');
        return result;
      },
    },
  };
}

export default defineConfig(({ command, mode, isPreview }) => {
  const appMode = resolveAppMode(mode, command === 'build' && isPreview !== true);
  return {
    plugins: [svelte(), htmlBuildInfo(appMode)],
    define: {
      __TOBOL_MODE__: JSON.stringify(appMode),
      __TOBOL_VERSION__: JSON.stringify(version.versionName),
    },
    build: {
      target: BROWSER_FLOOR,
      // .vite/manifest.json: по нему tools/check-size.mjs находит JS первого экрана
      manifest: true,
    },
    test: {
      include: ['test/**/*.test.ts'],
      environment: 'node',
    },
  };
});
