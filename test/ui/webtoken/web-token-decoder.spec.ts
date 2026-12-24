import { expect, test } from '../fixtures';

function toBase64Url(value: object): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

test('should-decode-jwt-locally-with-unverified-warning-and-expiry-status', async ({
  page,
  config,
  loginPage,
  workbenchPage,
  webTokenPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  const apiRequests: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/')) apiRequests.push(req.url());
  });

  const keepUrl = config.mockUrl('/preserve-from-jwt');
  await workbenchPage.urlInput.fill(keepUrl);

  await webTokenPage.openView('Web Token');
  await expect(page.getByText('Decoded only — signature NOT verified')).toBeVisible();

  const expiredJwt = `${toBase64Url({ alg: 'HS256', typ: 'JWT' })}.${toBase64Url({ sub: '123456', name: 'APIman Dev', exp: 1_600_000_000, iat: 1_599_996_400 })}.dummysignature`;

  apiRequests.length = 0;
  await webTokenPage.tokenInput.fill(`Bearer ${expiredJwt}`);

  await expect(page.getByText('alg: HS256')).toBeVisible();
  await expect(page.getByText('typ: JWT')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Expired');
  await expect(page.getByRole('region', { name: 'Decoded Header' })).toContainText('"HS256"');
  await expect(page.getByRole('region', { name: 'Decoded Payload' })).toContainText('"APIman Dev"');
  expect(apiRequests).toEqual([]);

  const twoSegmentToken = `${toBase64Url({ sub: 'user-id-1', iat: 1_798_050_838, exp: 1_798_054_438, ver: 1 })}.fakesignature`;
  await webTokenPage.tokenInput.fill(twoSegmentToken);
  await expect(page.getByText('2-segment token (payload.signature — no header)')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Decoded Payload' })).toContainText('"user-id-1"');
  await expect(page.getByRole('region', { name: 'Decoded Header' })).toContainText('does not include a separate header segment');

  await webTokenPage.tokenInput.fill('not-a-jwt');
  await expect(page.getByRole('alert')).toContainText('Invalid token format');

  await webTokenPage.clearButton.click();
  await expect(webTokenPage.tokenInput).toHaveValue('');

  await workbenchPage.openView('Workbench');
  await expect(workbenchPage.urlInput).toHaveValue(keepUrl);
});
