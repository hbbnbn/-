import type { Platform } from './types';

/** Браузер: без плагинов, загружается сразу вместе с первым экраном. */
export function createWebPlatform(): Platform {
  return {
    kind: 'web',
    appReady: () => Promise.resolve(),
  };
}
