import { expect, test } from '../fixtures';

test('should-not-store-credentials-or-tokens-in-web-storage', async ({ page, loginPage, workerAdmin }) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
  const storage = await page.evaluate(() => [localStorage, sessionStorage].flatMap((store) =>
    Array.from({ length: store.length }, (_, index) => [store.key(index), store.getItem(store.key(index)!)]),
  ));
  const serialized = JSON.stringify(storage).toLowerCase();
  for (const forbidden of ['password', 'token', 'session', 'history', 'uiadmin-password']) {
    expect(serialized).not.toContain(forbidden);
  }
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => cookie.name === 'apiman_session');
  expect(session).toBeDefined();
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe('Strict');
  expect(session?.path).toBe('/api');
});
