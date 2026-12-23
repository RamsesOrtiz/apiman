import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

function toBase64Url(value: object): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

test('should-decode-jwt-locally-with-unverified-warning-and-expiry-status', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  // Track any unexpected backend calls while using Web Token decoder.
  const apiRequests: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/')) apiRequests.push(req.url());
  });

  const urlInput = page.getByRole('textbox', { name: 'Request URL' });
  await urlInput.fill('https://example.com/preserve-from-jwt');

  await page.getByRole('navigation', { name: 'Workspace view' }).getByRole('button', { name: 'Web Token' }).click();
  await expect(page.getByText('Decoded only — signature NOT verified')).toBeVisible();

  const expiredJwt = `${toBase64Url({ alg: 'HS256', typ: 'JWT' })}.${toBase64Url({ sub: '123456', name: 'APIman Dev', exp: 1_600_000_000, iat: 1_599_996_400 })}.dummysignature`;
  const tokenInput = page.getByRole('textbox', { name: 'JWT token' });

  apiRequests.length = 0;
  await tokenInput.fill(`Bearer ${expiredJwt}`);

  await expect(page.getByText('alg: HS256')).toBeVisible();
  await expect(page.getByText('typ: JWT')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Expired');
  await expect(page.getByRole('region', { name: 'Decoded Header' })).toContainText('"HS256"');
  await expect(page.getByRole('region', { name: 'Decoded Payload' })).toContainText('"APIman Dev"');
  expect(apiRequests).toEqual([]);

  // 2-segment APIman-style signed token (payload.signature) decodes payload cleanly.
  const twoSegmentToken = `${toBase64Url({ sub: 'user-id-1', iat: 1_798_050_838, exp: 1_798_054_438, ver: 1 })}.fakesignature`;
  await tokenInput.fill(twoSegmentToken);
  await expect(page.getByText('2-segment token (payload.signature — no header)')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Decoded Payload' })).toContainText('"user-id-1"');
  await expect(page.getByRole('region', { name: 'Decoded Header' })).toContainText('does not include a separate header segment');

  // Malformed token displays a clean error.
  await tokenInput.fill('not-a-jwt');
  await expect(page.getByRole('alert')).toContainText('Invalid token format');

  // Clear resets state.
  await page.getByRole('region', { name: 'JWT input' }).getByRole('button', { name: 'Clear' }).click();
  await expect(tokenInput).toHaveValue('');

  // Return to Workbench and verify state is preserved.
  await page.getByRole('navigation', { name: 'Workspace view' }).getByRole('button', { name: 'Workbench' }).click();
  await expect(urlInput).toHaveValue('https://example.com/preserve-from-jwt');
});
