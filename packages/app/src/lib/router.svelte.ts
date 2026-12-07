import { parseHash, type Route } from './router';

/** Текущий экран по location.hash; обновляется по событию hashchange. */
export class HashRouter {
  route: Route = $state.raw({ name: 'home' });

  /** Подписывается на смену адреса; возвращает функцию отписки. */
  start(win: Window): () => void {
    const update = (): void => {
      this.route = parseHash(win.location.hash);
    };
    update();
    win.addEventListener('hashchange', update);
    return () => win.removeEventListener('hashchange', update);
  }
}
