import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-configure-auth-import-curl-and-use-environments', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  // 1. Import cURL with method, header, Bearer auth, and JSON body.
  await page.getByRole('button', { name: /Import cURL/i }).click();
  const curlDialog = page.getByRole('dialog', { name: 'Import cURL' });
  await expect(curlDialog).toBeVisible();
  await curlDialog.getByLabel(/Paste a cURL command/i).fill(
    `curl -X POST 'https://api.example.com/items' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer curl-token-123' \\\n  -d '{"hello":"world"}'`,
  );
  await curlDialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(curlDialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Request URL' })).toHaveValue('https://api.example.com/items');

  // Verify Auth tab was populated with Bearer token.
  await page.getByRole('tab', { name: /Auth/i }).click();
  await expect(page.getByRole('combobox', { name: 'Auth type' })).toHaveValue('bearer');
  await expect(page.getByLabel('Token', { exact: true })).toHaveValue('curl-token-123');

  // 2. Create an environment with a plain variable, set active, and send a request using {{healthUrl}}.
  await page.getByRole('button', { name: 'Manage environments' }).click();
  const envDialog = page.getByRole('dialog', { name: 'Environments' });
  await expect(envDialog).toBeVisible();
  await envDialog.getByPlaceholder('New environment').fill('Local Dev');
  await envDialog.getByRole('button', { name: 'Create environment' }).click();
  await expect(envDialog.getByRole('heading', { name: 'Local Dev' })).toBeVisible();

  await envDialog.getByRole('button', { name: 'Set active' }).click();
  const saveVarsBtn = envDialog.getByRole('button', { name: 'Save variables' });
  await expect(saveVarsBtn).toBeDisabled();
  await envDialog.getByRole('button', { name: 'Add variable' }).click();
  await envDialog.getByLabel('Variable 1 key').fill('healthUrl');
  await envDialog.getByLabel('Variable 1 value').fill('http://127.0.0.1:3098/api/health');
  await expect(saveVarsBtn).toBeEnabled();
  await saveVarsBtn.click();
  await expect(envDialog.getByRole('status')).toContainText('Variables saved.');
  await expect(saveVarsBtn).toBeDisabled();
  // Pressing Escape closes EnvironmentsDialog
  await page.keyboard.press('Escape');
  await expect(envDialog).toBeHidden();

  // Import cURL with a {{healthUrl}} template URL
  await page.getByRole('button', { name: /Import cURL/i }).click();
  await expect(curlDialog).toBeVisible();
  await curlDialog.getByLabel(/Paste a cURL command/i).fill(`curl '{{healthUrl}}'`);
  await curlDialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(curlDialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Request URL' })).toHaveValue('{{healthUrl}}');

  await page.getByRole('switch', { name: /Private/i }).click();
  await page.getByRole('button', { name: /Send/i }).click();
  await expect(page.getByText('200 OK')).toBeVisible();

  // Clean up test environment (and verify Escape closes only nested confirm dialog first).
  await page.getByRole('button', { name: 'Manage environments' }).click();
  await envDialog.getByRole('button', { name: 'Delete environment Local Dev' }).click();
  const confirmDeleteDialog = page.getByRole('alertdialog', { name: 'Delete environment?' });
  await expect(confirmDeleteDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirmDeleteDialog).toBeHidden();
  await expect(envDialog).toBeVisible();

  await envDialog.getByRole('button', { name: 'Delete environment Local Dev' }).click();
  await confirmDeleteDialog.getByRole('button', { name: 'Delete environment' }).click();
  await expect(confirmDeleteDialog).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(envDialog).toBeHidden();
});
