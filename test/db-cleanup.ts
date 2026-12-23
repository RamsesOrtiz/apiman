import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const directory = path.resolve(process.cwd(), 'tmp', 'playwright');
const uiDirectory = path.join(directory, 'ui');

export function cleanTestDatabase(): void {
  mkdirSync(directory, { recursive: true });
  for (const name of readdirSync(directory)) {
    if (name.startsWith('apiman-test.db') || name.startsWith('restart-session.db') || name.startsWith('users-import.db') || name === 'users-import.json') {
      try { rmSync(path.join(directory, name), { force: true }); } catch { /* ignore locked file during shutdown */ }
    }
  }
  if (existsSync(uiDirectory)) {
    for (const entry of readdirSync(uiDirectory, { withFileTypes: true })) {
      if (entry.isFile() && /^apiman-ui-\d+\.db(?:-(?:wal|shm|journal))?$/.test(entry.name)) {
        try { rmSync(path.join(uiDirectory, entry.name), { force: true }); } catch { /* ignore locked file during shutdown */ }
      }
    }
  }
}
