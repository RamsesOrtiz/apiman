import { expect, test } from '../fixtures';

test('should-log-out-and-return-to-login-screen', async ({ page, loginPage, workbenchPage, workerAdmin }) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
  await workbenchPage.logOut();
  await expect(loginPage.heading).toBeVisible();
  await expect(workbenchPage.sendButton).toHaveCount(0);
  await expect(page.getByText('History', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(loginPage.heading).toBeVisible();
});
