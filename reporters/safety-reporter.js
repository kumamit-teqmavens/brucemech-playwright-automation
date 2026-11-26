// The run's safety check. Listed last in playwright.config.js, so it runs after
// the other reporters have written their files and after the sessions were
// rotated (auth/rotate-sessions.js).
// 1. Scans the run output for logins and session tokens (utils/artifactScanner.js).
// 2. Lists role sign-ins that failed in setup. Those roles' tests were skipped
//    so the other roles could still run.
// The run is marked failed if a password or a working session cookie was
// found, or if a sign-in failed. Access tokens that are still valid only give
// a warning: every failed test's trace holds one for up to 10 minutes. Only
// counts and file names are printed.
const path = require('path');
const env = require('../config/env');
const { scanArtifacts, formatScan, isBlocking, isSafeToShare } = require('../utils/artifactScanner');

class SafetyReporter {
  /** @param {{ folders?: string[] }} options folders to scan, relative to the project (default: reports) */
  constructor({ folders = ['reports'] } = {}) {
    this.folders = folders.map(folder => path.resolve(env.root, folder));
    this.signInFailures = [];
  }

  printsToStdio() {
    return false;
  }

  onTestEnd(test, result) {
    for (const annotation of [...(result.annotations ?? []), ...test.annotations]) {
      if (annotation.type === 'sign-in-failed' && !this.signInFailures.includes(annotation.description)) {
        this.signInFailures.push(annotation.description);
      }
    }
  }

  async onEnd(result) {
    const summary = scanArtifacts(this.folders);
    const lines = ['', 'Safety check', ...formatScan(summary).split('\n').map(line => `  ${line}`)];
    for (const failure of this.signInFailures) lines.push(`  SIGN-IN FAILED: ${failure}`);
    const failed = isBlocking(summary) || this.signInFailures.length > 0;
    const shareNote = isSafeToShare(summary) ? '' : '. The reports are NOT safe to share yet (see Access tokens)';
    lines.push(`  Safety check ${failed ? 'FAILED: the run is marked as failed' : 'passed'}${shareNote}`, '');
    console.log(lines.join('\n'));
    if (failed && result.status === 'passed') return { status: 'failed' };
    return undefined;
  }
}

module.exports = SafetyReporter;
