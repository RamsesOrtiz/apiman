import { expect, test } from '../fixtures';

test('should-sign-in-with-valid-admin-credentials', async ({ page, loginPage, workbenchPage, workerAdmin }) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
  await expect(workbenchPage.sendButton).toBeVisible();
  await workbenchPage.openAccountMenu();
  await expect(page.getByText('Signed in as')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Users' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Log out' })).toBeVisible();
});
