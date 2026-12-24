import { expect, test } from '../fixtures';

test('should-persist-session-across-page-reload', async ({ page, loginPage, workbenchPage, workerAdmin }) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
  await page.reload();
  await expect(workbenchPage.sendButton).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(workerAdmin.username, 'i') })).toBeVisible();
});
