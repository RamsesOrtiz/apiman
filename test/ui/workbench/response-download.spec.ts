import { readFileSync } from 'node:fs';
import { expect, test } from '../fixtures';

test('should-download-response-body-as-json', async ({
  page,
  config,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  await workbenchPage.sendUrl(config.healthUrl(), { allowPrivate: true });
  await expect(page.getByText('200 OK')).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    workbenchPage.responseDownloadButton.click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^apiman-response-\d{4}-\d{2}-\d{2}\.json$/);
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const content = JSON.parse(readFileSync(filePath!, 'utf8')) as { ok: boolean };
  expect(content).toEqual({ ok: true });
});
