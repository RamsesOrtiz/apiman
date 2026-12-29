import { expect, test } from '../fixtures';

test('should-create-run-now-toggle-delete-monitor-and-fit-mobile', async ({
  page,
  api,
  config,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  const wsId = await api.defaultWorkspaceId();
  const saved = await api.createSavedRequest(wsId, {
    name: 'Mon Target',
    method: 'GET',
    url: config.healthUrl(),
    allowPrivateNetwork: true,
  });

  try {
    await workbenchPage.openView('Monitors');
    await page.getByLabel('Monitor name').fill('Local Health');
    await page.getByRole('button', { name: 'Save Monitor' }).click();
    await expect(page.getByRole('status')).toContainText('Monitor created.');
    await expect(page.getByText('Local Health').first()).toBeVisible();

    // Update Monitor is disabled when no changes exist, enables on edit, saves cleanly.
    const updateBtn = page.getByRole('button', { name: 'Update Monitor' });
    await expect(updateBtn).toBeDisabled();
    await page.getByLabel('Monitor name').fill('Local Health Updated');
    await expect(updateBtn).toBeEnabled();
    await updateBtn.click();
    await expect(page.getByRole('status')).toContainText('Monitor updated.');
    await expect(updateBtn).toBeDisabled();

    // Create Monitor button in header switches back to new-monitor form.
    await page.getByRole('button', { name: 'Create Monitor' }).click();
    await expect(page.getByRole('button', { name: 'Save Monitor' })).toBeVisible();
    await page.getByRole('button', { name: /^Local Health Updated/ }).click();

    await page.getByRole('button', { name: 'Run monitor Local Health Updated now' }).click();
    await expect(page.getByRole('status')).toContainText('Health check completed.');
    await expect(page.getByText('Healthy')).toBeVisible();
    await expect(page.getByRole('img', { name: /Latency sparkline/i })).toBeVisible();

    // Expandable, horizontally scrollable timeline modal.
    await page.getByRole('button', { name: /Expand timeline graph/i }).click();
    const timelineDialog = page.getByRole('dialog', { name: /Monitor Timeline/i });
    await expect(timelineDialog).toBeVisible();
    await expect(timelineDialog.getByTestId('monitor-timeline-scroll')).toBeVisible();
    await expect(timelineDialog.getByRole('img', { name: /Expanded latency timeline/i })).toBeVisible();
    const failuresToggle = timelineDialog.getByRole('button', { name: /Failures only/i });
    await failuresToggle.click();
    await expect(failuresToggle).toHaveAttribute('aria-pressed', 'true');
    await timelineDialog.getByRole('button', { name: 'Close monitor timeline' }).click();
    await expect(timelineDialog).toBeHidden();

    // Also closes on Escape.
    await page.getByRole('button', { name: /Expand timeline graph/i }).click();
    await expect(timelineDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(timelineDialog).toBeHidden();

    const activeBox = page.getByRole('checkbox', { name: 'Active monitor Local Health Updated' });
    await activeBox.click();
    await expect(page.getByText('Paused')).toBeVisible();

    // Mobile 360x640 check.
    await page.setViewportSize({ width: 360, height: 640 });
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(hasOverflow).toBe(false);
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.getByRole('button', { name: 'Delete monitor Local Health Updated' }).click();
    await page.getByRole('alertdialog', { name: 'Delete monitor?' }).getByRole('button', { name: 'Delete monitor' }).click();
    await expect(page.getByText('No monitors yet.')).toBeVisible();
  } finally {
    await api.deleteSavedRequest(saved.id);
  }
});
