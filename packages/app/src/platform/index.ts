import type { Platform } from './types';
import { createWebPlatform } from './web';

export type { Platform } from './types';

let current: Promise<Platform> | undefined;

/**
 * Платформа выбирается один раз. В APK мост Capacitor объявляет window.Capacitor ещё до загрузки
 * страницы, поэтому проверка не требует импорта @capacitor/core: в браузере код Capacitor не загружается вовсе.
 */
export function getPlatform(): Promise<Platform> {
  current ??= isNativeShell()
    ? import('./capacitor').then(
        (module) => module.createCapacitorPlatform(),
        (error: unknown) => {
          console.error('Не загрузилась нативная часть, работаем как веб-версия', error);
          return createWebPlatform();
        },
      )
    : Promise.resolve(createWebPlatform());
  return current;
}

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
}

function isNativeShell(): boolean {
  const bridge = (globalThis as { Capacitor?: CapacitorBridge }).Capacitor;
  return typeof bridge?.isNativePlatform === 'function' && bridge.isNativePlatform();
}
