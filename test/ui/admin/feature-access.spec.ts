import { expect, test } from '../fixtures';

test('should-manage-feature-access-and-gate-tabs-for-restricted-users', async ({
  page,
  api,
  loginPage,
  featureAccessDialog,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  const restrictedUser = `fauser${Date.now()}`;
  const created = await api.createUser({ username: restrictedUser, displayName: restrictedUser });
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  try {
    await loginPage.openMenuItem('Feature Access');
    await expect(featureAccessDialog.root).toBeVisible();

    await featureAccessDialog.openFilter(restrictedUser);
    await featureAccessDialog.featureCheckbox(restrictedUser, 'Workbench').uncheck();
    await featureAccessDialog.userSection(restrictedUser).getByRole('button', { name: 'Save' }).click();
    await expect(featureAccessDialog.root.getByText(/Active sessions were revoked/i)).toBeVisible();
    await featureAccessDialog.doneButton.click();

    await loginPage.logOut();

    const unauthorizedWorkbenchCalls: string[] = [];
    page.on('response', (res) => {
      if (res.status() === 403 && /\/api\/(workspaces|history|environments)/.test(res.url())) {
        unauthorizedWorkbenchCalls.push(res.url());
      }
    });

    await loginPage.signInAs(restrictedUser, created.password);

    await expect(loginPage.tabButton('Workbench')).toHaveCount(0);
    await expect(loginPage.tabButton('Compare')).toHaveAttribute('aria-pressed', 'true');
    await expect(loginPage.tabButton('Web Token')).toBeVisible();
    await expect(loginPage.sidebarToggleButton).toHaveCount(0);
    expect(unauthorizedWorkbenchCalls).toHaveLength(0);

    await loginPage.logOut();
    await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

    await page.evaluate(async (userId) => {
      await fetch(`/api/admin/users/${encodeURIComponent(userId)}/features`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
        body: JSON.stringify({ features: [] }),
      });
    }, created.id);

    await loginPage.logOut();
    await loginPage.signInAs(restrictedUser, created.password);

    await expect(page.getByRole('heading', { name: 'No features enabled' })).toBeVisible();
    await loginPage.logOut();
    await expect(loginPage.signInButton).toBeVisible();
  } finally {
    await loginPage.signInAs(workerAdmin.username, workerAdmin.password).catch(() => undefined);
    await api.deleteUser(created.id);
  }
});
