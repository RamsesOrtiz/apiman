import { expect, test } from '../fixtures';

test('should-render-soap-xml-view-with-methods-xml-editor-and-fit-mobile', async ({
  page,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  await workbenchPage.openView('SOAP / XML');
  await expect(page.getByRole('region', { name: 'WSDL importer' })).toBeVisible();
  await expect(page.getByLabel('SOAP HTTP method')).toHaveValue('POST');
  await page.getByLabel('SOAP HTTP method').selectOption('GET');
  await expect(page.getByLabel('SOAP HTTP method')).toHaveValue('GET');
  await page.getByLabel('SOAP HTTP method').selectOption('POST');

  // Mobile 360x640 check.
  await page.setViewportSize({ width: 360, height: 640 });
  const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(hasOverflow).toBe(false);
});
