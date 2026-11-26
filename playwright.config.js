// @ts-check
const { defineConfig, devices } = require('@playwright/test');
const env = require('./config/env');
const { TIMEOUTS } = require('./config/constants');

const browser = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1440, height: 900 },
  channel: env.channel,
};

module.exports = defineConfig({
  testDir: './tests',
  outputDir: './reports/artifacts',
  timeout: TIMEOUTS.test,
  expect: { timeout: TIMEOUTS.expect },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // The QA environment is shared with manual testers, so keep the load small.
  workers: process.env.CI ? 1 : 2,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/html', open: 'never' }],
    ['json', { outputFile: 'reports/results.json' }],
    // Last: scans what the others wrote for logins and live session cookies.
    ['./reporters/safety-reporter.js', { folders: ['reports'] }],
  ],
  // After all tests: refresh each saved session once, so session cookies
  // captured in this run's traces no longer work. Not a sign-out.
  globalTeardown: require.resolve('./auth/rotate-sessions'),
  use: {
    baseURL: env.baseURL,
    headless: env.headless,
    timezoneId: env.timezoneId,
    locale: env.locale,
    actionTimeout: TIMEOUTS.action,
    navigationTimeout: TIMEOUTS.navigation,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'setup',
      testDir: './auth',
      testMatch: /.*\.setup\.js/,
      // Passwords are typed here, so record nothing. auth.setup.js sets the
      // same in the file itself, which also beats --trace on and UI mode.
      use: { ...browser, trace: 'off', video: 'off', screenshot: 'off' },
    },
    {
      name: 'chromium',
      use: browser,
      dependencies: ['setup'],
    },
  ],
});
