// Signs in per role and worker slot and saves the sessions for the tests to reuse.
//
// - Brucemech refresh tokens are single-use: every page load calls
//   /api/v1/auth/refresh, and a second browser starting from the same saved
//   session gets 401. So each parallel worker slot gets its own sign-in, and
//   fixtures/index.js saves the refreshed session back after every test.
// - Real passwords are typed here, so nothing is recorded. The settings below
//   are made in this file, which also wins over --trace on, UI mode and the
//   VS Code extension. LoginPage.signInAs() refuses to type if any recording
//   is on anyway.
// - Roles are independent. A role without a login in .env.<env> is skipped.
//   If the Field Manager or Technician sign-in fails, that role is skipped (so
//   are its tests), the Admin tests still run, and the safety reporter marks
//   the run as failed at the end. If the Admin sign-in fails the run stops,
//   because most tests need Admin.
// - Sign-ins are never retried: retrying a wrong password could lock the account.
const fs = require('fs');
const path = require('path');
const { test: setup } = require('@playwright/test');
const env = require('../config/env');
const { TIMEOUTS } = require('../config/constants');
const { LoginPage } = require('../pages/LoginPage');
const { bookAuthCalls, countAuthCalls } = require('../utils/authPacer');
const log = require('../utils/logger');

setup.use({ trace: 'off', video: 'off', screenshot: 'off' });
setup.describe.configure({ retries: 0 });

// A browser still open when a test ends (only after a timeout) is emptied
// and closed here, before Playwright captures anything about the failure.
const openContexts = new Set();
setup.afterEach(async () => {
  for (const context of openContexts) {
    for (const page of context.pages()) await new LoginPage(page).clearTypedValues();
    await context.close().catch(() => {});
  }
  openContexts.clear();
});

for (const role of env.roles) {
  setup(`sign in as ${env.roleLabel(role)}`, async ({ browser, trace, video, screenshot }) => {
    setup.skip(!env.hasCredentials(role), `No ${env.roleLabel(role)} login in .env.${env.envName}`);

    const slots = setup.info().config.workers;
    setup.setTimeout(slots * TIMEOUTS.signInPerSlot);
    removeSessions(role); // an older session must not outlive a failed sign-in

    try {
      for (let slot = 0; slot < slots; slot += 1) {
        await signInSlot(browser, role, slot, { trace, video, screenshot });
      }
    } catch (error) {
      removeSessions(role);
      if (env.isPrimaryRole(role)) throw error;
      const reason = `${env.roleLabel(role)} sign-in failed, so its tests are skipped. ${error.message}`;
      setup.info().annotations.push({ type: 'sign-in-failed', description: reason });
      log.warn(reason);
      setup.skip(true, reason);
    }
    log.info(`Signed in as ${env.roleLabel(role)} for ${slots} worker slot(s)`);
  });
}

async function signInSlot(browser, role, slot, recording) {
  // Two calls: the sign-in page's session check and the sign-in itself (see utils/authPacer.js).
  const waited = await bookAuthCalls(2);
  if (waited) setup.info().setTimeout(setup.info().timeout + waited);
  const context = await browser.newContext({ baseURL: env.baseURL });
  openContexts.add(context);
  countAuthCalls(context, 2);
  let loginPage;
  try {
    loginPage = new LoginPage(await context.newPage(), { recording });
    await loginPage.open();
    await loginPage.signInAs(role);
    await loginPage.expectSignedIn();

    const file = env.storageStatePath(role, slot);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await context.storageState({ path: file });
  } catch (error) {
    await loginPage?.clearTypedValues();
    throw error;
  } finally {
    openContexts.delete(context);
    await context.close();
  }
}

function removeSessions(role) {
  for (const file of env.sessionFiles(role)) fs.rmSync(file, { force: true });
}
