const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');

// The Add a Service panel, opened by "Add a service" on a job's Invoice tab.
// Read from the automation tenant on 3 Dec 2026.
// - "This service is not in the pricebook — type it" swaps the pricebook search
//   for a typed line: Name *, Description, Quantity * (1), Unit Price, Taxable,
//   "This is an add-on service", Sold Hours, General Ledger Account *, Business
//   Unit (the job's), Project Label and Equipment.
// - Save stays disabled until the required fields are filled. It sends
//   POST /api/v1/invoices/<invoice id>/items with the unit price in cents; the
//   response is the whole invoice, with its new totals.
class AddServicePanel {
  constructor(page, invoiceId) {
    this.page = page;
    this.invoiceId = invoiceId;
    // The panel's title is plain text, not a heading.
    this.root = page.getByRole('dialog').filter({ has: page.getByText('Add a Service', { exact: true }) });
  }

  get typeItCheckbox() {
    return this.root.getByRole('checkbox', { name: /^This service is not in the pricebook/ });
  }

  get nameInput() {
    return this.root.getByRole('textbox', { name: /^Name\b/ });
  }

  get quantityInput() {
    return this.root.getByRole('textbox', { name: /^Quantity\b/ });
  }

  get unitPriceInput() {
    return this.root.getByRole('textbox', { name: /^Unit Price\b/ });
  }

  get taxableCheckbox() {
    return this.root.getByRole('checkbox', { name: 'Taxable', exact: true });
  }

  /**
   * A <div role="button"> that shows the account chosen. Its <label for> can't
   * name a div, so it is found by the id the label points to.
   */
  get glAccountSelect() {
    return this.root.locator('#add-item-gl');
  }

  /** The option lists open outside the panel. */
  option(name) {
    return this.page.getByRole('option', { name, exact: true });
  }

  get saveButton() {
    return this.root.getByRole('button', { name: 'Save', exact: true });
  }

  /** Fills in a typed service line: name, quantity, unit price, Taxable and the GL account. */
  async fillTypedService({ name, quantity, unitPrice, taxable, glAccount }) {
    await this.typeItCheckbox.check();
    await this.nameInput.fill(name);
    await this.quantityInput.fill(quantity);
    await this.unitPriceInput.fill(unitPrice);
    await this.taxableCheckbox.setChecked(taxable);
    await this.glAccountSelect.click();
    await expect(this.option(glAccount), `"${glAccount}" in the list. Check the tenant setup in README > Environments.`).toBeVisible();
    await this.option(glAccount).click();
    await expect(this.glAccountSelect).toContainText(glAccount);
    await expect(this.saveButton).toBeEnabled();
  }

  /**
   * Clicks Save and returns the POST /api/v1/invoices/<id>/items response. The
   * wait starts before the click.
   */
  async save() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === `${API.invoices}/${this.invoiceId}/items`,
        { timeout: TIMEOUTS.action },
      ),
      this.saveButton.click(),
    ]);
    return response;
  }
}

module.exports = { AddServicePanel };
