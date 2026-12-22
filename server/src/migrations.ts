import crypto from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { MIGRATIONS_DIR, REPO_ROOT } from './paths.js';

interface Migration { version: number; filename: string; sql: string; checksum: string }

export async function applyMigrations(): Promise<void> {
  const existingTables = db.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get() as { count: number };
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, filename TEXT NOT NULL, checksum TEXT NOT NULL, applied_at INTEGER NOT NULL
  )`);
  const migrations: Migration[] = readdirSync(MIGRATIONS_DIR)
    .filter((filename) => /^\d+_.+\.sql$/.test(filename))
    .sort((a, b) => Number(a.match(/^\d+/)?.[0]) - Number(b.match(/^\d+/)?.[0]))
    .map((filename) => {
      const sql = requireMigration(filename);
      return { version: Number(filename.match(/^\d+/)?.[0]), filename, sql, checksum: crypto.createHash('sha256').update(sql).digest('hex') };
    });
  if (new Set(migrations.map((migration) => migration.version)).size !== migrations.length) throw new Error('Database migration filenames contain duplicate version numbers.');
  const applied = db.prepare('SELECT version, filename, checksum FROM schema_migrations ORDER BY version').all() as Array<{ version: number; filename: string; checksum: string }>;
  for (const row of applied) {
    const file = migrations.find((migration) => migration.version === row.version);
    if (!file || file.filename !== row.filename || file.checksum !== row.checksum) throw new Error(`Database migration ${row.version} checksum mismatch; restore the original migration or recover the database.`);
  }
  const latestApplied = applied.at(-1)?.version ?? 0;
  if (latestApplied > (migrations.at(-1)?.version ?? 0)) throw new Error('Database schema is newer than this APIman version. Upgrade APIman before starting it.');
  const pending = migrations.filter((migration) => migration.version > latestApplied);
  if (pending.length && ((applied.length > 0 && existingTables.count > 1) || (applied.length === 0 && existingTables.count > 0))) await createBackup(latestApplied);
  if (pending.length) {
    db.pragma('foreign_keys = OFF');
    try {
      for (const migration of pending) {
        db.transaction(() => {
          db.exec(migration.sql);
          const violations = db.pragma('foreign_key_check') as unknown[];
          if (violations.length > 0) throw new Error(`Database migration ${migration.version} failed foreign key integrity check.`);
          db.prepare('INSERT INTO schema_migrations(version, filename, checksum, applied_at) VALUES (?, ?, ?, ?)').run(migration.version, migration.filename, migration.checksum, Date.now());
        }).immediate();
      }
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }
}

function requireMigration(filename: string): string {
  return readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf8').replace(/\r\n/g, '\n');
}

async function createBackup(fromVersion: number): Promise<void> {
  const directory = path.join(REPO_ROOT, 'db', 'backups');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') chmodSync(directory, 0o700);
  const target = path.join(directory, `apiman-${new Date().toISOString().replace(/[-:.TZ]/g, '')}-v${fromVersion}.db`);
  await db.backup(target);
  if (process.platform !== 'win32') chmodSync(target, 0o600);
  const backups = readdirSync(directory).filter((name) => /^apiman-\d+-v\d+\.db$/.test(name)).sort().reverse();
  for (const stale of backups.slice(5)) rmSync(path.join(directory, stale), { force: true });
}
