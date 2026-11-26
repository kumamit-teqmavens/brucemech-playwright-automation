const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { AppShell } = require('./components/AppShell');
const { TIMEOUTS } = require('../config/constants');
const env = require('../config/env');

/** 'off', 'on', 'retain-on-failure'…; trace, video and screenshot also accept { mode }. */
const modeOf = option => (typeof option === 'string' ? option : option?.mode) ?? 'off';

class LoginPage extends BasePage {
  /**
   * @param {import('@playwright/test').Page} page
   * @param {{ recording?: { trace: any, video: any, screenshot: any } }} [options]
   *   The test's recording settings. signInAs() needs them and types a real
   *   login only when all three are off. The loginPage fixture passes them.
   */
  constructor(page, { recording } = {}) {
    super(page);
    this.recording = recording;
  }

  get path() {
    return '/login';
  }

  get signInHeading() {
    return this.page.getByRole('heading', { name: 'Sign in to Bruce Ops' });
  }

  get usernameInput() {
    return this.page.getByRole('textbox', { name: 'Username' });
  }

  get passwordInput() {
    return this.page.getByLabel('Password', { exact: true });
  }

  get signInButton() {
    return this.page.getByRole('button', { name: 'Sign in' });
  }

  /** The page also has an empty route-announcer alert, so only alerts with text count. */
  get errorAlert() {
    return this.page.getByRole('alert').filter({ hasText: /\S/ });
  }

  /**
   * Signs in with a role's real login from .env.<env>.
   * - Refuses while trace, video or screenshots are recorded, so the login
   *   can't end up in a report. Turn them off at the top of the test file.
   * - Switches off Playwright's text snapshot of the page for failed tests
   *   (error-context.md), which includes the value of every input, passwords
   *   too. It affects only this worker process; files that type real logins
   *   run in their own workers because they turn recording off.
   */
  async signInAs(role) {
    this.assertNotRecording();
    process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';
    await this.signIn(env.credentials(role));
  }

  /** Types the given username and password and clicks Sign in. Use made-up values only; real logins go through signInAs(). */
  async signIn({ username, password }) {
    await this.fillWithoutReporting(this.usernameInput, username);
    await this.fillWithoutReporting(this.passwordInput, password);
    await this.signInButton.click();
  }

  assertNotRecording() {
    if (!this.recording) {
      throw new Error('LoginPage needs the recording settings to type a real login. Use the loginPage fixture, or pass { recording }.');
    }
    const on = Object.entries(this.recording)
      .filter(([, option]) => modeOf(option) !== 'off')
      .map(([name, option]) => `${name}: ${modeOf(option)}`);
    if (on.length) {
      throw new Error(
        `Refusing to type a real login while recording is on (${on.join(', ')}). ` +
          "Add test.use({ trace: 'off', video: 'off', screenshot: 'off' }) at the top of the test file.",
      );
    }
  }

  /**
   * locator.fill() puts the typed value in the report's step title, which
   * would leak logins into reports/html. This sets the value the way React
   * expects (native setter + input event) inside the page instead.
   */
  async fillWithoutReporting(input, value) {
    await input.click();
    await input.evaluate((element, text) => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setValue.call(element, text);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
    await expect(input).not.toHaveValue('');
  }

  /**
   * Empties every input on the page. Nothing is passed in, so no value is
   * recorded anywhere. Used when a sign-in fails, before Playwright captures
   * the failure. Never throws.
   */
  async clearTypedValues() {
    await this.page
      .evaluate(() => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        for (const input of document.querySelectorAll('input')) {
          if (!input.value || ['checkbox', 'radio', 'file', 'submit', 'button'].includes(input.type)) continue;
          setValue.call(input, '');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      })
      .catch(() => {});
  }

  /**
   * Waits for the app's main navigation. If it never shows, the typed values
   * are cleared and the error names the URL, alerts and headings (never the
   * typed values), so a second-step verification screen is easy to recognise.
   */
  async expectSignedIn() {
    try {
      await expect(new AppShell(this.page).navigation).toBeVisible({ timeout: TIMEOUTS.signIn });
    } catch {
      const alerts = await this.errorAlert.allInnerTexts().catch(() => []);
      const headings = await this.page.getByRole('heading').allInnerTexts().catch(() => []);
      await this.clearTypedValues();
      const list = texts => texts.map(text => text.trim().replace(/\.$/, '')).join(' | ') || 'none';
      throw new Error(
        `Sign-in did not reach the app. URL: ${new URL(this.page.url()).pathname}. ` +
          `Alerts: ${list(alerts)}. Headings: ${list(headings)}. ` +
          'If this is a second-step verification screen, see README > Authentication.',
      );
    }
  }
}

module.exports = { LoginPage };
