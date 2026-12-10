// Estimate test data: the pricebook service the estimate test sells, who sells
// it, and what the estimate page says once it is sold and booked. Read from the
// automation tenant on 9 Dec 2026 (estimate #1001 on job #1035, booked into
// job #1036).
const { REVENUE_ACCOUNT, moneyLabel } = require('./billing');
const { serviceCall, localDate } = require('./jobs');
const { TENANT_TIME_ZONE } = require('./dispatch');

/**
 * The pricebook service the test puts on its estimate. Created by hand in the
 * automation tenant on 9 Dec 2026 for this test (README > Environments): a
 * static $95.00 price, Taxable, the tenant's default income account, active
 * in every business unit. Tests only pick it; they never change it.
 */
const PRICEBOOK_SERVICE = {
  code: 'AUTO-DIAG',
  name: 'AUTO Diagnostic Service',
  kind: 'service',
  quantity: 1,
  unitPrice: '95.00',
  unitPriceCents: 9500,
  taxable: true,
  glAccount: REVENUE_ACCOUNT,
};

/** The first name in the sell dialog's "Sold by" list (9 Dec 2026). Not a technician. */
const SOLD_BY = 'BruceMech Automation QA';

/** What the estimate page says, word for word (9 Dec 2026). */
const ESTIMATE_TEXT = {
  builtToast: 'Estimate built',
  soldToast: soldBy => `Estimate sold — credited to ${soldBy}`,
  /** The sell dialog's line under "Sold by". */
  sellSummary: (estimateName, cents) => `${estimateName} becomes Sold for ${moneyLabel(cents)}. Its items can then be booked into a new job.`,
  /** Book New Job's title while it is disabled because no line is ticked. */
  selectItemsToBook: 'Select the items to book',
  /** Book New Job's title once every line is booked. */
  everyItemBooked: 'Every item on this estimate has been booked',
  /** Unsell's title on a sold estimate with nothing booked. */
  unsellToOpen: 'Put this estimate back to Open',
  /** Unsell's title once a line is booked into a job. */
  unsellBlocked: jobNumber => `Booked into job #${jobNumber}. Remove the estimate's tasks from that job's invoice first.`,
  /** The start of the Call Booking banner that Book New Job opens. */
  bookingBanner: 'This job is being booked from a sold estimate',
};

/** An estimate name with the test's prefix: "AUTO <run> <key> Estimate 1". */
function estimateName(testData) {
  return testData.name('Estimate');
}

/**
 * The two jobs the test books, both with no technician and no booking
 * confirmation: the diagnostic call the estimate is built on (a week ahead),
 * and the job the sold line is booked into (two weeks ahead).
 */
function estimateJobs(testData) {
  return { diagnosticCall: serviceCall(testData), soldWork: serviceCall(testData, { daysAhead: 14 }) };
}

/**
 * Today's date in the tenant's time zone (America/Winnipeg), such as
 * "2026-12-09". The API dates a sale there: until 11:30 IST (10:30 in summer)
 * it is still the day before the browser's date.
 */
function tenantToday(now = new Date()) {
  return localDate(now, TENANT_TIME_ZONE);
}

/** "2026-12-09" → /^(?:12\/9\/2026|9\/12\/2026)$/: month first as an en-US browser shows it, day first as the en-IN test browser may. */
function numericDatePattern(date) {
  const [year, month, day] = date.split('-').map(Number);
  return new RegExp(`^(?:${month}/${day}/${year}|${day}/${month}/${year})$`);
}

module.exports = { PRICEBOOK_SERVICE, SOLD_BY, ESTIMATE_TEXT, estimateName, estimateJobs, tenantToday, numericDatePattern };
