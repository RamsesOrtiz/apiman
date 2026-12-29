import { expect, test } from '../fixtures';

test('should-keep-login-dark-toggle-light-dark-and-persist-across-reload', async ({
  page,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  // Login screen always stays dark.
  await loginPage.goto();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // Switch to light mode via topbar icon button.
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // Reloading persists light mode from the server.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // Verify light mode works across Docs and SOAP / XML views.
  await workbenchPage.openView('Docs');
  await expect(page.getByLabel('Document title')).toBeVisible();
  await workbenchPage.openView('SOAP / XML');
  await expect(page.getByLabel('SOAP endpoint URL')).toBeVisible();

  // Switch back to dark mode via Account menu item.
  await page.getByRole('button', { name: new RegExp(`Account menu for`) }).click();
  await page.getByRole('menuitem', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
