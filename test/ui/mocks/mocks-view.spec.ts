import { expect, test } from '../fixtures';

test('should-validate-create-test-in-workbench-and-delete-api-mock', async ({
  page,
  loginPage,
  mocksPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  await mocksPage.openView('API Mock');

  // Empty name disables Create Mock.
  await expect(mocksPage.createButton).toBeDisabled();
  await expect(page.getByText('Mock name is required.')).toBeVisible();

  // Invalid status disables Create Mock with inline error.
  await mocksPage.nameInput.fill('greeting');
  await mocksPage.statusInput.fill('99');
  await expect(page.getByText('Status code must be an integer between 100 and 599.')).toBeVisible();
  await expect(mocksPage.createButton).toBeDisabled();

  // Forbidden header (Set-Cookie) disables Create Mock with inline error.
  await mocksPage.statusInput.fill('201');
  await page.getByRole('button', { name: 'Add header' }).click();
  await page.getByRole('textbox', { name: 'Header 2 key' }).fill('Set-Cookie');
  await expect(page.getByText('Header "Set-Cookie" is managed by the server and cannot be overridden.')).toBeVisible();
  await expect(mocksPage.createButton).toBeDisabled();
  await page.getByRole('button', { name: 'Remove Set-Cookie' }).click();

  // Valid mock creates cleanly; Update Mock is disabled until something changes.
  await expect(mocksPage.createButton).toBeEnabled();
  await mocksPage.createButton.click();
  await expect(page.getByRole('status')).toContainText('Mock created.');
  const updateButton = page.getByRole('button', { name: 'Update Mock' });
  await expect(updateButton).toBeDisabled();
  await mocksPage.statusInput.fill('202');
  await expect(updateButton).toBeEnabled();
  await mocksPage.statusInput.fill('201');
  await expect(updateButton).toBeDisabled();

  // Test in Workbench loads mock URL with Private network enabled and returns exact mock response.
  await mocksPage.testInWorkbenchButton.click();
  await expect(workbenchPage.urlInput).toHaveValue(
    new RegExp(`/api/mock/${workerAdmin.username.toLowerCase()}/get/greeting$`),
  );
  await expect(workbenchPage.privateNetworkSwitch).toBeChecked();
  await workbenchPage.sendButton.click();
  await expect(page.getByText('201 Created')).toBeVisible();
  await expect(workbenchPage.responseRegion).toContainText('"ok": true');

  // Hit count incremented and active toggle works from the list pane.
  await mocksPage.openView('API Mock');
  await expect(page.getByText('1 hit')).toBeVisible();
  const activeToggle = page.getByRole('checkbox', { name: 'Active mock GET greeting' });
  await activeToggle.click();
  await expect(activeToggle).not.toBeChecked();
  await expect(mocksPage.testInWorkbenchButton).toBeDisabled();
  await activeToggle.click();
  await expect(activeToggle).toBeChecked();

  // Mobile 360x640 check on API Mock view.
  await page.setViewportSize({ width: 360, height: 640 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);

  // Clean up mock.
  await page.setViewportSize({ width: 1280, height: 800 });
  await mocksPage.deleteButton('GET', 'greeting').click();
  await mocksPage.alertDialog('Delete mock?').getByRole('button', { name: 'Delete mock' }).click();
  await expect(page.getByText('No mocks yet')).toBeVisible();
});

test('should-disable-test-in-workbench-when-workbench-feature-is-disabled', async ({
  page,
  api,
  config,
  loginPage,
  mocksPage,
  workerAdmin,
}) => {
  const stamp = Date.now();
  const username = `nowb${stamp}`;
  const displayName = 'Mocks Only User';

  const created = await api.createUser({
    username,
    displayName,
    password: config.regularPassword,
    role: 'user',
  });

  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  try {
    // Grant only API Mock (Workbench disabled).
    await page.evaluate(async (userId) => {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/features`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
        body: JSON.stringify({ features: ['mocks'] }),
      });
      if (!res.ok) throw new Error(`Failed to update features: ${res.status}`);
    }, created.id);

    await loginPage.logOut();
    await loginPage.signInAs(username, config.regularPassword, displayName);

    // Workbench tab is absent; user lands on API Mock.
    await expect(mocksPage.tabButton('Workbench')).toHaveCount(0);
    await expect(mocksPage.nameInput).toBeVisible();

    // Create an active mock; Test in Workbench must remain disabled with clear tooltip.
    await mocksPage.nameInput.fill('only-mock');
    await mocksPage.createButton.click();
    await expect(page.getByRole('status')).toContainText('Mock created.');
    await expect(mocksPage.testInWorkbenchButton).toBeDisabled();
    await expect(mocksPage.testInWorkbenchButton).toHaveAttribute(
      'title',
      'Workbench feature is disabled for your account',
    );
  } finally {
    await loginPage.logOut().catch(() => undefined);
    await loginPage.goto();
    await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
    await api.deleteUser(created.id).catch(() => undefined);
  }
});
