const { test, expect } = require('../../fixtures');
const env = require('../../config/env');
const { BasePage } = require('../../pages/BasePage');
const { MODULES, TITLE_SUFFIX } = require('../../config/constants');
const KNOWN_API_FAILURES = require('../../config/knownApiFailures');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test.describe('Smoke', { tag: '@smoke' }, () => {
  test.describe('signed out', () => {
    test.use({ role: null });

    test('the API health check responds', async ({ api }) => {
      const response = await api.health();
      expect(response.status()).toBe(200);
    });
  });

  test('the main navigation lists every module', async ({ page, app }) => {
    await new BasePage(page).open('/customers');

    await expect(app.navigation).toBeVisible();
    for (const module of MODULES) {
      await expect(app.navLink(module.name), `${module.name} link`).toBeVisible();
    }
  });

  for (const module of MODULES) {
    test(`${module.name} page opens without errors`, async ({ page, monitor }) => {
      monitor.expectApiFailures(KNOWN_API_FAILURES.filter(failure => failure.module === module.name));
      const screen = new BasePage(page);
      await screen.open(module.path);

      const expectedPath = module.landsOn || module.path;
      await expect(page).toHaveURL(new RegExp(`^${escapeRegExp(env.baseURL + expectedPath)}(\\?.*)?$`));
      await expect(page).toHaveTitle(module.title + TITLE_SUFFIX);
      // The page has rendered, then its own API calls have finished.
      await expect(screen.readyMarker(module.ready), `${module.name} content`).toBeVisible();
      await monitor.waitForApiToSettle();
      await screen.expectNoErrorScreen();
      monitor.expectHealthy();
    });
  }
});
