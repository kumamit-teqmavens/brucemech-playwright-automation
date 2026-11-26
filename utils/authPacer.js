// Keeps this project's sign-in and session-refresh calls under the QA
// server's limit.
//
// - The server answers HTTP 429 "Too many attempts. Try again in N seconds"
//   when there are too many of these calls: about 20 in a rolling minute on
//   25 Nov 2026. Whether the limit is per user or per network address isn't
//   known yet, so other people on the same network may share it.
// - Every test that opens the app makes one refresh call; a sign-in makes two.
// - The app treats a 429 on refresh as signed out, so the test fails.
//
// Every worker and the main process book their calls in one small log file
// in .auth/ (git-ignored), so the budget (BM_AUTH_CALLS_PER_MINUTE, default
// 12) also holds across parallel workers and back-to-back runs.
const fs = require('fs');
const path = require('path');
const env = require('../config/env');

const WINDOW_MS = 60_000;
const AUTH_CALL = /^\/api\/v1\/auth\/(login|refresh)$/;
const LOG_FILE = path.join(env.authDir, `auth-calls.${env.envName}.json`);
const LOCK_FILE = `${LOG_FILE}.lock`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Waits until `count` more calls fit in the last minute's budget, then books
 * them. Returns the milliseconds it waited.
 */
async function bookAuthCalls(count = 1) {
  const started = Date.now();
  for (;;) {
    const wait = await withLock(() => {
      const now = Date.now();
      const recent = readLog(now);
      const limit = env.authCallsPerMinute;
      if (recent.length === 0 || recent.length + count <= limit) {
        writeLog([...recent, ...Array(count).fill(now)]);
        return 0;
      }
      // Until enough of the booked calls have left the one-minute window.
      return recent[Math.min(recent.length + count - limit, recent.length) - 1] + WINDOW_MS - now;
    });
    if (wait <= 0) return Date.now() - started;
    await sleep(Math.min(wait, 5_000) + 50);
  }
}

/** Books, without waiting, every auth call a browser context makes beyond the `prepaid` ones. */
function countAuthCalls(context, prepaid) {
  let seen = 0;
  context.on('request', request => {
    if (!AUTH_CALL.test(new URL(request.url()).pathname)) return;
    seen += 1;
    if (seen > prepaid) withLock(() => writeLog([...readLog(Date.now()), Date.now()])).catch(() => {});
  });
}

async function withLock(fn) {
  fs.mkdirSync(env.authDir, { recursive: true });
  const deadline = Date.now() + 15_000;
  let fd;
  while (fd === undefined) {
    try {
      fd = fs.openSync(LOCK_FILE, 'wx');
    } catch (error) {
      if (error.code !== 'EEXIST' && error.code !== 'EPERM') throw error;
      removeStaleLock();
      if (Date.now() > deadline) throw new Error(`Could not lock ${path.basename(LOCK_FILE)} in .auth/`);
      await sleep(20);
    }
  }
  try {
    return fn();
  } finally {
    fs.closeSync(fd);
    fs.rmSync(LOCK_FILE, { force: true });
  }
}

/** A lock left behind by a stopped process is removed after 10 s. */
function removeStaleLock() {
  try {
    if (Date.now() - fs.statSync(LOCK_FILE).mtimeMs > 10_000) fs.rmSync(LOCK_FILE, { force: true });
  } catch {
    // Already gone.
  }
}

function readLog(now) {
  try {
    return JSON.parse(fs.readFileSync(LOG_FILE, 'utf8')).filter(time => now - time < WINDOW_MS);
  } catch {
    return [];
  }
}

function writeLog(times) {
  fs.writeFileSync(LOG_FILE, JSON.stringify(times));
}

module.exports = { bookAuthCalls, countAuthCalls };
