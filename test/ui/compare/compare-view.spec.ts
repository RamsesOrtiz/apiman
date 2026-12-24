import { expect, test } from '../fixtures';

test('should-compare-json-and-txt-and-preserve-workbench-state', async ({
  page,
  config,
  loginPage,
  workbenchPage,
  comparePage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  const keepUrl = config.mockUrl('/keep-me');
  await workbenchPage.urlInput.fill(keepUrl);

  await comparePage.openView('Compare');
  const leftEditor = comparePage.leftRegion.locator('.cm-content');
  const rightEditor = comparePage.rightRegion.locator('.cm-content');
  await expect(leftEditor).toBeVisible();
  await expect(rightEditor).toBeVisible();

  await leftEditor.click();
  await page.keyboard.insertText('{"b":2,"a":1}');
  await rightEditor.click();
  await page.keyboard.insertText('{\n  "a": 1,\n  "b": 2\n}');
  await comparePage.compareButton.click();
  await expect(page.getByRole('status')).toContainText('No differences found');

  await page.getByRole('button', { name: 'Edit inputs' }).click();
  await rightEditor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('{"a":1,"b":3,"c":4}');
  await comparePage.compareButton.click();
  await expect(page.getByRole('status')).toContainText('added');
  await expect(page.getByRole('status')).toContainText('removed');

  await comparePage.clearBothButton.click();
  await expect(leftEditor).toBeVisible();

  await workbenchPage.openView('Workbench');
  await expect(workbenchPage.urlInput).toHaveValue(keepUrl);
});
