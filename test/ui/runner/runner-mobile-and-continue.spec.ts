import { expect, test } from '../fixtures';

test('should-render-runner-cleanly-on-360x640-and-continue-when-stop-on-error-unchecked', async ({
  page,
  api,
  config,
  loginPage,
  runnerPage,
  workerAdmin,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  await runnerPage.openView('Runner');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);

  // Switch to desktop size for queue execution check with stopOnError unchecked.
  await page.setViewportSize({ width: 1280, height: 800 });
  const wsId = await api.defaultWorkspaceId();
  const rFail = await api.createSavedRequest(wsId, {
    name: 'Expect 404',
    method: 'GET',
    url: config.apiEndpoint('/api/nonexistent-runner-check'),
    allowPrivateNetwork: true,
  });
  const rOk = await api.createSavedRequest(wsId, {
    name: 'Expect 200',
    method: 'GET',
    url: config.healthUrl(),
    allowPrivateNetwork: true,
  });

  try {
    await runnerPage.refreshButton.click();
    await runnerPage.requestCheckbox('Expect 404').check();
    await runnerPage.requestCheckbox('Expect 200').check();
    await runnerPage.stopOnErrorCheckbox.uncheck();
    await runnerPage.runButton.click();

    await expect(page.getByText('1 passed')).toBeVisible();
    await expect(page.getByText('1 failed')).toBeVisible();
    await expect(page.getByText('skipped')).toHaveCount(0);
  } finally {
    await api.deleteSavedRequest(rFail.id);
    await api.deleteSavedRequest(rOk.id);
  }
});
