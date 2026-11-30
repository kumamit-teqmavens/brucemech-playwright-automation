const { expect, test } = require('@playwright/test');
const { TIMEOUTS } = require('../config/constants');

const pathOf = request => new URL(request.url()).pathname;
const isApi = request => pathOf(request).startsWith('/api/');
const describeRule = rule => `${rule.method} ${rule.path} → ${rule.status}`;

// Watches a page's API calls while a test runs:
// - failed calls (HTTP 400 or higher, or no response at all) and uncaught page errors;
// - calls still running, for waitForApiToSettle().
// Only the method, path and status are kept: no headers, bodies, query strings or tokens.
class PageMonitor {
  constructor(page) {
    this.apiFailures = [];
    this.expectedFailures = [];
    this.pageErrors = [];
    this.rules = [];
    this.running = new Set();
    this.quietSince = Date.now();

    page.on('request', request => {
      // A full page load (page.goto, reload, a plain link) ends the previous
      // page's calls, and Playwright then reports neither a finish nor a
      // failure for the ones it cut off (seen 27 Nov 2026), so they would
      // count as running forever. Forget them when the main frame starts
      // loading a new document. In-app route changes don't load a document.
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) this.forgetRunning();
      if (!isApi(request)) return;
      this.running.add(request);
      this.quietSince = null;
    });
    page.on('requestfinished', request => this.finished(request));
    page.on('requestfailed', request => {
      this.finished(request);
      const error = request.failure()?.errorText ?? 'no response';
      // The app cancels calls it no longer needs, and leaving a page cancels the rest.
      if (isApi(request) && !error.includes('ERR_ABORTED')) this.recordFailure(request.method(), pathOf(request), error);
    });
    page.on('response', response => {
      const request = response.request();
      if (isApi(request) && response.status() >= 400) this.recordFailure(request.method(), pathOf(request), response.status());
    });
    page.on('pageerror', error => this.pageErrors.push(error.message));
  }

  /**
   * Declares API failures this test expects, for example from a feature the
   * devs haven't finished (see config/knownApiFailures.js). Each rule needs
   * the method, the path (exact string or RegExp), the exact status and a
   * reason. A matching call is noted on the test instead of failing it; any
   * other failure still fails, including another status on the same path.
   */
  expectApiFailures(rules) {
    for (const rule of rules) {
      if (!rule.method || !rule.path || !Number.isInteger(rule.status) || !rule.reason) {
        throw new Error(`An expected API failure needs method, path, status and reason: ${describeRule(rule)}`);
      }
      this.rules.push({ ...rule, method: rule.method.toUpperCase(), seen: false });
    }
  }

  /**
   * Waits until no API call has been running for a short while (0.5 s by
   * default). Fails after `timeout`, naming the calls still running.
   * Next.js keeps pre-loading other pages in the background, so the network
   * as a whole goes idle much later than the page's own data calls.
   */
  async waitForApiToSettle({ quietFor = TIMEOUTS.apiQuietWindow, timeout = TIMEOUTS.apiSettle } = {}) {
    await test.step(
      "wait for the page's API calls to finish",
      async () => {
        const deadline = Date.now() + timeout;
        while (this.quietSince === null || Date.now() - this.quietSince < quietFor) {
          if (Date.now() > deadline) {
            const running = [...this.running].map(request => `${request.method()} ${pathOf(request)}`);
            throw new Error(`API calls were still running after ${timeout / 1000} s: ${running.join(', ') || 'new calls kept starting'}`);
          }
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      },
      { box: true },
    );
  }

  expectHealthy() {
    expect(this.apiFailures, 'API calls that failed').toEqual([]);
    expect(this.pageErrors, 'Uncaught errors in the page').toEqual([]);
  }

  async attachTo(testInfo) {
    for (const call of this.expectedFailures) testInfo.annotations.push({ type: 'expected-api-failure', description: call });
    if (testInfo.status === 'passed') {
      for (const rule of this.rules.filter(r => !r.seen)) {
        testInfo.annotations.push({
          type: 'expected-api-failure-not-seen',
          description: `${describeRule(rule)} (${rule.reason}) did not happen. If it is fixed, remove it from config/knownApiFailures.js.`,
        });
      }
    }
    if (!this.apiFailures.length && !this.pageErrors.length && !this.expectedFailures.length) return;
    await testInfo.attach('page-monitor.json', {
      body: JSON.stringify(
        { apiFailures: this.apiFailures, expectedApiFailures: this.expectedFailures, pageErrors: this.pageErrors },
        null,
        2,
      ),
      contentType: 'application/json',
    });
  }

  finished(request) {
    if (this.running.delete(request) && this.running.size === 0) this.quietSince = Date.now();
  }

  forgetRunning() {
    if (!this.running.size) return;
    this.running.clear();
    this.quietSince = Date.now();
  }

  recordFailure(method, path, status) {
    const call = `${method} ${path} → ${status}`;
    const rule = this.rules.find(
      r => r.method === method && r.status === status && (r.path instanceof RegExp ? r.path.test(path) : r.path === path),
    );
    if (!rule) return this.apiFailures.push(call);
    rule.seen = true;
    this.expectedFailures.push(`${call} (expected: ${rule.reason})`);
  }
}

module.exports = { PageMonitor };
