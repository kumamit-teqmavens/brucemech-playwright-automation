const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');

// The payment dialog ("Payment for invoice #<n>"), opened by Invoice Actions >
// Add a payment on a completed job, or by Accounting > Invoices > Collect
// Payment > Record payment. Read from the automation tenant on 3 Dec 2026.
// - Amount * starts at the balance owed, Paid On * at today; Type * starts
//   empty. Opening the dialog loads GET /api/v1/accounting/payment-options.
// - It records a payment that was already received; it doesn't charge a card
//   or bank account. But the Type list starts with "Email payment link
//   (GoodLeap)", which emails the customer, so tests pick "Cash" by its exact
//   name.
// - "Save payment" sends POST /api/v1/accounting/payments. Tests never use
//   "Save & Add to Batch", which also puts the payment in an accounting batch.
class PaymentDialog {
  constructor(page) {
    this.page = page;
    this.root = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /^Payment for invoice #/ }) });
  }

  /** Dollars and cents: fill() takes "150.00". */
  get amountInput() {
    return this.root.getByRole('textbox', { name: /^Amount\b/ });
  }

  /** A <div role="button"> named by its aria-label. It shows the type chosen. */
  get typeSelect() {
    return this.root.getByRole('button', { name: 'Payment type', exact: true });
  }

  /** The option list opens outside the dialog. */
  option(name) {
    return this.page.getByRole('option', { name, exact: true });
  }

  /** A date input: fill() takes "2026-12-03". */
  get paidOnInput() {
    return this.root.getByLabel(/^Paid On\b/);
  }

  get memoInput() {
    return this.root.getByRole('textbox', { name: 'Memo', exact: true });
  }

  /** Shown when the amount equals the balance owed. */
  get paysInFullMessage() {
    return this.root.getByText('This pays the invoice in full.', { exact: true });
  }

  get savePaymentButton() {
    return this.root.getByRole('button', { name: 'Save payment', exact: true });
  }

  /** Opens the Type list and picks a type by its exact name. */
  async chooseType(name) {
    await this.typeSelect.click();
    await this.option(name).click();
    await expect(this.typeSelect).toContainText(name);
  }

  /**
   * Clicks Save payment and returns the POST /api/v1/accounting/payments
   * response. The wait starts before the click.
   */
  async savePayment() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response => response.request().method() === 'POST' && new URL(response.url()).pathname === API.payments,
        { timeout: TIMEOUTS.action },
      ),
      this.savePaymentButton.click(),
    ]);
    return response;
  }
}

module.exports = { PaymentDialog };
