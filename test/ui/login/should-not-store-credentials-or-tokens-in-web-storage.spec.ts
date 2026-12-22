import { test, expect } from '@playwright/test';
import { signIn } from '../support.js';
test('should-not-store-credentials-or-tokens-in-web-storage', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  await page.goto('/');
  await signIn(page);
  const storage = await page.evaluate(() => [localStorage, sessionStorage].flatMap((store) =>
    Array.from({ length: store.length }, (_, index) => [store.key(index), store.getItem(store.key(index)!) ]),
  ));
  const serialized = JSON.stringify(storage).toLowerCase();
  for (const forbidden of ['password', 'token', 'session', 'history', 'uiadmin-password']) expect(serialized).not.toContain(forbidden);
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => cookie.name === 'apiman_session');
  expect(session).toBeDefined();
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe('Strict');
  expect(session?.path).toBe('/api');
});
