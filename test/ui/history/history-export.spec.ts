import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-export-history-as-json-and-txt', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  const exportButton = page.getByRole('button', { name: 'Export history' });
  await expect(exportButton).toBeDisabled();

  // Execute a local health request with Private network enabled to create a real history entry.
  await page.getByRole('textbox', { name: 'Request URL' }).fill('http://127.0.0.1:3098/api/health');
  await page.getByRole('switch', { name: /Private/i }).click();
  await page.getByRole('button', { name: /Send/i }).click();
  await expect(page.getByText('200 OK')).toBeVisible();

  await expect(exportButton).toBeEnabled();
  await exportButton.click();

  const dialog = page.getByRole('dialog', { name: 'Export history' });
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
  expect(jsonContent.entries.some((entry) => entry.url.includes('/api/health'))).toBe(true);

  await expect(dialog).toBeHidden();

  // Export TXT
  await exportButton.click();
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
  expect(txtContent).toContain('http://127.0.0.1:3098/api/health');

  // Escape closes modal cleanly
  await exportButton.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Clean up history via confirmation modal
  await page.getByRole('button', { name: 'Clear history' }).click();
  const confirmDialog = page.getByRole('alertdialog', { name: 'Clear all history?' });
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Clear history' }).click();
  await expect(exportButton).toBeDisabled();
});
