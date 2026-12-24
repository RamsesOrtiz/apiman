import { expect, test } from '../fixtures';

test('should-highlight-template-variables-in-url-and-body', async ({
  page,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  await workbenchPage.urlInput.fill('{{baseUrl}}/v{{version}}/users');
  await expect(page.locator('.env-var-token', { hasText: '{{baseUrl}}' })).toBeVisible();
  await expect(page.locator('.env-var-token', { hasText: '{{version}}' })).toBeVisible();

  await workbenchPage.setBody('{"id":"{{userId}}"}');
  await expect(page.locator('.cm-env-var', { hasText: '{{userId}}' })).toBeVisible();
});
