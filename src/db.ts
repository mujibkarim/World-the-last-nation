import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export type DB = DatabaseSync;

export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

/** Applies every migrations/NNN_*.sql file that has not run yet. */
export function migrate(db: DB): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const done = new Set((db.prepare('SELECT name FROM schema_migrations').all() as { name: string }[]).map(r => r.name));
  const dir = join(here, 'migrations');
  for (const file of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    if (done.has(file)) continue;
    const sql = readFileSync(join(dir, file), 'utf8');
    tx(db, () => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(file, Date.now());
    });
  }
}

let depth = 0;
/**
 * Runs fn inside one database transaction. Node runs JavaScript on a single thread
 * and node:sqlite is synchronous, so a transaction can never interleave with another
 * request: every trade, vote or tick is all-or-nothing.
 */
export function tx<T>(db: DB, fn: () => T): T {
  if (depth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const out = fn();
    depth--;
    db.exec('COMMIT');
    return out;
  } catch (e) {
    depth--;
    db.exec('ROLLBACK');
    throw e;
  }
}

export function getState(db: DB, key: string, def: string): string {
  const row = db.prepare('SELECT value FROM game_state WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : def;
}
export function setState(db: DB, key: string, value: string): void {
  db.prepare('INSERT INTO game_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
