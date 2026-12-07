// Константы сборки: подставляются Vite (define в vite.config.ts) и в коде становятся литералами.

/** Сборка: demo — «Тобол демо» без сервера, work — рабочая «Тобол». Задаётся `vite build --mode demo|work`. */
declare const __TOBOL_MODE__: 'demo' | 'work';

/** versionName из packages/app/version.json — единственного источника версии. */
declare const __TOBOL_VERSION__: string;
