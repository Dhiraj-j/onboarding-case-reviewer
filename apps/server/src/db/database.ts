import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { paths } from '../config';

export type Db = Database.Database;

export function openDatabase(path: string): Db {
  const file = path === ':memory:' ? path : resolve(paths.root, path);
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });

  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT)');
  const applied = new Set(db.prepare('SELECT name FROM schema_migrations').pluck().all());

  for (const name of readdirSync(paths.migrations).sort()) {
    if (!name.endsWith('.sql') || applied.has(name)) continue;
    db.transaction(() => {
      db.exec(readFileSync(join(paths.migrations, name), 'utf8'));
      db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(name, new Date().toISOString());
    })();
  }
}
