// Scenario 8: sell an estimate and book the sold work. The test creates its own
// customer (Scenario 1's flow, with Job Notifications off on both contacts),
// books a diagnostic call for it (Scenario 2's flow: no technician, no booking
// confirmation) and turns the job's notifications off. Then:
// - Invoice Actions > Add an estimate builds an estimate on the job, and the
//   estimate gets the pricebook service AUTO-DIAG ($95.00, data/estimates.js);
// - Follow Up > Unsold Estimates lists the estimate's opportunity;
// - Sold / Convert sells it, Sold by BruceMech Automation QA, dated in the
//   tenant's time zone; the opportunity is won;
// - Follow Up > Sold Estimates lists the sale, waiting to be booked;
// - the sold line is ticked and booked into a new job with Book New Job (Call
//   Booking again: no technician, no booking confirmation), and that job's
//   notifications are turned off;
// - the new job's invoice holds the sold line as it was on the estimate; the
//   estimate and both jobs point at each other; Unsell and Book New Job are
//   disabled and say why; the sale has left Sold Estimates.
// Explored by hand on 9 Dec 2026 on the automation tenant (customer #1097,
// jobs #1035 and #1036, estimate and opportunity #1001).
//
// Every run keeps in the tenant a customer, the diagnostic job (Scheduled a
// week ahead), a sold estimate with its won opportunity, and the booked job
// (Scheduled two weeks ahead) with the $95.00 line on its invoice. They are
// noted as "created-customer", "created-job" (twice) and "created-estimate".
// Booking also creates a project holding both jobs; the test doesn't check it.
//
// Nothing is sent: the tenant's Customer and Technician Notifications are all
// off (README > Environments), both contacts and both jobs have Job
// Notifications off, no technician is assigned and no booking confirmation is
// sent. The test never uses Email this estimate, Print, Apply for Financing,
// Unsell, Dismiss or the estimate's Actions menu. The app still adds an in-app
// notification (the bell) for the sale; the test doesn't check it.
//
// Not covered: Select Existing Job, booking only some of the lines, unselling,
// Perform work now/later, templates, the project and its job totals,
// equipment, materials and tax.
const { test, expect } = require('../../fixtures');
const { BasePage } = require('../../pages/BasePage');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { JobPage } = require('../../pages/JobPage');
const { EstimatePage, BuildEstimateDialog } = require('../../pages/EstimatePage');
const { residentialCustomer } = require('../../data/customers');
const { dateLabel } = require('../../data/jobs');
const { moneyLabel } = require('../../data/billing');
const { TENANT_TIME_ZONE } = require('../../data/dispatch');
const {
  PRICEBOOK_SERVICE,
  SOLD_BY,
  ESTIMATE_TEXT,
  estimateName,
  estimateJobs,
  tenantToday,
  numericDatePattern,
} = require('../../data/estimates');
const { API, TIMEOUTS } = require('../../config/constants');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Each contact's kind and Job Notifications flag (doNotContact), by kind. */
const notificationFlags = contacts =>
  contacts.map(({ kind, doNotContact }) => ({ kind, doNotContact })).sort((a, b) => a.kind.localeCompare(b.kind));

/** Both contacts (mobile phone and email) saved with Job Notifications off. */
const NOTIFICATIONS_OFF = [
  { kind: 'email', doNotContact: true },
  { kind: 'mobile', doNotContact: true },
];

/**
 * The two Follow Up lists. Each loads its rows with one GET for a date range
 * (?from=&to=, two weeks either side of today); Unsold Estimates also sends
 * ?stage=open. Read on 9 Dec 2026.
 */
const FOLLOW_UP = {
  unsold: { path: '/follow-up/unsold-estimates', heading: /^Unsold Estimates\b/, api: API.followUpOpportunities, params: { stage: 'open' } },
  sold: { path: '/follow-up/sold-estimates', heading: /^Sold Estimates\b/, api: API.followUpSoldEstimates, params: {} },
};

/** Opens a Follow Up list and returns the GET response its rows come from. The wait starts before the page loads. */
async function openFollowUpList(page, list) {
  const listPage = new BasePage(page);
  const [response] = await Promise.all([
    page.waitForResponse(
      response => {
        const url = new URL(response.url());
        return (
          response.request().method() === 'GET' &&
          url.pathname === list.api &&
          url.searchParams.has('from') &&
          Object.entries(list.params).every(([key, value]) => url.searchParams.get(key) === value)
        );
      },
      { timeout: TIMEOUTS.navigation },
    ),
    listPage.open(list.path),
  ]);
  await expect(listPage.readyMarker({ heading: list.heading })).toBeVisible();
  return response;
}

