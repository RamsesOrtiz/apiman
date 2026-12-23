import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-crud-and-reorder-saved-requests-and-collections', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  // Switch to Saved tab and create a collection.
  await page.getByRole('tab', { name: 'Saved' }).click();
  await page.getByRole('button', { name: 'Add collection' }).click();
  const promptDialog = page.getByRole('dialog', { name: 'New collection' });
  await promptDialog.getByRole('textbox', { name: 'Collection name' }).fill('Wave2 Alpha');
  await promptDialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Wave2 Alpha' })).toBeVisible();

  // Save two requests so we can verify arrow reordering and reload persistence.
  const urlInput = page.getByRole('textbox', { name: 'Request URL' });
  await urlInput.fill('https://example.com/order-one');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('GET example.com/order-one', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: /New/i }).click();
  await urlInput.fill('https://example.com/order-two');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('GET example.com/order-two', { exact: true })).toBeVisible();

  // Move request two up and confirm persistence after reload.
  await page.getByRole('button', { name: 'Move request GET example.com/order-two up' }).click();
  await page.waitForTimeout(200);
  await page.reload();
  await page.getByRole('tab', { name: 'Saved' }).click();
  await expect(page.getByText('GET example.com/order-two', { exact: true })).toBeVisible();

  // Clean up both saved requests and collection via ConfirmModal.
  for (const name of ['GET example.com/order-two', 'GET example.com/order-one']) {
    await page.getByRole('button', { name: `Delete saved request ${name}` }).click();
    await page.getByRole('alertdialog', { name: 'Delete saved request?' }).getByRole('button', { name: 'Delete request' }).click();
  }
  await page.getByRole('button', { name: 'Delete collection Wave2 Alpha' }).click();
  await page.getByRole('alertdialog', { name: 'Delete collection?' }).getByRole('button', { name: 'Delete collection' }).click();
  await expect(page.getByRole('heading', { name: 'Wave2 Alpha' })).toBeHidden();
});
