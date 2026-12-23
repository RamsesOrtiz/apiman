import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-filter-saved-requests-and-cancel-inflight-request', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  // Save a request so we can test Saved search/filter.
  await page.getByRole('textbox', { name: 'Request URL' }).fill('https://example.com/unique-alpha-filter');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('tab', { name: 'Saved' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('GET example.com/unique-alpha-filter', { exact: true })).toBeVisible();

  const filterInput = page.getByRole('searchbox', { name: 'Filter saved requests' });
  await filterInput.fill('nomatch-xyz');
  await expect(page.getByText('No matching saved requests')).toBeVisible();
  await filterInput.fill('alpha-filter');
  await expect(page.getByText('GET example.com/unique-alpha-filter', { exact: true })).toBeVisible();
  await filterInput.fill('');

  // Clean up saved request via ConfirmModal.
  await page.getByRole('button', { name: /Delete saved request/i }).first().click();
  const confirmDialog = page.getByRole('alertdialog', { name: 'Delete saved request?' });
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Delete request' }).click();

  // Mock a slow /api/execute call and verify Cancel aborts cleanly.
  await page.route('**/api/execute', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    await route.fulfill({ status: 200, json: { status: 200, statusText: 'OK', timeMs: 10000, sizeBytes: 2, headers: {}, body: '{}' } });
  });

  await page.getByRole('textbox', { name: 'Request URL' }).fill('https://example.com/slow');
  await page.getByRole('button', { name: /Send/i }).click();
  const cancelButton = page.getByRole('button', { name: 'Cancel' });
  await expect(cancelButton).toBeVisible();
  await cancelButton.click();

  await expect(page.getByRole('alert')).toContainText('Request cancelled.');
  await expect(page.getByRole('button', { name: /Send/i })).toBeVisible();
});
