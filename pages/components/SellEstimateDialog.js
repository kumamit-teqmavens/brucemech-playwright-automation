const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');

// "Who sold this estimate?", the dialog that the estimate page's Sold / Convert
// opens. Read from the automation tenant on 9 Dec 2026.
// - "Sold by *" is a <div role="button"> showing "Select employee". Its
//   <label for> can't name a div, so it is found by the id the label points to.
//   The list offers the tenant's employees, technicians marked "· Technician".
// - Apply stays disabled until someone is chosen. The line under the field
//   says what happens: "<estimate> becomes Sold for $95.00. Its items can then
//   be booked into a new job."
// - Apply sends POST /api/v1/estimates/<id>/sell with { soldByUserId }. Nothing
//   is emailed; the app adds an in-app notification (the bell).
class SellEstimateDialog {
  constructor(page, estimateId) {
    this.page = page;
    this.estimateId = estimateId;
    this.root = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Who sold this estimate?', exact: true }) });
  }

  get soldBySelect() {
    return this.root.locator('#estimate-sold-by');
  }

  /** The option list opens outside the dialog. */
  option(name) {
    return this.page.getByRole('option', { name, exact: true });
  }

  /** The line under the field that says what selling does. */
  get summary() {
    return this.root.getByText(/ becomes Sold for /);
  }

  get applyButton() {
    return this.root.getByRole('button', { name: 'Apply', exact: true });
  }

  /** Opens "Sold by" and picks an employee by their exact name. */
  async chooseSoldBy(name) {
    await this.soldBySelect.click();
    await expect(this.option(name), `"${name}" in the Sold by list. Check the tenant setup in README > Environments.`).toBeVisible();
    await this.option(name).click();
    await expect(this.soldBySelect).toContainText(name);
  }

  /**
   * Clicks Apply and returns the POST /api/v1/estimates/<id>/sell response.
   * The wait starts before the click.
   */
  async apply() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'POST' && new URL(response.url()).pathname === `${API.estimates}/${this.estimateId}/sell`,
        { timeout: TIMEOUTS.action },
      ),
      this.applyButton.click(),
    ]);
    return response;
  }
}

module.exports = { SellEstimateDialog };
