// Runs once after all tests (globalTeardown in playwright.config.js).
//
// A failed test's trace records its network traffic, including the bruce_rt
// refresh cookie, which works without a password for 30 days. Refresh tokens
// are single-use, so asking for a new one here makes every cookie captured in
// this run's reports useless. The new cookie is saved only in .auth/, which
// git ignores.
//
// This is the same token refresh the app does on every page load. It does not
// sign anyone out (automatic sign-out waits for the devs to confirm what it ends).
const fs = require('fs');
const path = require('path');
const { request } = require('@playwright/test');
const env = require('../config/env');
const { API } = require('../config/constants');
const { bookAuthCalls } = require('../utils/authPacer');
const log = require('../utils/logger');

/**
 * The first line of an error's message, or "unknown error". Playwright's
 * request errors go on with a call log listing every request header, the
 * session cookie included (seen 30 Nov 2026), so the rest is never logged.
 */
function firstLineOf(error) {
  const message = error?.message ?? error;
  let text = '';
  try {
    text = typeof message === 'string' ? message : message == null ? '' : String(message);
  } catch {
    // An object that can't be turned into text has nothing safe to show.
  }
  return text.split(/\r?\n/, 1)[0].trim() || 'unknown error';
}

module.exports = async function rotateSessions() {
  const files = env.sessionFiles();
  let rotated = 0;
  for (const file of files) {
    const name = path.basename(file);
    const context = await request.newContext({
      baseURL: env.baseURL,
      storageState: file,
      // The same headers a browser sends with this call.
      extraHTTPHeaders: { origin: env.baseURL, referer: `${env.baseURL}/` },
    });
    try {
      await bookAuthCalls(1); // the QA server limits refresh calls (utils/authPacer.js)
      const response = await context.post(API.refresh);
      if (response.ok()) {
        await context.storageState({ path: file });
        rotated += 1;
        log.debug(`Rotated the session in ${name}`);
      } else if (response.status() === 401) {
        fs.rmSync(file, { force: true });
        log.warn(`The session in ${name} no longer worked (401), so the file was removed.`);
      } else {
        log.warn(`Could not rotate the session in ${name}: HTTP ${response.status()}`);
      }
    } catch (error) {
      log.warn(`Could not rotate the session in ${name}: ${firstLineOf(error)}`);
    } finally {
      await context.dispose();
    }
  }
  if (files.length) {
    log.info(`Rotated ${rotated} of ${files.length} saved session(s): session cookies captured in this run's reports no longer work.`);
  }
};
