import { expect, test } from '../fixtures';

test('should-render-login-screen-when-unauthenticated', async ({ page, loginPage }) => {
  await loginPage.goto();
  await expect(loginPage.heading).toBeVisible();
  await expect(page.getByRole('img', { name: 'APIman logo' })).toBeVisible();
  await expect(page.getByText('Private workspace')).toBeVisible();
  await expect(loginPage.usernameInput).toBeFocused();
  await expect(loginPage.usernameInput).toHaveAttribute('placeholder', 'Proxy username');
  await expect(loginPage.passwordInput).toHaveAttribute('type', 'password');
  await expect(loginPage.passwordInput).toHaveAttribute('placeholder', 'Proxy password');
  await expect(loginPage.signInButton).toBeEnabled();
  await expect(page.getByText('Your sign-in uses a secure session cookie stored by the local server.')).toBeVisible();
  await expect(loginPage.errorAlert).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send' })).toHaveCount(0);
  await expect(page.getByPlaceholder('Enter URL or paste text')).toHaveCount(0);
  await expect(page.getByText('History', { exact: true })).toHaveCount(0);
});
