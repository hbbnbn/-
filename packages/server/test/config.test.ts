import { describe, expect, it } from 'vitest';
import { DEFAULT_DB_PATH, DEFAULT_HOST, DEFAULT_PORT, readConfig } from '../src/config';

describe('readConfig', () => {
  it('по умолчанию слушает только локальный адрес', () => {
    expect(readConfig({})).toEqual({ port: DEFAULT_PORT, host: DEFAULT_HOST, dbPath: DEFAULT_DB_PATH });
    expect(DEFAULT_HOST).toBe('127.0.0.1');
  });

  it('берёт PORT, HOST и DB_PATH из окружения', () => {
    expect(readConfig({ PORT: '3000', HOST: '0.0.0.0', DB_PATH: '/srv/tobol/tobol.sqlite' })).toEqual({
      port: 3000,
      host: '0.0.0.0',
      dbPath: '/srv/tobol/tobol.sqlite',
    });
  });

  it('пустые значения считает отсутствующими', () => {
    expect(readConfig({ PORT: ' ', HOST: '', DB_PATH: '' })).toEqual(readConfig({}));
  });

  it('не стартует с неверным портом', () => {
    expect(() => readConfig({ PORT: 'abc' })).toThrow(/PORT/);
    expect(() => readConfig({ PORT: '0' })).toThrow(/PORT/);
    expect(() => readConfig({ PORT: '70000' })).toThrow(/PORT/);
  });
});
