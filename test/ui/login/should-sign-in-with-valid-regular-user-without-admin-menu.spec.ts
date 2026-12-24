import { expect, test } from '../fixtures';

test('should-sign-in-with-valid-regular-user-without-admin-menu', async ({ page, api, loginPage, workbenchPage }, testInfo) => {
  const user = await api.createUser({
    username: `ui-${testInfo.workerIndex}-${Date.now()}-reg`,
    displayName: 'UI Regular',
  });
  await loginPage.goto();
  await loginPage.signInAs(user.username, user.password, /ui regular/i);
  await workbenchPage.openAccountMenu();
  await expect(page.getByRole('menuitem', { name: 'Log out' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Users' })).toHaveCount(0);
});
