import { expect, test } from '../fixtures';

test('should-require-username-and-password-before-submit', async ({ page, config, loginPage }) => {
  let posts = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/auth/session') && request.method() === 'POST') posts++;
  });
  await loginPage.goto();
  await loginPage.submit();
  await expect(loginPage.heading).toBeVisible();
  await expect.poll(() => posts).toBe(0);
  await loginPage.usernameInput.fill(config.admin.username);
  await loginPage.submit();
  await expect(loginPage.heading).toBeVisible();
  await expect.poll(() => posts).toBe(0);
});
