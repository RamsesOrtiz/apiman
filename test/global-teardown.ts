import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { cleanTestDatabase } from './db-cleanup.js';

function collectFailedUiScreenshots(): void {
  const uiArtifactsDir = path.resolve(process.cwd(), 'test-results', 'ui', 'artifacts');
  if (!existsSync(uiArtifactsDir)) return;

  const screenshotsDir = path.resolve(process.cwd(), 'screenshots');
  const entries = readdirSync(uiArtifactsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const caseDir = path.join(uiArtifactsDir, entry.name);
    const files = readdirSync(caseDir, { withFileTypes: true });
    for (const file of files) {
      if (!file.isFile() || !file.name.toLowerCase().endsWith('.png')) continue;
      mkdirSync(screenshotsDir, { recursive: true });
      const safeName = `${entry.name}-${file.name}`.replace(/[^A-Za-z0-9._-]/g, '_');
      copyFileSync(path.join(caseDir, file.name), path.join(screenshotsDir, safeName));
    }
  }
}

export default function globalTeardown(): void {
  collectFailedUiScreenshots();
  if (process.env.PLAYWRIGHT_USE_ISOLATED_SERVER === '1') cleanTestDatabase();
}
