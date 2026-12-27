import { expect, test } from '../fixtures';

test('should-save-baseline-snapshot-and-open-compare-diff', async ({
  page,
  api,
  config,
  loginPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  const wsId = await api.defaultWorkspaceId();
  const saved = await api.createSavedRequest(wsId, {
    name: 'Health Snapshot',
    method: 'GET',
    url: config.healthUrl(),
    allowPrivateNetwork: true,
  });

  try {
    await page.reload();
    await page.getByRole('tab', { name: 'Saved' }).click();
    await page.getByRole('button', { name: /GET Health Snapshot/ }).click();
    await page.getByRole('button', { name: /Send/ }).click();

    const responseRegion = page.getByRole('region', { name: 'Response' });
    await expect(responseRegion.getByRole('button', { name: 'Response snapshots' })).toBeVisible();
    await responseRegion.getByRole('button', { name: 'Response snapshots' }).click();

    const modal = page.getByRole('dialog', { name: /Snapshots/i });
    await expect(modal).toBeVisible();
    await modal.getByLabel('Snapshot label').fill('Baseline Health');
    await modal.getByRole('button', { name: 'Save Snapshot' }).click();
    await expect(modal.getByRole('status')).toContainText('Snapshot saved.');
    await expect(modal.getByText('Baseline Health')).toBeVisible();

    // Open Compare view pre-loaded with baseline (left) and current response (right).
    await modal.getByRole('button', { name: 'Diff vs Baseline' }).click();
    await expect(page.getByRole('button', { name: 'Compare', exact: true }).first()).toBeVisible();
  } finally {
    await api.deleteSavedRequest(saved.id);
  }
});
