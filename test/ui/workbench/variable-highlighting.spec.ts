import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-highlight-template-variables-in-url-and-body', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  // URL field highlights {{baseUrl}} and {{version}}
  const urlInput = page.getByRole('textbox', { name: 'Request URL' });
  await urlInput.fill('{{baseUrl}}/v{{version}}/users');
  await expect(page.locator('.env-var-token', { hasText: '{{baseUrl}}' })).toBeVisible();
  await expect(page.locator('.env-var-token', { hasText: '{{version}}' })).toBeVisible();

  // Body editor highlights {{userId}}
  await page.getByRole('tab', { name: 'Body' }).click();
  const bodyEditor = page.getByRole('tabpanel', { name: 'Body' }).locator('.cm-content');
  await bodyEditor.click();
  await page.keyboard.insertText('{"id":"{{userId}}"}');
  await expect(page.locator('.cm-env-var', { hasText: '{{userId}}' })).toBeVisible();
});
