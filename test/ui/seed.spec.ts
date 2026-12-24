import { test } from './fixtures';

// The seed intentionally leaves the isolated app at the unauthenticated entry point.
test('seed: unauthenticated login screen', async ({ loginPage }) => {
  await loginPage.goto();
});
