// Custom fixtures. Import { test, expect } from here, not from @playwright/test.
//
// Pick the signed-in role with test.use({ role: 'technician' }); the default is
// admin. Use test.use({ role: null }) to start signed out.
const fs = require('fs');
const base = require('@playwright/test');
const env = require('../config/env');
const { API } = require('../config/constants');
const { bookAuthCalls, countAuthCalls } = require('../utils/authPacer');
const { LoginPage } = require('../pages/LoginPage');
const { AppShell } = require('../pages/components/AppShell');
const { ApiClient } = require('../api/ApiClient');
const { TestData } = require('../data/TestData');
const { PageMonitor } = require('../utils/pageMonitor');
const log = require('../utils/logger');

const test = base.test.extend({
  role: ['admin', { option: true }],

  // Uses this worker slot's session, saved by auth/auth.setup.js.
  storageState: async ({ role }, use, testInfo) => {
    if (!role) return use({ cookies: [], origins: [] });
    const file = env.storageStatePath(role, testInfo.parallelIndex);
    testInfo.skip(
      !fs.existsSync(file),
      `No saved sign-in for ${env.roleLabel(role)}: its login is missing from .env.${env.envName}, or its sign-in failed in setup.`,
    );
    await use(file);
  },

  // - Opening the app makes a session-refresh call, and the QA server limits
  //   those, so the call is booked with the auth pacer first. Time spent
  //   waiting is added to the test's timeout.
  // - Refresh tokens are single-use, so the refreshed session is saved after
  //   each test; the slot's next test then starts from the newest token.
  // - If the test's last refresh failed (for example 429), the app has stored
  //   a signed-out state in localStorage. The newest cookies are still saved,
  //   but the stored page state is kept from before the test, so one failure
  //   doesn't break the slot's later tests. The test gets a note.
  context: async ({ context, role }, use, testInfo) => {
    const waited = await bookAuthCalls(1);
    if (waited) testInfo.setTimeout(testInfo.timeout + waited);
    countAuthCalls(context, 1);
    let failedRefresh = null;
    context.on('response', response => {
      if (new URL(response.url()).pathname !== API.refresh) return;
      const retryAfter = response.headers()['retry-after'];
      failedRefresh = response.ok()
        ? null
        : `${API.refresh} → ${response.status()}${retryAfter ? ` (rate limited; retry after ${retryAfter} s)` : ''}`;
    });

    await use(context);

    if (!role) return;
    const file = env.storageStatePath(role, testInfo.parallelIndex);
    const state = await context.storageState();
    if (failedRefresh) {
      testInfo.annotations.push({ type: 'session-refresh-failed', description: failedRefresh });
      if (fs.existsSync(file)) state.origins = JSON.parse(fs.readFileSync(file, 'utf8')).origins;
    }
    fs.writeFileSync(file, JSON.stringify(state, null, 2));
  },

  // Knows the test's recording settings, so signInAs() can refuse to type a
  // real login while anything is recorded. If the test fails, typed values are
  // cleared before Playwright captures the failure.
  loginPage: async ({ page, trace, video, screenshot }, use, testInfo) => {
    const loginPage = new LoginPage(page, { recording: { trace, video, screenshot } });
    await use(loginPage);
    if (testInfo.status !== testInfo.expectedStatus) await loginPage.clearTypedValues();
  },

  app: async ({ page }, use) => {
    await use(new AppShell(page));
  },

  api: async ({ request }, use) => {
    await use(new ApiClient(request));
  },

  monitor: async ({ page }, use, testInfo) => {
    const monitor = new PageMonitor(page);
    await use(monitor);
    await monitor.attachTo(testInfo);
  },

  testData: async ({}, use, testInfo) => {
    const data = new TestData({ testInfo });
    testInfo.annotations.push({ type: 'test-data', description: `Records made by this test start with "${data.prefix}"` });
    await use(data);
    const failures = await data.cleanup();
    for (const failure of failures) {
      log.warn(`Cleanup failed in "${testInfo.title}": ${failure}`);
      testInfo.annotations.push({ type: 'cleanup-failed', description: failure });
    }
  },
});

module.exports = { test, expect: base.expect };
