import { expect, test } from '../fixtures';

test('should-submit-register-request-and-approve-from-admin-tickets', async ({
  page,
  loginPage,
  workerAdmin,
}) => {
  const stamp = Date.now();
  const reqUser = `uiReg${stamp}`;
  const reqEmail = `${reqUser}@example.com`;

  await loginPage.goto();

  // Login screen stays dark across Sign in / Register / Forgot Password.
  const main = page.locator('main[data-theme="dark"]');
  await expect(main).toBeVisible();

  await page.getByRole('button', { name: 'Register' }).click();
  await expect(main).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Request an account' })).toBeVisible();

  await page.getByLabel('Username').fill(reqUser);
  await page.getByLabel('Display name').fill('UI Registered User');
  await page.getByLabel('Email').fill(reqEmail);
  await page.getByRole('button', { name: 'Submit Registration Request' }).click();
  await expect(page.getByRole('status')).toContainText('administrator review');

  // Toggle Forgot Password view cleanly.
  await page.getByRole('button', { name: /Back to Sign in/i }).click();
  await page.getByRole('button', { name: 'Forgot Password?' }).click();
  await expect(page.getByRole('heading', { name: 'Forgot password?' })).toBeVisible();
  await page.getByRole('button', { name: /Back to Sign in/i }).click();

  // Admin signs in, opens Tickets, approves registration using Password Generator.
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
  await loginPage.openMenuItem('Tickets');
  const ticketsDialog = page.getByRole('dialog', { name: 'Support Tickets' });
  await expect(ticketsDialog).toBeVisible();

  await ticketsDialog.getByRole('button', { name: new RegExp(`Registration request: ${reqUser}`) }).click();
  await expect(ticketsDialog.getByText('SYSTEM · Registration').first()).toBeVisible();

  await ticketsDialog.getByRole('button', { name: 'Generate password' }).click();
  const genDialog = page.getByRole('dialog', { name: 'Password Generator' });
  await expect(genDialog).toBeVisible();
  const generatedPwd = (await genDialog.getByTestId('generated-password').textContent()) ?? '';
  expect(generatedPwd.length).toBeGreaterThanOrEqual(12);
  await genDialog.getByRole('button', { name: 'Use password' }).click();
  await expect(genDialog).toBeHidden();

  await ticketsDialog.getByRole('button', { name: /Approve & Create User/i }).click();
  await expect(ticketsDialog.getByRole('status')).toContainText(`User ${reqUser} created`);

  // Sign out and sign in as the newly approved user.
  await page.keyboard.press('Escape');
  await loginPage.logOut();
  await loginPage.signInAs(reqUser, generatedPwd, /UI Registered User/i);
  await expect(page.locator('header').getByRole('button', { name: /UI Registered User/i })).toBeVisible();
});
