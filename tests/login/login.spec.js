const { test, expect } = require('../../fixtures');
const { API, MESSAGES } = require('../../config/constants');

test.describe('Login', { tag: '@login' }, () => {
  test.use({ role: null });

  test('a signed-out visitor opening a page is sent to the sign-in page', async ({ page, loginPage }) => {
    await page.goto('/customers');

    await expect(page).toHaveURL(/\/login\?from=%2Fcustomers$/);
    await expect(loginPage.signInHeading).toBeVisible();
  });

  test('an unknown username is refused', async ({ page, loginPage, app, testData }) => {
    await loginPage.open();
    const loginResponse = page.waitForResponse(response => new URL(response.url()).pathname === API.login);

    await loginPage.signIn({ username: testData.email('unknown'), password: `Wrong-${testData.runId}` });

    expect((await loginResponse).status()).toBe(401);
    await expect(loginPage.errorAlert).toHaveText(MESSAGES.wrongCredentials);
    await expect(page).toHaveURL(/\/login/);
    await expect(app.navigation).toBeHidden();
  });
});
