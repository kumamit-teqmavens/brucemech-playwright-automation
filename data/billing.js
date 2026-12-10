// Bill-and-collect test data: the typed service line the billing test adds to
// its job's invoice, and the cash payment that settles it. The API counts money
// in cents; the screens show dollars.
const { localDate } = require('./jobs');

/**
 * The tenant's default income account (Settings > Accounting > General Ledger
 * Accounts), as the Add a Service panel lists it. A typed line needs one.
 */
const REVENUE_ACCOUNT = '4000 - Revenue - Income - Income';

/**
 * A service typed in by hand ("This service is not in the pricebook — type
 * it"), so the test needs no pricebook item: one at $150.00, not taxable. The
 * tenant has no tax zone, and invoice tax was 100 times the rate on 1 Dec 2026,
 * so the test leaves tax out.
 */
function typedServiceLine(testData) {
  return {
    name: testData.name('Service'),
    quantity: '1',
    unitPrice: '150.00',
    unitPriceCents: 15000,
    taxable: false,
    glAccount: REVENUE_ACCOUNT,
  };
}

/**
 * A cash payment of `amountCents`, paid today in the browser's time zone, with
 * a memo carrying the test's prefix. Cash only: the dialog's first payment type
 * emails a GoodLeap payment link, and card, ACH and refund types are left out.
 */
function cashPayment(testData, amountCents) {
  return {
    type: 'Cash',
    amount: dollars(amountCents),
    amountCents,
    paidOn: localDate(new Date()),
    memo: testData.name('Payment'),
  };
}

/** 15000 → "150.00", as the payment dialog's Amount box takes it. */
function dollars(cents) {
  return (cents / 100).toFixed(2);
}

/** 15000 → "$150.00", as the screens show money. */
function moneyLabel(cents) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

module.exports = { REVENUE_ACCOUNT, typedServiceLine, cashPayment, moneyLabel };
