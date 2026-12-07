import { describe, expect, it } from 'vitest';
import { CORE_CONTRACT_VERSION } from '../src/index';

describe('@tobol/core', () => {
  it('экспортирует версию контракта', () => {
    expect(CORE_CONTRACT_VERSION).toBe(0);
  });
});
