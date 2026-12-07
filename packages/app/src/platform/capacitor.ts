import { SplashScreen } from '@capacitor/splash-screen';
import type { Platform } from './types';

/**
 * Реализация для APK. Этот модуль загружается динамически и только внутри оболочки Capacitor,
 * поэтому плагины не попадают в JavaScript первого экрана веб-версии.
 */
export function createCapacitorPlatform(): Platform {
  return {
    kind: 'android',
    async appReady() {
      await afterNextPaint();
      await SplashScreen.hide();
    },
  };
}

function afterNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}