/**
 * A sale's "Open sold opportunity <number> for <customer>" control on Follow Up
 * > Sold Estimates. The opportunity number and the test's own customer make it
 * unique. The test finds the sale by this row, not in the API response: no row
 * of GET /api/v1/follow-up/sold-estimates was captured while a sale was
 * waiting, only the empty list ({"data":[],"meta":{…,"waiting":0}}). Read on
 * 9 Dec 2026: the waiting sale's row had "Open sold opportunity 1001 for
 * <customer>" and "View sold opportunity 1001 for <customer>". Not scoped to
 * main, so it also works inside filter({ has }), which searches each row.
 */
const soldListControl = (page, opportunityNumber, customerName) =>
  page.getByLabel(`Open sold opportunity ${opportunityNumber} for ${customerName}`, { exact: true });

/** Every sale's "Open sold opportunity …" control: one per row (9 Dec 2026). */
const soldListControls = page => page.getByLabel(/^Open sold opportunity \d+ for /);

/** A value in a card's list (dl), by its label. */
const definitionIn = (section, label) =>
  section
    .locator('dl > div')
    .filter({ has: section.page().getByRole('term').filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) }) })
    .getByRole('definition');

/** Turns a job's notifications off with the Status card's switch and checks the page says so. */
async function turnOffJobNotifications(jobPage, monitor) {
  const response = await jobPage.turnOffJobNotifications();
  expect(response.status(), 'PATCH /api/v1/jobs/<id>/notifications').toBe(200);
  expect(response.request().postDataJSON()).toMatchObject({ enabled: false });
  await expect(jobPage.toast('Notifications off for this job')).toBeVisible();
  await expect(jobPage.jobNotificationsSwitch).not.toBeChecked();
  await expect(jobPage.jobNotificationsHint('Silenced for this job only.')).toBeVisible();
  await monitor.waitForApiToSettle();
}

