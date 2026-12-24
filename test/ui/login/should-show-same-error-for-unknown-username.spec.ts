import { expect, test } from '../fixtures';

test('should-show-same-error-for-unknown-username', async ({ loginPage }) => {
  await loginPage.goto();
  await loginPage.fillCredentials('missing-ui-user', 'anything-here');
  await loginPage.submit();
  await expect(loginPage.errorAlert).toContainText('Invalid username or password.');
  await expect(loginPage.heading).toBeVisible();
});
