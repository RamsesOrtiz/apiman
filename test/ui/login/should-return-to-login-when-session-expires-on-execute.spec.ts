import { expect, test } from '../fixtures';

test('should-return-to-login-when-session-expires-on-execute', async ({ page, loginPage, workbenchPage, workerAdmin }) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
  await page.route('**/api/execute', (route) =>
    route.fulfill({ status: 401, json: { error: 'Login session expired. Please sign in again.' } }),
  );
  await workbenchPage.sendButton.click();
  await expect(loginPage.heading).toBeVisible();
});
