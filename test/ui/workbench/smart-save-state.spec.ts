import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-manage-smart-save-and-update-button-states', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  const saveBtn = page.getByRole('button', { name: 'Save' });
  const urlInput = page.getByRole('textbox', { name: 'Request URL' });

  // Untouched default request -> Save disabled.
  await expect(saveBtn).toBeDisabled();

  // Editing URL enables Save.
  await urlInput.fill('https://example.com/smart-save-check');
  await expect(saveBtn).toBeEnabled();

  // Clearing URL disables Save.
  await urlInput.fill('');
  await expect(saveBtn).toBeDisabled();

  // Re-enter URL and save -> transitions to disabled Update.
  await urlInput.fill('https://example.com/smart-save-check');
  await saveBtn.click();
  const updateBtn = page.getByRole('button', { name: 'Update' });
  await expect(updateBtn).toBeDisabled();

  // Modifying URL enables Update and displays unsaved dot.
  await urlInput.fill('https://example.com/smart-save-check-v2');
  await expect(updateBtn).toBeEnabled();
  await expect(page.getByLabel('Unsaved changes')).toBeVisible();

  // Reverting URL disables Update and hides dot.
  await urlInput.fill('https://example.com/smart-save-check');
  await expect(updateBtn).toBeDisabled();
  await expect(page.getByLabel('Unsaved changes')).toBeHidden();

  // Clean up saved request.
  await page.getByRole('button', { name: /Delete saved request GET example\.com\/smart-save-check/i }).click();
  await page.getByRole('alertdialog', { name: 'Delete saved request?' }).getByRole('button', { name: 'Delete request' }).click();
});