test.describe('Estimates', { tag: '@estimates' }, () => {
  test('Sell an estimate and book the sold work into a new job', async ({ page, monitor, testData }, testInfo) => {
    // Call Booking twice, two job pages, the estimate (five loads) and both Follow Up lists.
    test.slow();

    const service = PRICEBOOK_SERVICE;
    const amount = service.unitPriceCents * service.quantity;
    const { diagnosticCall, soldWork } = estimateJobs(testData);
    const name = estimateName(testData);

    const callBooking = new CallBookingPage(page);
    await callBooking.open();
    await monitor.waitForApiToSettle();

    const customerData = residentialCustomer(testData, {
      phone: await test.step('Find a phone number no location has', () => callBooking.findUnusedPhone(() => testData.phone())),
    });
    const { customer, location } = await test.step('Create the customer with Job Notifications off on both contacts', async () => {
      const panel = await callBooking.openNewCustomer();
      await panel.fillSameAsTenant(customerData);
      await panel.turnOffJobNotifications();
      const response = await panel.create();
      expect(response.status(), 'POST /api/v1/customers').toBe(201);
      const sent = response.request().postDataJSON();
      expect(notificationFlags(sent.contacts), "the request's customer contacts").toEqual(NOTIFICATIONS_OFF);
      expect(notificationFlags(sent.location.contacts), "the request's location contacts").toEqual(NOTIFICATIONS_OFF);
      await expect(callBooking.customerCreatedToast).toBeVisible();
      return (await response.json()).data;
    });
    testInfo.annotations.push({ type: 'created-customer', description: `#${customer.number} (${customer.id}) "${customerData.name}", kept in QA` });

    await test.step('The customer and the location are saved with Job Notifications off', async () => {
      expect(notificationFlags(customer.contacts), "the customer's contacts").toEqual(NOTIFICATIONS_OFF);
      expect(notificationFlags(location.contacts), "the location's contacts").toEqual(NOTIFICATIONS_OFF);
      await expect(callBooking.locationResult(customerData.name, customerData.address)).toHaveAttribute('aria-pressed', 'true');
    });

    const booked = await test.step('Book a diagnostic call with no technician and no booking confirmation', async () => {
      const form = callBooking.jobDetails;
      await form.choose(form.jobTypeSelect, diagnosticCall.jobType);
      await form.choose(form.businessUnitSelect, diagnosticCall.businessUnit);
      await form.startDateInput.fill(diagnosticCall.date);
      await form.fillDetails(diagnosticCall);
      const response = await form.book();
      expect(response.status(), 'POST /api/v1/calls/book').toBe(201);
      expect(response.request().postDataJSON()).toMatchObject({
        customerId: customer.id,
        locationId: location.id,
        date: diagnosticCall.date,
        startTime: diagnosticCall.startTime,
        technicianIds: [],
        sendConfirmation: false,
      });
      await expect(callBooking.jobBookedToast).toBeVisible();
      return (await response.json()).data;
    });
    testInfo.annotations.push({ type: 'created-job', description: `#${booked.number} (${booked.id}) diagnostic call for "${customerData.name}", kept in QA` });

    const jobPage = new JobPage(page, booked.id);
    await test.step('Booking opens the new job', async () => {
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(jobPage.path)}$`));
      await expect(jobPage.heading).toHaveText(new RegExp(`^#${booked.number}: `));
      await expect(jobPage.status('Scheduled')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    await test.step("Turn off the job's notifications", () => turnOffJobNotifications(jobPage, monitor));

    await test.step('After a reload, the job is saved with its notifications off', async () => {
      const response = await jobPage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      expect((await response.json()).data).toMatchObject({ id: booked.id, notificationsEnabled: false });
      await expect(jobPage.jobNotificationsSwitch).not.toBeChecked();
    });

    const builtRequest = await test.step('Build an estimate with Invoice Actions > Add an estimate', async () => {
      await jobPage.tab('Invoice').click();
      await jobPage.invoiceActionsButton.click();
      await jobPage.menuItem('Add an estimate').click();
      const dialog = new BuildEstimateDialog(page);
      await expect(dialog.root).toBeVisible();
      await expect(dialog.businessUnitSelect).toContainText(diagnosticCall.businessUnit);
      await dialog.fillBlankEstimate(name);
      const response = await dialog.save();
      expect(response.status(), 'POST /api/v1/estimates').toBe(201);
      await expect(dialog.root).toBeHidden();
      return response.request().postDataJSON();
    });

    await test.step('The request builds the estimate on this job and its location', () => {
      expect(builtRequest).toMatchObject({ jobId: booked.id, locationId: location.id, businessUnitId: expect.any(String), name });
    });

    const estimatePage = await test.step('Save opens the new estimate, Open, on the diagnostic job', async () => {
      // The estimate's page, /estimates/<id>, gives its id.
      await expect(page).toHaveURL(/\/estimates\/[0-9a-f-]{36}$/);
      const opened = new EstimatePage(page, new URL(page.url()).pathname.split('/').pop());
      await expect(opened.toast(ESTIMATE_TEXT.builtToast)).toBeVisible();
      await expect(opened.heading).toHaveText(`Estimate: ${name}`);
      await expect(opened.headerValue('Status')).toHaveAttribute('title', 'Open');
      await expect(opened.link(`Job #${booked.number}`)).toBeVisible();
      await monitor.waitForApiToSettle();
      return opened;
    });
    const estimateId = estimatePage.id;

    const lineResponse = await test.step(`Add the pricebook service ${service.code} with Estimate items > Service`, async () => {
      const panel = await estimatePage.openAddService();
      await expect(panel.saveButton, 'Save before a service is picked').toBeDisabled();
      const search = await panel.search(service.code);
      expect(search.status(), 'GET /api/v1/invoices/item-search').toBe(200);
      await panel.pick(service);
      // Filled in from the pricebook item.
      await expect(panel.quantityInput).toHaveValue(String(service.quantity));
      await expect(panel.unitPriceInput).toHaveValue(service.unitPrice);
      await expect(panel.taxableCheckbox).toBeChecked();
      await expect(panel.addOnCheckbox).not.toBeChecked();
      await expect(panel.saveButton).toBeEnabled();
      const response = await panel.save();
      expect(response.status(), 'POST /api/v1/estimates/<id>/items').toBe(201);
      await expect(panel.root).toBeHidden();
      await monitor.waitForApiToSettle();
      return response;
    });

    const { pricebookItemId } = await test.step('The request sends the pricebook item, its quantity and its price in cents', () => {
      const sent = lineResponse.request().postDataJSON();
      expect(sent).toMatchObject({
        pricebookItemId: expect.any(String),
        name: service.name,
        quantity: String(service.quantity),
        unitPrice: amount,
        taxable: service.taxable,
        addOn: false,
      });
      return sent;
    });

    const openEstimate = await test.step('After a reload, the estimate is Open with the one line and a $95.00 total', async () => {
      const response = await estimatePage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/estimates/<id>').toBe(200);
      const data = (await response.json()).data;
      expect(data).toMatchObject({
        id: estimateId,
        name,
        status: 'open',
        soldOn: null,
        soldBy: null,
        editable: true,
        job: { id: booked.id, number: booked.number },
        customer: { id: customer.id },
        location: { id: location.id },
      });
      expect(data.opportunity, "the estimate's opportunity").toMatchObject({ id: expect.any(String), number: expect.any(Number), status: 'open' });
      expect(data.items, 'estimate lines').toHaveLength(1);
      expect(data.items[0], 'the line').toMatchObject({
        pricebookItemId,
        kind: service.kind,
        code: service.code,
        name: service.name,
        unitPrice: amount,
        total: amount,
        taxable: service.taxable,
        incomeGlAccount: { label: service.glAccount },
        bookedJob: null,
      });
      expect(Number(data.items[0].quantity), 'quantity').toBe(service.quantity);
      expect(data.totals, 'estimate totals in cents').toMatchObject({ subtotal: amount, tax: 0, total: amount });
      expect(data.createdJobs, 'created jobs').toEqual([]);

      await expect(estimatePage.headerValue('Status')).toHaveAttribute('title', 'Open');
      await expect(estimatePage.headerValue('Estimate #')).toHaveText(String(data.displayNumber));
      await expect(estimatePage.headerValue('Opportunity').getByRole('link', { name: `#${data.opportunity.number}`, exact: true })).toBeVisible();
      await expect(estimatePage.line(service.code)).toBeVisible();
      await expect(estimatePage.priceTotal).toHaveText(moneyLabel(amount));
      await expect(estimatePage.costingStatus('Unsold')).toBeVisible();
      await expect(estimatePage.costing('Sub-total')).toHaveText(moneyLabel(amount));
      await expect(estimatePage.costing('Taxes')).toHaveText(moneyLabel(0));
      await expect(estimatePage.sale('Sold by')).toHaveText('Not sold');
      await expect(estimatePage.soldConvertButton).toBeEnabled();
      return data;
    });
    const opportunity = openEstimate.opportunity;
    const [estimateLine] = openEstimate.items;
    testInfo.annotations.push({
      type: 'created-estimate',
      description: `#${openEstimate.displayNumber} (${estimateId}) "${name}" with opportunity #${opportunity.number}, on job #${booked.number}, kept in QA`,
    });

    await test.step('Follow Up > Unsold Estimates lists the opportunity, not attempted, with the $95.00 estimate', async () => {
      const response = await openFollowUpList(page, FOLLOW_UP.unsold);
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/follow-up/opportunities').toBe(200);
      const row = (await response.json()).data.find(found => found.id === opportunity.id);
      expect(row, 'the opportunity in the list').toMatchObject({
        number: opportunity.number,
        origin: 'job',
        stage: 'not_attempted',
        job: { id: booked.id, number: booked.number },
        customer: { id: customer.id },
        estimateCount: 1,
        openCount: 1,
        soldCount: 0,
        highest: amount,
      });
      // Not scoped to main: filter({ has }) below looks for it inside each row.
      const openLink = page.getByRole('link', { name: `Open opportunity ${opportunity.number} for ${customerData.name}`, exact: true });
      await expect(openLink).toBeVisible();
      const listRow = page.getByRole('main').getByRole('row').filter({ has: openLink });
      await expect(listRow).toContainText(moneyLabel(amount));
      await expect(listRow).toContainText('Not Attempted');
    });

    const sale = await test.step(`Sell the estimate with Sold / Convert, Sold by ${SOLD_BY}`, async () => {
      await estimatePage.open();
      await monitor.waitForApiToSettle();
      const dialog = await estimatePage.openSell();
      await expect(dialog.applyButton, 'Apply before Sold by is chosen').toBeDisabled();
      await dialog.chooseSoldBy(SOLD_BY);
      await expect(dialog.summary).toHaveText(ESTIMATE_TEXT.sellSummary(name, amount));
      await expect(dialog.applyButton).toBeEnabled();
      // The tenant's date just before and just after the sale: the sale date is one of them.
      const before = tenantToday();
      const response = await dialog.apply();
      const after = tenantToday();
      expect(response.status(), 'POST /api/v1/estimates/<id>/sell').toBe(201);
      await expect(estimatePage.toast(ESTIMATE_TEXT.soldToast(SOLD_BY))).toBeVisible();
      await expect(dialog.root).toBeHidden();
      await monitor.waitForApiToSettle();
      return { soldByUserId: response.request().postDataJSON().soldByUserId, tenantDates: [...new Set([before, after])] };
    });

    await test.step('The request names the employee who sold it', () => {
      expect(sale.soldByUserId, 'soldByUserId').toEqual(expect.any(String));
    });

    const soldEstimate = await test.step(`After a reload, the estimate is Sold by ${SOLD_BY} on the tenant's date and its opportunity is won`, async () => {
      const response = await estimatePage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/estimates/<id>').toBe(200);
      const data = (await response.json()).data;
      expect(data).toMatchObject({
        status: 'sold',
        soldBy: { id: sale.soldByUserId, label: SOLD_BY },
        editable: false,
        soldActionLocked: false,
        job: { id: booked.id },
      });
      expect(sale.tenantDates, `soldOn: the date of the sale in the tenant's time zone (${TENANT_TIME_ZONE})`).toContain(data.soldOn);
      expect(data.opportunity, "the estimate's opportunity").toMatchObject({ id: opportunity.id, status: 'won', wonAt: expect.any(String) });
      expect(data.items.map(item => item.bookedJob), 'booked jobs of the lines').toEqual([null]);
      expect(data.createdJobs, 'created jobs').toEqual([]);

      await expect(estimatePage.headerValue('Status')).toHaveAttribute('title', 'Sold');
      await expect(estimatePage.headerValue('Sold by')).toHaveText(SOLD_BY);
      await expect(estimatePage.headerValue('Opportunity')).toContainText('Won');
      await expect(estimatePage.sale('Sold by')).toHaveText(SOLD_BY);
      await expect(estimatePage.sale('Sold on')).toHaveText(dateLabel(data.soldOn));
      await expect(estimatePage.costingStatus('Sold')).toBeVisible();
      await expect(estimatePage.priceTotal).toHaveText(moneyLabel(amount));
      // A sold estimate can't be changed: no Sold / Convert and no add-line buttons.
      await expect(estimatePage.soldConvertButton).toBeHidden();
      await expect(estimatePage.addServiceButton).toBeHidden();
      const line = estimatePage.line(service.code);
      await expect(line).toContainText(service.name);
      await expect(line).toContainText(moneyLabel(amount));
      await expect(line).toContainText(service.glAccount);
      // Nothing is booked yet: Unsell is offered (never clicked), Book New Job waits for a ticked line.
      await expect(estimatePage.unsellButton).toBeEnabled();
      await expect(estimatePage.unsellButton).toHaveAttribute('title', ESTIMATE_TEXT.unsellToOpen);
      await expect(estimatePage.lineCheckbox(service.name)).not.toBeChecked();
      await expect(estimatePage.bookNewJobButton).toBeDisabled();
      await expect(estimatePage.bookNewJobButton).toHaveAttribute('title', ESTIMATE_TEXT.selectItemsToBook);
      return data;
    });

    await test.step('Follow Up > Sold Estimates lists the sale, waiting to be booked', async () => {
      const response = await openFollowUpList(page, FOLLOW_UP.sold);
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/follow-up/sold-estimates').toBe(200);
      const control = soldListControl(page, opportunity.number, customerData.name);
      await expect(control).toBeVisible();
      await expect(page.getByRole('main').getByRole('row').filter({ has: control })).toContainText(moneyLabel(amount));
    });

    await test.step('Tick the sold line and press Book New Job', async () => {
      await estimatePage.open();
      await monitor.waitForApiToSettle();
      await estimatePage.lineCheckbox(service.name).check();
      await expect(estimatePage.bookNewJobButton).toBeEnabled();
      await estimatePage.bookNewJobButton.click();
      await expect(page).toHaveURL(/\/calls(?:[/?#]|$)/);
      // Call Booking says which estimate the job is booked from, and how many lines go onto its invoice.
      const main = page.getByRole('main');
      await expect(main).toContainText(ESTIMATE_TEXT.bookingBanner);
      await expect(main).toContainText(/\(1 item go onto this job['’]s invoice\)/);
      await expect(main.getByRole('link', { name, exact: true })).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    const soldJob = await test.step('Book the new job with no technician and no booking confirmation', async () => {
      const form = callBooking.jobDetails;
      // Filled in from the estimate. The booking confirmation can't be ticked here.
      await expect(form.businessUnitSelect).toContainText(soldWork.businessUnit);
      await expect(form.sendConfirmationCheckbox).not.toBeChecked();
      await expect(form.sendConfirmationCheckbox).toBeDisabled();
      await form.choose(form.jobTypeSelect, soldWork.jobType);
      await form.startDateInput.fill(soldWork.date);
      await form.fillDetails(soldWork);
      const response = await form.book();
      expect(response.status(), 'POST /api/v1/calls/book').toBe(201);
      expect(response.request().postDataJSON()).toMatchObject({
        customerId: customer.id,
        locationId: location.id,
        date: soldWork.date,
        startTime: soldWork.startTime,
        technicianIds: [],
        sendConfirmation: false,
        soldEstimate: { estimateId, itemIds: [estimateLine.id] },
      });
      await expect(callBooking.jobBookedToast).toBeVisible();
      const data = (await response.json()).data;
      expect(data.status, 'job status').toBe('scheduled');
      return data;
    });
    testInfo.annotations.push({
      type: 'created-job',
      description: `#${soldJob.number} (${soldJob.id}) booked from estimate #${openEstimate.displayNumber} for "${customerData.name}", kept in QA`,
    });

    const soldJobPage = new JobPage(page, soldJob.id);
    await test.step('Booking opens the new job', async () => {
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(soldJobPage.path)}$`));
      await expect(soldJobPage.heading).toHaveText(new RegExp(`^#${soldJob.number}: `));
      await expect(soldJobPage.status('Scheduled')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    // A job booked from a sold estimate still starts with its notifications on (9 Dec 2026).
    await test.step("Turn off the new job's notifications", () => turnOffJobNotifications(soldJobPage, monitor));

    const invoiceResponse = await test.step('After a reload, the new job comes from the sold estimate and its notifications are off', async () => {
      const [invoice, loaded] = await Promise.all([soldJobPage.waitForInvoice(), soldJobPage.open()]);
      await monitor.waitForApiToSettle();
      expect(loaded.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      const data = (await loaded.json()).data;
      expect(data).toMatchObject({ id: soldJob.id, status: 'scheduled', notificationsEnabled: false, fromSoldEstimate: { id: estimateId, name } });
      expect(String(data.fromSoldEstimate.displayNumber), 'estimate number').toBe(String(soldEstimate.displayNumber));
      await expect(soldJobPage.jobNotificationsSwitch).not.toBeChecked();
      await expect(
        soldJobPage.section('Job summary').getByRole('link', { name: `Generated from sold estimate ${name}`, exact: true }),
      ).toBeVisible();
      return invoice;
    });

    await test.step("The new job's invoice holds the sold line as it was on the estimate", async () => {
      expect(invoiceResponse.status(), 'GET /api/v1/jobs/<id>/invoice').toBe(200);
      const invoice = (await invoiceResponse.json()).data;
      expect(invoice).toMatchObject({ jobId: soldJob.id, displayNumber: String(soldJob.number) });
      expect(invoice.items, 'invoice lines').toHaveLength(1);
      const [line] = invoice.items;
      expect(line, 'the booked line').toMatchObject({
        fromEstimate: true,
        pricebookItemId: estimateLine.pricebookItemId,
        kind: estimateLine.kind,
        code: estimateLine.code,
        name: estimateLine.name,
        unitPrice: estimateLine.unitPrice,
        total: estimateLine.total,
        taxable: estimateLine.taxable,
        incomeGlAccount: { id: estimateLine.incomeGlAccount.id, label: service.glAccount },
      });
      expect(Number(line.quantity), 'quantity').toBe(Number(estimateLine.quantity));
      expect(invoice.totals, 'invoice totals in cents').toMatchObject({ services: amount, subtotal: amount, tax: 0, total: amount, paid: 0, balance: amount });

      await soldJobPage.tab('Invoice').click();
      await expect(soldJobPage.servicesSection.getByRole('heading', { name: 'Services (1)', exact: true })).toBeVisible();
      const row = soldJobPage.serviceLine(service.name);
      await expect(row).toContainText(service.code);
      await expect(row).toContainText(moneyLabel(amount));
      // The line's only checkbox is Taxable; it has no name of its own.
      await expect(row.getByRole('checkbox')).toBeChecked();
      await expect(row.getByRole('textbox', { name: `Quantity of ${service.name}`, exact: true })).toHaveValue(String(service.quantity));
      await expect(row.getByRole('button', { name: `GL account for ${service.name}`, exact: true })).toContainText(service.glAccount);
      await expect(soldJobPage.invoiceTotal('Total')).toHaveText(moneyLabel(amount));
      await monitor.waitForApiToSettle();
    });

    await test.step("The new job's Estimates tab shows the sale, the job it was sold on and the booked line", async () => {
      await soldJobPage.tab('Estimates').click();
      const card = soldJobPage.section('Sold estimate items on this job');
      await expect(card.getByRole('link', { name, exact: true })).toBeVisible();
      await expect(card).toContainText(`Estimate #${soldEstimate.displayNumber}`);
      await expect(card.getByTitle('Sold', { exact: true })).toBeVisible();
      await expect(definitionIn(card, 'Sold by')).toHaveText(SOLD_BY);
      await expect(definitionIn(card, 'Sold on')).toHaveText(numericDatePattern(soldEstimate.soldOn));
      await expect(definitionIn(card, 'Sold on job')).toHaveText(new RegExp(`^#\\s?${booked.number}$`));
      const bookedRow = card.getByRole('row').filter({ hasText: service.code });
      await expect(bookedRow).toContainText(service.name);
      await expect(bookedRow).toContainText(moneyLabel(amount));
      await monitor.waitForApiToSettle();
    });

    await test.step('After a reload, the estimate shows the line booked into the new job, and Unsell and Book New Job are disabled', async () => {
      const response = await estimatePage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/estimates/<id>').toBe(200);
      const data = (await response.json()).data;
      expect(data).toMatchObject({ status: 'sold', soldOn: soldEstimate.soldOn, soldActionLocked: true, job: { id: booked.id, number: booked.number } });
      expect(data.items, 'estimate lines').toHaveLength(1);
      expect(data.items[0], 'the line').toMatchObject({ id: estimateLine.id, bookedJob: { id: soldJob.id, number: soldJob.number } });
      expect(data.createdJobs, 'created jobs').toEqual([
        expect.objectContaining({ id: soldJob.id, number: soldJob.number, status: 'scheduled', total: amount }),
      ]);

      await expect(estimatePage.link(`Job #${booked.number}`)).toBeVisible();
      await expect(estimatePage.bookedLink(soldJob.number)).toBeVisible();
      const created = estimatePage.createdJob(soldJob.number);
      await expect(created).toContainText(moneyLabel(amount));
      await expect(created).toContainText('Scheduled');
      await expect(estimatePage.lineCheckbox(service.name)).toBeDisabled();
      await expect(estimatePage.unsellButton).toBeDisabled();
      await expect(estimatePage.unsellButton).toHaveAttribute('title', ESTIMATE_TEXT.unsellBlocked(soldJob.number));
      await expect(estimatePage.bookNewJobButton).toBeDisabled();
      await expect(estimatePage.bookNewJobButton).toHaveAttribute('title', ESTIMATE_TEXT.everyItemBooked);
    });

    await test.step('Follow Up > Sold Estimates no longer lists the sale', async () => {
      const response = await openFollowUpList(page, FOLLOW_UP.sold);
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/follow-up/sold-estimates').toBe(200);
      // The list has rendered this response once it shows one sale control per row of its data.
      const rows = (await response.json()).data;
      expect(Array.isArray(rows), 'data in GET /api/v1/follow-up/sold-estimates').toBe(true);
      await expect(soldListControls(page), 'one Sold Estimates row per sale in the response').toHaveCount(rows.length);
      // The same control was visible before booking, so its absence now means the row is gone.
      await expect(soldListControl(page, opportunity.number, customerData.name)).toHaveCount(0);
    });

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
