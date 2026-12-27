import { expect, test } from '../fixtures';

test('should-isolate-workbench-disabled-user-across-other-enabled-views', async ({
  page,
  api,
  config,
  loginPage,
  mocksPage,
  ticketsDialog,
  workerAdmin,
}) => {
  const stamp = Date.now();
  const username = `nowball${stamp}`;
  const displayName = 'No Workbench User';

  const created = await api.createUser({
    username,
    displayName,
    password: config.regularPassword,
    role: 'user',
  });

  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  try {
    await page.evaluate(async (userId) => {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/features`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
        body: JSON.stringify({ features: ['runner', 'loadtest', 'mocks'] }),
      });
      if (!res.ok) throw new Error(`Failed to update features: ${res.status}`);
    }, created.id);

    await loginPage.logOut();
    await loginPage.signInAs(username, config.regularPassword, displayName);

    // Workbench tab hidden; Runner, Load Test, and API Mock remain visible.
    await expect(mocksPage.tabButton('Workbench')).toHaveCount(0);
    await expect(mocksPage.tabButton('Runner')).toBeVisible();
    await expect(mocksPage.tabButton('Load Test')).toBeVisible();
    await expect(mocksPage.tabButton('API Mock')).toBeVisible();

    // API Mock Test in Workbench is disabled.
    await mocksPage.openView('API Mock');
    await expect(mocksPage.testInWorkbenchButton).toBeDisabled();

    // Tickets remain accessible from the account menu regardless of workbench access.
    await ticketsDialog.open();
    await expect(ticketsDialog.root).toBeVisible();
    await ticketsDialog.closeButton.click();
  } finally {
    await loginPage.logOut().catch(() => undefined);
    await loginPage.goto();
    await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
    await api.deleteUser(created.id).catch(() => undefined);
  }
});
