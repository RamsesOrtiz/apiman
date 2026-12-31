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
    await expect(featureAccessDialog.userSelect).toBeVisible();
    await featureAccessDialog.featureCheckbox(restrictedUser, 'Workbench').uncheck();
    await featureAccessDialog.userSection(restrictedUser).getByRole('button', { name: 'Save' }).click();
    await expect(featureAccessDialog.root.getByText(/Active sessions were revoked/i)).toBeVisible();

    // Mobile 360x640 check inside dialog.
    await page.setViewportSize({ width: 360, height: 640 });
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(hasOverflow).toBe(false);
    await page.setViewportSize({ width: 1280, height: 800 });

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

test('should-reorder-feature-tabs-in-feature-manager-and-persist-across-reload', async ({
  page,
  loginPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  await loginPage.openAccountMenu();
  await page.getByRole('menuitem', { name: 'Feature Access' }).click();
  await page.getByRole('button', { name: 'Feature Manager' }).click();
  const mgrDialog = page.getByRole('dialog', { name: 'Feature Manager' });
  await expect(mgrDialog).toBeVisible();
  await mgrDialog.getByRole('button', { name: 'Move Runner up' }).click();
  await mgrDialog.getByRole('checkbox', { name: 'Enable Docs for user profiles' }).click();
  await expect(mgrDialog.getByText('Off for users')).toBeVisible();
  await mgrDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(mgrDialog.getByRole('status')).toContainText('Feature settings saved.');
  await mgrDialog.getByRole('button', { name: 'Close feature manager' }).click();
  await expect(page.getByText('Off globally')).toBeVisible();
  await page.getByRole('button', { name: 'Close feature access' }).click();

  await page.reload();
  const firstTab = page.getByRole('navigation', { name: 'Workspace view' }).getByRole('button').first();
  await expect(firstTab).toHaveText(/Runner/);

  // Restore default order & re-enable Docs for user profiles.
  await loginPage.openAccountMenu();
  await page.getByRole('menuitem', { name: 'Feature Access' }).click();
  await page.getByRole('button', { name: 'Feature Manager' }).click();
  await mgrDialog.getByRole('button', { name: 'Move Runner down' }).click();
  await mgrDialog.getByRole('checkbox', { name: 'Enable Docs for user profiles' }).click();
  await mgrDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(mgrDialog.getByRole('status')).toContainText('Feature settings saved.');
  await mgrDialog.getByRole('button', { name: 'Close feature manager' }).click();
  await page.getByRole('button', { name: 'Close feature access' }).click();
});
