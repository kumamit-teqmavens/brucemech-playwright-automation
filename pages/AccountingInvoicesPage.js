const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { API, TIMEOUTS } = require('../config/constants');

// Accounting > Invoices (/accounting/invoices). Read from the automation
// tenant on 3 Dec 2026. A job's invoice is listed once the job is completed.
// - The list comes from GET /api/v1/accounting/invoice-register: money in
//   cents, and statuses such as paidStatus "paid".
// - Typing in "Search Invoice #" searches again with ?q=<number>; no Enter is
//   needed.
// - Each row starts with a checkbox named "Select invoice <number>", and the
//   cells line up with the column headers.
class AccountingInvoicesPage extends BasePage {
  get path() {
    return '/accounting/invoices';
  }

  /** Loads the page and returns its first GET /api/v1/accounting/invoice-register response. */
  async open() {
    const [response] = await Promise.all([this.waitForRegister(), super.open()]);
    await expect(this.heading).toBeVisible();
    return response;
  }

  get heading() {
    return this.page.getByRole('main').getByRole('heading', { name: 'Invoices', exact: true });
  }

  get searchInput() {
    return this.page.getByRole('main').getByPlaceholder('Search Invoice #');
  }

  /** Searches by invoice number and returns that search's GET /api/v1/accounting/invoice-register response. */
  async search(invoiceNumber) {
    const [response] = await Promise.all([this.waitForRegister(String(invoiceNumber)), this.searchInput.fill(String(invoiceNumber))]);
    return response;
  }

  /** The register request, with ?q=<query> when `query` is given. */
  waitForRegister(query) {
    return this.page.waitForResponse(
      response => {
        const url = new URL(response.url());
        return (
          response.request().method() === 'GET' &&
          url.pathname === API.invoiceRegister &&
          (query === undefined || url.searchParams.get('q') === query)
        );
      },
      { timeout: TIMEOUTS.navigation },
    );
  }

  row(invoiceNumber) {
    return this.page
      .getByRole('main')
      .getByRole('row')
      .filter({ has: this.page.getByRole('checkbox', { name: `Select invoice ${invoiceNumber}`, exact: true }) });
  }

  /** A cell of an invoice's row, by its column header: "Invoice Balance", "Paid Status" … */
  async cell(invoiceNumber, column) {
    const headers = await this.page.getByRole('main').getByRole('columnheader').allInnerTexts();
    const index = headers.findIndex(text => text.trim().toUpperCase() === column.toUpperCase());
    expect(index, `"${column}" column on ${this.path} (columns: ${headers.join(', ')})`).toBeGreaterThanOrEqual(0);
    return this.row(invoiceNumber).getByRole('cell').nth(index);
  }
}

module.exports = { AccountingInvoicesPage };
