const { test, expect } = require('../../fixtures');
const env = require('../../config/env');

// A real password is typed in this file, so nothing is recorded: no trace,
// video or screenshot. Settings made here also win over --trace on, UI mode
// and the VS Code extension, and signInAs() refuses to type if any is on.
// (Playwright only allows these options per file, not per describe group.)
test.use({ role: null, trace: 'off', video: 'off', screenshot: 'off' });

// Never retried: a retry after a wrong password is one more failed sign-in.
test.describe.configure({ retries: 0 });

test.describe('Login with a valid account', { tag: '@login' }, () => {
  test('Admin signs in and returns to the page they asked for', async ({ page, loginPage }) => {
    test.skip(!env.hasCredentials('admin'), `No Admin login in .env.${env.envName}`);

    await page.goto('/customers');
    await expect(page).toHaveURL(/\/login\?from=/);
    await loginPage.signInAs('admin');
    await loginPage.expectSignedIn();

    await expect(page).toHaveURL(/\/customers$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
  });
});
