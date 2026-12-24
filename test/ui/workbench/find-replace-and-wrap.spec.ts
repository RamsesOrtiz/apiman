import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-support-find-replace-wrap-and-raw-toggle-across-editors', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  // Disabled Params row has properly separated kv-disabled class.
  await page.getByRole('button', { name: 'Add parameter' }).click();
  const enableParam = page.getByRole('checkbox', { name: /Enable parameter 1/i });
  await enableParam.uncheck();
  await expect(page.locator('li.kv-row.kv-disabled')).toHaveCount(1);

  // Request Body: Find, Replace, and Wrap buttons.
  await page.getByRole('tab', { name: 'Body' }).click();
  const bodyEditor = page.getByRole('tabpanel', { name: 'Body' }).locator('.cm-content');
  await bodyEditor.click();
  await page.keyboard.insertText('{"greeting":"hello"}');

  await page.getByRole('button', { name: 'Find in request body' }).click();
  const searchPanel = page.locator('.cm-panel.cm-search');
  await expect(searchPanel).toBeVisible();
  await searchPanel.locator('input[name="search"]').fill('hello');
  await searchPanel.locator('input[name="replace"]').fill('world');
  await searchPanel.getByRole('button', { name: 'replace all' }).click();
  await expect(bodyEditor).toContainText('world');
  await searchPanel.locator('button[name="close"]').click();
  await expect(searchPanel).toBeHidden();

  const wrapBtn = page.getByRole('button', { name: 'Wrap' }).first();
  await wrapBtn.click();
  await expect(wrapBtn).toHaveAttribute('aria-pressed', 'true');

  // Mock /api/execute and verify read-only Find (no Replace) + Raw/Pretty in ResponsePane.
  await page.route('**/api/execute', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 200,
        statusText: 'OK',
        timeMs: 12,
        sizeBytes: 19,
        headers: { 'content-type': 'application/json' },
        body: '{"alpha":"beta123"}',
      }),
    });
  });
  await page.getByRole('textbox', { name: 'Request URL' }).fill('https://example.com/v4-check');
  await page.getByRole('button', { name: /Send/i }).click();

  const responseFind = page.getByRole('button', { name: 'Find in response body' });
  await expect(responseFind).toBeVisible();
  await responseFind.click();
  const responseSearch = page.getByRole('region', { name: 'Response' }).locator('.cm-panel.cm-search');
  await expect(responseSearch).toBeVisible();
  await expect(responseSearch.locator('input[name="replace"]')).toBeHidden();
  await responseSearch.locator('button[name="close"]').click();

  await page.getByRole('button', { name: 'Show raw response' }).click();
  await expect(page.getByRole('button', { name: 'Show pretty response' })).toBeVisible();

  // Compare view exposes Find & Replace on each editor.
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Find in Reference (Left)' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Replace in Reference (Left)' })).toBeDisabled();
});
