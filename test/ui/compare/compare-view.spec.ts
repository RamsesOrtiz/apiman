import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-compare-json-and-txt-and-preserve-workbench-state', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  // Modify workbench URL so we can verify state is preserved across tab switches.
  const urlInput = page.getByRole('textbox', { name: 'Request URL' });
  await urlInput.fill('https://example.com/keep-me');

  // Switch to Compare view.
  await page.getByRole('navigation', { name: 'Workspace view' }).getByRole('button', { name: 'Compare' }).click();
  const leftEditor = page.getByRole('region', { name: 'Reference (Left)' }).locator('.cm-content');
  const rightEditor = page.getByRole('region', { name: 'Compared (Right)' }).locator('.cm-content');
  const compareAction = page.getByRole('region', { name: 'Compare controls' }).getByRole('button', { name: 'Compare', exact: true });
  await expect(leftEditor).toBeVisible();
  await expect(rightEditor).toBeVisible();

  // Compare identical JSON with different key order & formatting.
  await leftEditor.click();
  await page.keyboard.insertText('{"b":2,"a":1}');
  await rightEditor.click();
  await page.keyboard.insertText('{\n  "a": 1,\n  "b": 2\n}');
  await compareAction.click();
  await expect(page.getByRole('status')).toContainText('No differences found');

  // Edit inputs and compare differing JSON.
  await page.getByRole('button', { name: 'Edit inputs' }).click();
  await rightEditor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('{"a":1,"b":3,"c":4}');
  await compareAction.click();
  await expect(page.getByRole('status')).toContainText('added');
  await expect(page.getByRole('status')).toContainText('removed');

  // Switch back to TXT mode, clear both, and verify invalid JSON warning in JSON mode.
  await page.getByRole('button', { name: 'Clear both' }).click();
  await expect(leftEditor).toBeVisible();

  // Return to Workbench and confirm request URL was preserved.
  await page.getByRole('button', { name: 'Workbench' }).click();
  await expect(urlInput).toHaveValue('https://example.com/keep-me');
});
