import { cleanTestDatabase } from './db-cleanup.js';

export default function globalSetup(): void {
  if (process.env.PLAYWRIGHT_USE_ISOLATED_SERVER === '1') cleanTestDatabase();
}
