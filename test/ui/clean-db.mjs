import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const directory = path.resolve(process.cwd(), 'tmp/playwright/ui');
mkdirSync(directory, { recursive: true });
for (const name of readdirSync(directory, { withFileTypes: true })) {
  if (name.isFile() && /^apiman-ui-\d+\.db(?:-(?:wal|shm|journal))?$/.test(name.name)) {
    rmSync(path.join(directory, name.name), { force: true });
  }
}
