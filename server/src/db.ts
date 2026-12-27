import Database, { type Database as DatabaseInstance } from 'better-sqlite3';
import { chmodSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DB_PATH } from './paths.js';

const parent = path.dirname(DB_PATH);
mkdirSync(parent, { recursive: true, mode: 0o700 });
if (process.platform !== 'win32') chmodSync(parent, 0o700);

export const db: DatabaseInstance = new Database(DB_PATH, { timeout: 5000 });
if (process.platform !== 'win32') chmodSync(DB_PATH, 0o600);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.pragma('synchronous = NORMAL');

export function closeDatabase(): void {
  if (db.open) db.close();
}
