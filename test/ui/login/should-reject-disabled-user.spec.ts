import { expect, test } from '../fixtures';

test('should-reject-disabled-user', async ({ api, loginPage }, testInfo) => {
  const user = await api.createUser({
    username: `ui-${testInfo.workerIndex}-${Date.now()}-dis`,
    displayName: 'UI Regular',
    disabled: true,
  });
  await loginPage.goto();
  await loginPage.fillCredentials(user.username, user.password);
  await loginPage.submit();
  await expect(loginPage.errorAlert).toContainText('Invalid username or password.');
  await expect(loginPage.heading).toBeVisible();
});
