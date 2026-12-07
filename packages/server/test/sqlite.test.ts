import { describe, expect, it } from 'vitest';
import { IN_MEMORY, openDatabase } from '../src/db';

describe('node:sqlite', () => {
  it('открывает базу в памяти, пишет и читает в транзакции', () => {
    const db = openDatabase(IN_MEMORY);
    try {
      db.exec('CREATE TABLE note (id INTEGER PRIMARY KEY, body TEXT NOT NULL) STRICT');
      const insert = db.prepare('INSERT INTO note (body) VALUES (?)');

      db.exec('BEGIN IMMEDIATE');
      insert.run('первая');
      insert.run('вторая');
      db.exec('COMMIT');

      const rows = db.prepare('SELECT id, body FROM note ORDER BY id').all();
      expect(rows).toEqual([
        { id: 1, body: 'первая' },
        { id: 2, body: 'вторая' },
      ]);
      expect(db.prepare('PRAGMA quick_check').get()).toEqual({ quick_check: 'ok' });
    } finally {
      db.close();
    }
  });
});
