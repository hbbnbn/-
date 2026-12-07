import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const IN_MEMORY = ':memory:';

/**
 * Открывает файл базы (каталог создаётся при необходимости).
 * Режим журнала, synchronous=FULL, quick_check, схема и миграции — задача сервера (docs/PROMPT.md, 14.2 и 14.4).
 */
export function openDatabase(path: string): DatabaseSync {
  if (path !== IN_MEMORY) {
    mkdirSync(dirname(path), { recursive: true });
  }
  return new DatabaseSync(path);
}
