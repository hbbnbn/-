/**
 * Маршрутизация по хешу (docs/PROMPT.md, 14.5): адрес экрана — после «#», например «#/».
 * Заготовка оболочки: таблицу экранов, состояния «назад» в истории браузера и единый обработчик
 * кнопки «назад» в APK добавляет фундамент.
 */
export type Route = { readonly name: 'home' } | { readonly name: 'not-found'; readonly path: string };

export const HOME_HREF = '#/';

/** Разбирает location.hash. Без побочных эффектов — проверяется модульными тестами. */
export function parseHash(hash: string): Route {
  const path = normalizePath(hash);
  return path === '/' ? { name: 'home' } : { name: 'not-found', path };
}

function normalizePath(hash: string): string {
  let path = hash.startsWith('#') ? hash.slice(1) : hash;
  const query = path.indexOf('?');
  if (query >= 0) path = path.slice(0, query);
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return path;
}
