const { expect } = require('@playwright/test');
const { TIMEOUTS } = require('../config/constants');

// Behaviour shared by every Brucemech screen. Locators use roles and labels:
// the app has no data-testid attributes yet.
class BasePage {
  constructor(page) {
    this.page = page;
  }

  /** Path of this screen, relative to the tenant URL. Screens override it. */
  get path() {
    return '/';
  }

  /** The app's crash screen. */
  get errorScreen() {
    return this.page.getByText('Something went wrong');
  }

  /** Top loading bar (nprogress), shown while a route loads. */
  get progressBar() {
    return this.page.locator('#nprogress');
  }

  /**
   * What a screen shows once it has rendered (see MODULES[].ready in
   * config/constants.js): its level-1 heading (`heading: true` for any),
   * a text inside <main>, or a button.
   */
  readyMarker({ heading, text, button }) {
    if (heading === true) return this.page.getByRole('heading', { level: 1 }).first();
    if (heading) return this.page.getByRole('heading', { level: 1, name: heading, exact: typeof heading === 'string' });
    if (text) return this.page.getByRole('main').getByText(text).first();
    if (button) return this.page.getByRole('button', { name: button, exact: true });
    throw new Error('readyMarker needs a heading, text or button.');
  }

  async open(path = this.path) {
    await this.page.goto(path);
    await this.waitForReady();
  }

  async waitForReady() {
    await this.page.waitForLoadState('domcontentloaded');
    await expect(this.progressBar).toHaveCount(0, { timeout: TIMEOUTS.pageReady });
  }

  async expectNoErrorScreen() {
    await expect(this.errorScreen).toHaveCount(0);
  }
}

module.exports = { BasePage };
