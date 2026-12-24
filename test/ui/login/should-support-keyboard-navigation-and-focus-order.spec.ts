import { expect, test } from '../fixtures';

test('should-support-keyboard-navigation-and-focus-order', async ({ page, loginPage }) => {
  await loginPage.goto();
  await expect(loginPage.usernameInput).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(loginPage.passwordInput).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(loginPage.signInButton).toBeFocused();
});
