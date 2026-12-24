import { expect, test } from '../fixtures';

test('should-crud-and-reorder-saved-requests-and-collections', async ({
  page,
  config,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  await workbenchPage.savedTab.click();
  await workbenchPage.addCollectionButton.click();
  const promptDialog = workbenchPage.dialog('New collection');
  await promptDialog.getByRole('textbox', { name: 'Collection name' }).fill('Wave2 Alpha');
  await promptDialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Wave2 Alpha' })).toBeVisible();

  const orderOneUrl = config.mockUrl('/order-one');
  const orderTwoUrl = config.mockUrl('/order-two');
  const orderOneHost = new URL(orderOneUrl).host;
  const orderTwoHost = new URL(orderTwoUrl).host;

  await workbenchPage.urlInput.fill(orderOneUrl);
  await workbenchPage.saveButton.click();
  await expect(page.getByText(`GET ${orderOneHost}/order-one`, { exact: true })).toBeVisible();

  await workbenchPage.newRequestButton.click();
  await workbenchPage.urlInput.fill(orderTwoUrl);
  await workbenchPage.saveButton.click();
  await expect(page.getByText(`GET ${orderTwoHost}/order-two`, { exact: true })).toBeVisible();

  // Wait for the reorder network response instead of an arbitrary sleep.
  await Promise.all([
    page.waitForResponse((res) => res.url().includes('/requests/reorder') && res.ok()),
    page.getByRole('button', { name: `Move request GET ${orderTwoHost}/order-two up` }).click(),
  ]);
  await page.reload();
  await workbenchPage.savedTab.click();
  await expect(page.getByText(`GET ${orderTwoHost}/order-two`, { exact: true })).toBeVisible();

  for (const name of [`GET ${orderTwoHost}/order-two`, `GET ${orderOneHost}/order-one`]) {
    await page.getByRole('button', { name: `Delete saved request ${name}` }).click();
    await workbenchPage.alertDialog('Delete saved request?').getByRole('button', { name: 'Delete request' }).click();
  }
  await page.getByRole('button', { name: 'Delete collection Wave2 Alpha' }).click();
  await workbenchPage.alertDialog('Delete collection?').getByRole('button', { name: 'Delete collection' }).click();
  await expect(page.getByRole('heading', { name: 'Wave2 Alpha' })).toBeHidden();
});
