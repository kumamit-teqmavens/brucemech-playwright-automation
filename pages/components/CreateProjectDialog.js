const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');
const { PROJECT_TEXT } = require('../../data/projects');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The customer page's Create Project (a dialog). Read from the automation
// tenant on 15 Dec 2026 (customer #1108).
// - It asks "Are you sure you want to create a project?" and lists the
//   customer's service locations under "Select Location:" as radio buttons.
//   With one location, it is already chosen.
// - Next creates the project at once (POST /api/v1/customers/<id>/projects
//   with the location's id) and opens it. Cancel and Close send nothing.
class CreateProjectDialog {
  constructor(page, customerId) {
    this.page = page;
    this.customerId = customerId;
    this.root = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: PROJECT_TEXT.createQuestion, exact: true }) });
  }

  /**
   * A service location's radio button. Its label is the location's name, then
   * its address: "<name> 100 AUTO Test Street, Spring, TX, 77373".
   */
  locationRadio(locationName) {
    return this.root.getByRole('radio', { name: new RegExp(`^${escapeRegExp(locationName)}`) });
  }

  get nextButton() {
    return this.root.getByRole('button', { name: 'Next', exact: true });
  }

  /**
   * Clicks Next and returns the POST /api/v1/customers/<id>/projects
   * response. The wait starts before the click.
   */
  async create() {
    await expect(this.nextButton).toBeEnabled();
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'POST' && new URL(response.url()).pathname === `${API.customers}/${this.customerId}/projects`,
        { timeout: TIMEOUTS.action },
      ),
      this.nextButton.click(),
    ]);
    return response;
  }
}

module.exports = { CreateProjectDialog };
