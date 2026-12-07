import type { CapacitorConfig } from '@capacitor/cli';
import brand from './brand.json';

/**
 * Общая конфигурация обеих сборок APK. Идентификатор демо (app.kktreis.demo) и подписи под иконкой
 * задаются вариантами сборки в android/app/build.gradle; здесь — идентификатор рабочей сборки.
 * После раздачи рабочей сборки идентификатор не меняется никогда (docs/PROMPT.md, 13.1).
 */
const config: CapacitorConfig = {
  appId: 'app.kktreis',
  appName: brand.name,
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // Страница для WebView старше minWebViewVersion (docs/FACTS.md, раздел 6).
    errorPath: 'webview-update.html',
  },
  android: {
    minWebViewVersion: 98,
    // Отладка WebView выключена во всех сборках; verify-apk.sh проверяет это в готовом APK.
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    // CapacitorHttp подменяет fetch вызовом без потоковой передачи — не включается и не загружается.
    CapacitorHttp: { enabled: false, disabled: true },
    SplashScreen: {
      // Приложение прячет заставку само после первого кадра (Platform.appReady);
      // автоскрытие — страховка на случай, если веб-часть не загрузилась.
      launchAutoHide: true,
      launchShowDuration: 2000,
    },
  },
};

export default config;
