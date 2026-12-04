const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { API, TIMEOUTS } = require('../config/constants');

// Accounting > Customer Payments (/accounting/customer-payments). Read from the
// automation tenant on 3 Dec 2026.
// - The list comes from GET /api/v1/accounting/payment-register: money in
//   cents, paymentType "Cash", memo, paidOn …
// - The search box searches by the type chosen in the list beside it (Payment
//   ID by default) and sends ?q=<number>&searchBy=paymentId as you type. Its
//   placeholder reads "Select Search Type" whatever the type (4 Dec 2026), so
//   the box is found as the page's only search box instead.
// - Each row starts with a checkbox named "Select payment <number>", and the
//   cells line up with the column headers.
// - A payment's Actions menu offers Unapply and Delete Payment: tests never use
//   them, and keep their payments.
class CustomerPaymentsPage extends BasePage {
  get path() {
    return '/accounting/customer-payments';
  }

  /** Loads the page and returns its first GET /api/v1/accounting/payment-register response. */
  async open() {
    const [response] = await Promise.all([this.waitForRegister(), super.open()]);
    await expect(this.heading).toBeVisible();
    return response;
  }

  get heading() {
    return this.page.getByRole('main').getByRole('heading', { name: 'Customer Payments', exact: true });
  }

  /** An <input type="search"> with no label: the page's only search box. */
  get searchInput() {
    return this.page.getByRole('main').getByRole('searchbox');
  }

  /** Searches by payment number and returns that search's GET /api/v1/accounting/payment-register response. */
  async search(paymentNumber) {
    const [response] = await Promise.all([this.waitForRegister(String(paymentNumber)), this.searchInput.fill(String(paymentNumber))]);
    return response;
  }

  /** The register request, with ?q=<query> when `query` is given. */
  waitForRegister(query) {
    return this.page.waitForResponse(
      response => {
        const url = new URL(response.url());
        return (
          response.request().method() === 'GET' &&
          url.pathname === API.paymentRegister &&
          (query === undefined || url.searchParams.get('q') === query)
        );
      },
      { timeout: TIMEOUTS.navigation },
    );
  }

  row(paymentNumber) {
    return this.page
      .getByRole('main')
      .getByRole('row')
      .filter({ has: this.page.getByRole('checkbox', { name: `Select payment ${paymentNumber}`, exact: true }) });
  }

  /** A cell of a payment's row, by its column header: "Payment Amount", "Memo" … */
  async cell(paymentNumber, column) {
    const headers = await this.page.getByRole('main').getByRole('columnheader').allInnerTexts();
    const index = headers.findIndex(text => text.trim().toUpperCase() === column.toUpperCase());
    expect(index, `"${column}" column on ${this.path} (columns: ${headers.join(', ')})`).toBeGreaterThanOrEqual(0);
    return this.row(paymentNumber).getByRole('cell').nth(index);
  }
}

module.exports = { CustomerPaymentsPage };
