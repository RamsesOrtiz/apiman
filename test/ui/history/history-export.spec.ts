import { readFileSync } from 'node:fs';
import { expect, test } from '../fixtures';

test('should-export-history-as-json-and-txt', async ({
  page,
  config,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  await expect(workbenchPage.exportHistoryButton).toBeDisabled();

  const healthUrl = config.healthUrl();
  await workbenchPage.sendUrl(healthUrl, { allowPrivate: true });
  await expect(page.getByText('200 OK')).toBeVisible();

  await expect(workbenchPage.exportHistoryButton).toBeEnabled();
  await workbenchPage.exportHistoryButton.click();

  const dialog = workbenchPage.dialog('Export history');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('note')).toContainText('may contain bearer tokens');
  await expect(dialog.getByRole('checkbox', { name: /Redact sensitive headers/i })).toBeChecked();

  // Export JSON
  const [jsonDownload] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  expect(jsonDownload.suggestedFilename()).toMatch(/^apiman-history-\d{4}-\d{2}-\d{2}\.json$/);
  const jsonPath = await jsonDownload.path();
  expect(jsonPath).toBeTruthy();
  const jsonContent = JSON.parse(readFileSync(jsonPath!, 'utf8')) as {
    version: number;
    count: number;
    redacted: boolean;
    entries: Array<{ url: string }>;
  };
  expect(jsonContent.version).toBe(1);
  expect(jsonContent.count).toBeGreaterThanOrEqual(1);
  expect(jsonContent.redacted).toBe(true);
  expect(jsonContent.entries.some((entry) => entry.url.includes(config.healthPath))).toBe(true);

  await expect(dialog).toBeHidden();

  // Export TXT
  await workbenchPage.exportHistoryButton.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: 'TXT' }).check();
  const [txtDownload] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  expect(txtDownload.suggestedFilename()).toMatch(/^apiman-history-\d{4}-\d{2}-\d{2}\.txt$/);
  const txtPath = await txtDownload.path();
  expect(txtPath).toBeTruthy();
  const txtContent = readFileSync(txtPath!, 'utf8');
  expect(txtContent).toContain('APIman Request History Export');
  expect(txtContent).toContain(healthUrl);

  // Escape closes modal cleanly
  await workbenchPage.exportHistoryButton.click();
  await expect(dialog).toBeVisible();
  await workbenchPage.pressEscape();
  await expect(dialog).toBeHidden();

  // Clean up history via confirmation modal
  await workbenchPage.clearHistoryButton.click();
  const confirmDialog = workbenchPage.alertDialog('Clear all history?');
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Clear history' }).click();
  await expect(workbenchPage.exportHistoryButton).toBeDisabled();
});
