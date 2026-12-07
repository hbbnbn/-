import brand from '../../brand.json';

export type BuildMode = 'demo' | 'work';

/** Режим сборки: константа времени сборки, а не настройка. */
export const BUILD_MODE: BuildMode = __TOBOL_MODE__;

export const APP_VERSION: string = __TOBOL_VERSION__;

/** «Тобол демо» в демо-сборке, «Тобол» в рабочей (packages/app/brand.json). */
export const APP_TITLE: string = BUILD_MODE === 'demo' ? brand.demoName : brand.name;

export const APP_SUBTITLE: string = brand.subtitle;
