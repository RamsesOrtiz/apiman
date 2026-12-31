import http from 'node:http';
import { expect, test } from '../fixtures';

test('should-render-soap-workspace-default-wrap-save-wsdl-history-parity-and-fit-mobile', async ({
  page,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  const xmlServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/xml; charset=utf-8' });
    res.end('<soap:Envelope><soap:Body><Echo>hello</Echo></soap:Body></soap:Envelope>');
  });
  await new Promise<void>((resolve) => xmlServer.listen(0, '127.0.0.1', resolve));
  const port = (xmlServer.address() as { port: number }).port;
  const endpointUrl = `http://127.0.0.1:${port}/echo`;
  const wsdlUrl = `http://127.0.0.1:${port}/echo?wsdl`;

  try {
    await loginPage.goto();
    await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

    await workbenchPage.openView('SOAP / XML');
    await expect(page.getByRole('region', { name: 'WSDL importer' })).toBeVisible();
    await expect(page.getByLabel('SOAP HTTP method')).toHaveValue('POST');

    // Default Wrap ON for SOAP request body, toggleable off.
    const reqWrapBtn = page.getByRole('button', { name: 'Wrap XML request body' });
    await expect(reqWrapBtn).toHaveAttribute('aria-pressed', 'true');
    await reqWrapBtn.click();
    await expect(reqWrapBtn).toHaveAttribute('aria-pressed', 'false');
    await reqWrapBtn.click();
    await expect(reqWrapBtn).toHaveAttribute('aria-pressed', 'true');

    // Save with wsdlUrl, reload, and restore from Saved tab.
    await page.getByLabel('WSDL URL').fill(wsdlUrl);
    await page.getByLabel('SOAP endpoint URL').fill(endpointUrl);
    await page.getByRole('region', { name: 'WSDL importer' }).getByRole('switch').click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('SOAP request saved.')).toBeVisible();

    await page.reload();
    await workbenchPage.openView('SOAP / XML');
    await page.getByRole('tab', { name: /Saved/ }).click();
    // Shared SavedPanel provides Add collection button and resizable separator.
    await expect(page.getByRole('button', { name: 'Add collection' })).toBeVisible();
    await expect(page.getByRole('separator', { name: 'Resize SOAP sidebar' })).toBeVisible();
    await page.getByRole('button', { name: /POST.*SOAP echo/ }).click();
    await expect(page.getByLabel('WSDL URL')).toHaveValue(wsdlUrl);
    await expect(page.getByLabel('SOAP endpoint URL')).toHaveValue(endpointUrl);
    await expect(page.getByRole('button', { name: 'Update', exact: true })).toBeDisabled();

    // Send SOAP request and verify Workbench response toolbar parity + Export history button.
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText('200 OK')).toBeVisible();
    await page.getByRole('tab', { name: /History/ }).click();
    await expect(page.getByRole('button', { name: 'Export history' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Find in XML response' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Wrap XML response' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Raw', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Compare XML response' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'SOAP snapshots' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download XML response' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy XML response' })).toBeVisible();

    // Open Snapshots modal and close it.
    await page.getByRole('button', { name: 'SOAP snapshots' }).click();
    await expect(page.getByRole('dialog')).toContainText('SOAP Snapshots');
    await page.getByRole('button', { name: 'Close SOAP snapshots dialog' }).click();

    // Mobile 360x640 check.
    await page.setViewportSize({ width: 360, height: 640 });
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(hasOverflow).toBe(false);
  } finally {
    await new Promise<void>((resolve) => xmlServer.close(() => resolve()));
  }
});
