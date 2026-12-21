import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const directory = path.resolve(process.cwd(), 'tmp', 'playwright');
export function cleanTestDatabase(): void {
  mkdirSync(directory, { recursive: true });
  for (const name of readdirSync(directory)) {
    if (name.startsWith('apiman-test.db') || name.startsWith('restart-session.db') || name.startsWith('users-import.db') || name === 'users-import.json') rmSync(path.join(directory, name), { force: true });
  }
}
