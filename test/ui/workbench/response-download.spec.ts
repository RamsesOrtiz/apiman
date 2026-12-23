import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-download-response-body-as-json', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  await page.getByRole('textbox', { name: 'Request URL' }).fill('http://127.0.0.1:3098/api/health');
  await page.getByRole('switch', { name: /Private/i }).click();
  await page.getByRole('button', { name: /Send/i }).click();
  await expect(page.getByText('200 OK')).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download response body' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^apiman-response-\d{4}-\d{2}-\d{2}\.json$/);
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const content = JSON.parse(readFileSync(filePath!, 'utf8')) as { ok: boolean };
  expect(content).toEqual({ ok: true });
});
