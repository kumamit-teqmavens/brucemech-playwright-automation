const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The Add a Service panel of an estimate, opened by "Service" in the Estimate
// items card. Read from the automation tenant on 9 Dec 2026. Unlike the job
// invoice's panel (AddServicePanel), it only offers pricebook services.
// - "Find a service *" searches the pricebook as you type:
//   GET /api/v1/invoices/item-search?q=<text>&kind=service. Each result is a
//   button such as "AUTO Diagnostic Service AUTO-DIAG $95.00".
// - Picking one fills Name, Quantity (1), Unit Price and Taxable from the
//   pricebook item; the General Ledger Account is the item's ("From the
//   pricebook item").
// - Save stays disabled until a service is picked. It sends
//   POST /api/v1/estimates/<id>/items with the pricebook item's id, the
//   quantity as a string and the unit price in cents.
// - The fields are found by the ids their labels point to.
class EstimateServicePanel {
  constructor(page, estimateId) {
    this.page = page;
    this.estimateId = estimateId;
    // The panel's title is plain text, not a heading; the line under it is "Estimate #<number>".
    this.root = page
      .getByRole('dialog')
      .filter({ has: page.getByText('Add a Service', { exact: true }) })
      .filter({ has: page.getByText(/^Estimate #\d+$/) });
  }

  get searchInput() {
    return this.root.locator('#est-item-search');
  }

  /** A search result, by the service's name and code. Its name ends with the price. */
  result(name, code) {
    return this.root.getByRole('button', { name: new RegExp(`^${escapeRegExp(`${name} ${code}`)}\\b`) });
  }

  get nameInput() {
    return this.root.locator('#est-item-name');
  }

  get quantityInput() {
    return this.root.locator('#est-item-qty');
  }

  get unitPriceInput() {
    return this.root.locator('#est-item-price');
  }

  get taxableCheckbox() {
    return this.root.getByRole('checkbox', { name: 'Taxable', exact: true });
  }

  get addOnCheckbox() {
    return this.root.getByRole('checkbox', { name: 'This is an add-on service', exact: true });
  }

  get saveButton() {
    return this.root.getByRole('button', { name: 'Save', exact: true });
  }

  /**
   * Types a code into the search and returns that search's
   * GET /api/v1/invoices/item-search?q=<code>&kind=service response. The wait
   * starts before typing.
   */
  async search(code) {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response => {
          const url = new URL(response.url());
          return (
            response.request().method() === 'GET' &&
            url.pathname === API.itemSearch &&
            url.searchParams.get('q') === code &&
            url.searchParams.get('kind') === 'service'
          );
        },
        { timeout: TIMEOUTS.action },
      ),
      this.searchInput.fill(code),
    ]);
    return response;
  }

  /** Picks a search result, which fills in the line from the pricebook item. */
  async pick({ name, code }) {
    const result = this.result(name, code);
    await expect(result, `"${name}" (${code}) in the pricebook search. Check the tenant setup in README > Environments.`).toBeVisible();
    await result.click();
    await expect(this.nameInput).toHaveValue(name);
  }

  /**
   * Clicks Save and returns the POST /api/v1/estimates/<id>/items response.
   * The wait starts before the click.
   */
  async save() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === `${API.estimates}/${this.estimateId}/items`,
        { timeout: TIMEOUTS.action },
      ),
      this.saveButton.click(),
    ]);
    return response;
  }
}

module.exports = { EstimateServicePanel };
