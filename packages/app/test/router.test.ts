import { describe, expect, it } from 'vitest';
import { HOME_HREF, parseHash } from '../src/lib/router';

describe('parseHash', () => {
  it.each(['', '#', '#/', '/', HOME_HREF, '#/?from=link'])('«%s» — главный экран', (hash) => {
    expect(parseHash(hash)).toEqual({ name: 'home' });
  });

  it('неизвестный адрес — «экран не найден» с нормализованным путём', () => {
    expect(parseHash('#/trip/42/')).toEqual({ name: 'not-found', path: '/trip/42' });
    expect(parseHash('#trip')).toEqual({ name: 'not-found', path: '/trip' });
  });
});
