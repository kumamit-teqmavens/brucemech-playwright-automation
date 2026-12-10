// Scenario 9: recall and warranty follow-up jobs. The test creates its own
// customer (Scenario 1's flow, with Job Notifications off on both contacts),
// books a service call for it (Scenario 2's flow: no technician, no booking
// confirmation) and turns the job's notifications off. Then:
// - Job Actions > Recall and Warranty are disabled while the job is open, and
//   each says why;
// - the job is completed before its visit (Scenario 6's Confirmation and
//   Complete Job panel), which marks the visit Unused, and both items are
//   enabled;
// - Job Actions > Recall opens the Recall Job panel: it links to the original
//   job, says the new job is No Charge, and starts with the original job's
//   business unit and summary; Book waits for a job type and a date. The
//   recall job is booked two weeks ahead with no technician (the panel has no
//   booking confirmation box), and its notifications are turned off;
// - Job Actions > Warranty does the same with the Create Warranty panel, the
//   day after;
// - each follow-up job is No Charge, links back to the original job (its R or
//   W badge), has a $0 invoice marked N/C, and its History says it was booked
//   as a recall or as warranty work from the original job; the original job
//   links to both and stays charged.
// Explored by hand on 10 Dec 2026 on the automation tenant (customer #1099,
// original job #1039, recall job #1040, warranty job #1041).
//
// Every run keeps in the tenant a customer, the original job (Completed, its
// visit Unused, its $0 invoice dated) and the two follow-up jobs (Scheduled
// two weeks ahead with no technician, their $0 No Charge invoices Pending and
// Needs review). They are noted as "created-customer" and "created-job"
// (three times).
//
// Nothing is sent: the tenant's Customer and Technician Notifications are all
// off (README > Environments), both contacts and all three jobs have Job
// Notifications off, no technician is assigned and no booking confirmation is
// sent. The test never uses the invoices' Print, SMS or Email, Call Booking's
// Recall and Warranty, Lead, or equipment. The app may add an in-app
// notification (the bell) when the job is completed; the test doesn't check
// it.
//
// Not covered: booking a recall or warranty from Call Booking, the panels'
// Priority, Technician and Job Tags, a follow-up job's toast, lines on a No
// Charge invoice, and completing a follow-up job.
const { test, expect } = require('../../fixtures');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { JobPage } = require('../../pages/JobPage');
const { residentialCustomer } = require('../../data/customers');
const { JOB_TYPE, localDate, localDateTime } = require('../../data/jobs');
const { TENANT_TIME_ZONE } = require('../../data/dispatch');
const { FOLLOW_UPS, NO_CHARGE, JOB_TYPE_PLACEHOLDER, recallJobs } = require('../../data/recalls');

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
 * A saved job's own recall and warranty fields: isRecall and recallFor,
 * isWarranty and warrantyFor. For the `kind` follow-up job ("recall" or
 * "warranty") its flag is true and its link names the original job
 * ({ id, number, jobType }); everything else is false or null, as on an
 * ordinary job (kind null). Read on 10 Dec 2026.
 */
function followUpFields(kind, original) {
  const fields = {};
  for (const [name, followUp] of Object.entries(FOLLOW_UPS)) {
    fields[followUp.flag] = name === kind;
    fields[followUp.originField] = name === kind ? { id: original.id, number: original.number, jobType: JOB_TYPE.name } : null;
  }
  return fields;
}

/**
 * The booking request's links to an earlier job: only the `kind` follow-up's
 * field holds the original job's id. All are null for an ordinary booking
 * (kind null), as Call Booking sends them.
 */
function requestLinks(kind, originalId) {
  const links = { leadFromJobId: null, leadGeneratedById: null };
  for (const [name, followUp] of Object.entries(FOLLOW_UPS)) links[followUp.requestField] = name === kind ? originalId : null;
  return links;
}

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

test.describe('Recalls', { tag: '@recall' }, () => {
  test('Book recall and warranty work from a completed job', async ({ page, monitor, testData }, testInfo) => {
    // Call Booking, Complete Job, two follow-up panels and six job page loads.
    test.slow();

    const jobs = recallJobs(testData);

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

    const original = await test.step('Book a service call with no technician and no booking confirmation', async () => {
      const form = callBooking.jobDetails;
      await form.choose(form.jobTypeSelect, jobs.original.jobType);
      await form.choose(form.businessUnitSelect, jobs.original.businessUnit);
      await form.startDateInput.fill(jobs.original.date);
      await form.fillDetails(jobs.original);
      const response = await form.book();
      expect(response.status(), 'POST /api/v1/calls/book').toBe(201);
      expect(response.request().postDataJSON()).toMatchObject({
        customerId: customer.id,
        locationId: location.id,
        date: jobs.original.date,
        startTime: jobs.original.startTime,
        technicianIds: [],
        sendConfirmation: false,
        ...requestLinks(null),
      });
      await expect(callBooking.jobBookedToast).toBeVisible();
      return (await response.json()).data;
    });
    testInfo.annotations.push({ type: 'created-job', description: `#${original.number} (${original.id}) original job for "${customerData.name}", kept in QA` });

    const originalPage = new JobPage(page, original.id);
    await test.step('Booking opens the new job', async () => {
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(originalPage.path)}$`));
      await expect(originalPage.heading).toHaveText(new RegExp(`^#${original.number}: `));
      await expect(originalPage.status('Scheduled')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    await test.step("Turn off the job's notifications", () => turnOffJobNotifications(originalPage, monitor));

    await test.step('After a reload, the job is saved with its notifications off, charged and with no follow-up jobs', async () => {
      const response = await originalPage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      expect((await response.json()).data).toMatchObject({
        id: original.id,
        status: 'scheduled',
        notificationsEnabled: false,
        noCharge: false,
        ...followUpFields(null, original),
        recalledBy: [],
        warrantiedBy: [],
      });
      await expect(originalPage.jobNotificationsSwitch).not.toBeChecked();
    });

    await test.step('Job Actions > Recall and Warranty are disabled until the job is completed, and say why', async () => {
      await originalPage.jobActionsButton.click();
      for (const followUp of Object.values(FOLLOW_UPS)) {
        const item = originalPage.menuItem(followUp.action);
        await expect(item, `Job Actions > ${followUp.action}`).toBeDisabled();
        await expect(item, `Job Actions > ${followUp.action}`).toContainText(followUp.disabledReason);
      }
      await originalPage.closeMenu();
    });

    await test.step('Complete the job before its visit, keeping the pre-filled values', async () => {
      // The visit isn't Done, so the app asks first and says what will happen to it.
      const confirmation = await originalPage.openCompleteJob();
      await expect(confirmation.root).toContainText('There is 1 appointment that is not yet Done. 1 appointment will be marked as Unused.');
      await expect(confirmation.unassignTechniciansCheckbox).not.toBeChecked();
      const panel = await confirmation.continueToPanel();
      await expect(panel.invoiceNumberInput).toHaveValue(String(original.number));
      await expect(panel.dateCompletedInput).not.toHaveValue('');
      await expect(panel.timeCompletedInput).not.toHaveValue('');
      const response = await panel.complete();
      expect(response.status(), 'POST /api/v1/jobs/<id>/complete').toBe(201);
      await expect(originalPage.jobCompletedToast).toBeVisible();
      await expect(panel.root).toBeHidden();
      await monitor.waitForApiToSettle();
      expect((await response.json()).data, 'the completed job').toMatchObject({
        id: original.id,
        number: original.number,
        status: 'completed',
        completedAt: expect.any(String),
      });
    });

    await test.step('After a reload, the job is Completed, its visit Unused, and Recall and Warranty are enabled', async () => {
      const response = await originalPage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      const saved = (await response.json()).data;
      expect(saved.status, 'job status').toBe('completed');
      // The visit was never worked, so completing the job marked it Unused, as the Confirmation said.
      expect(saved.appointments.map(visit => visit.status), 'visit statuses').toEqual(['unused']);
      await expect(originalPage.status('Completed')).toBeVisible();

      await originalPage.jobActionsButton.click();
      // Enabled, the items show only their names (10 Dec 2026).
      for (const followUp of Object.values(FOLLOW_UPS)) {
        const item = originalPage.menuItem(followUp.action);
        await expect(item, `Job Actions > ${followUp.action}`).toBeEnabled();
        await expect(item, `Job Actions > ${followUp.action}`).toHaveText(followUp.action);
      }
      await originalPage.closeMenu();
    });

    /**
     * Books the `kind` follow-up job ("recall" or "warranty") from the
     * original job's page with Job Actions, and checks the panel, the
     * request, the response, the saved job, its Bill to card, its invoice and
     * its History. Starts on the original job's page, which must show the
     * completed job, and ends on the new job's History tab. Returns the new
     * job as booked.
     */
    const bookFollowUp = async kind => {
      const followUp = FOLLOW_UPS[kind];
      const job = jobs[kind];
      // The panel puts the original job's summary after "Possible recall: " or "Warranty: ".
      const summary = `${followUp.summaryPrefix}${jobs.original.summary}`;

      const panel = await test.step(`Job Actions > ${followUp.action} opens ${followUp.panelTitle} for the original job, as No Charge`, async () => {
        const opened = await originalPage.openFollowUpJob(followUp.action, followUp.panelTitle);
        await expect(opened.titleText).toHaveText(followUp.panelTitle);
        await expect(opened.root).toContainText(followUp.panelLead);
        await expect(opened.originLink(`#${original.number}: ${JOB_TYPE.name}`)).toHaveAttribute('href', originalPage.path);
        await expect(opened.chip(NO_CHARGE.panelChipTitle)).toHaveText(NO_CHARGE.label);
        await expect(opened.root).toContainText(NO_CHARGE.panelNote);
        return opened;
      });

      await test.step(`${followUp.panelTitle} starts with the original job's business unit and summary, and Book waits for a job type and a date`, async () => {
        await expect(panel.businessUnitSelect).toContainText(jobs.original.businessUnit);
        await expect(panel.jobTypeSelect).toContainText(JOB_TYPE_PLACEHOLDER);
        await expect(panel.startDateInput).toHaveValue('');
        await expect(panel.startTimeInput).toHaveValue('');
        await expect(panel.technicianSelect).toContainText('Unassigned');
        await expect(panel.summaryInput).toHaveValue(summary);
        // Nothing in the panel can send a booking confirmation or turn notifications on (10 Dec 2026).
        await expect(panel.root.getByRole('checkbox'), 'check boxes in the panel').toHaveCount(0);
        await expect(panel.root.getByRole('switch'), 'switches in the panel').toHaveCount(0);
        await expect(panel.bookButton, 'Book before anything is chosen').toBeDisabled();
        await panel.chooseJobType(job.jobType);
        await expect(panel.bookButton, 'Book with a job type but no date').toBeDisabled();
        // Book was enabled once the date was set, even with no time (10 Dec 2026), so it is checked with both.
        await panel.startDateInput.fill(job.date);
        await panel.startTimeInput.fill(job.startTime);
        await expect(panel.bookButton).toBeEnabled();
      });

      const response = await test.step(`Book the ${kind} job with no technician`, async () => {
        const bookResponse = await panel.book();
        expect(bookResponse.status(), 'POST /api/v1/calls/book').toBe(201);
        await expect(panel.root).toBeHidden();
        return bookResponse;
      });

      await test.step(`The request books it for the original job's customer and location, with the original job's id in ${followUp.requestField}`, () => {
        expect(response.request().postDataJSON()).toMatchObject({
          customerId: customer.id,
          locationId: location.id,
          businessUnitId: original.businessUnitId,
          jobTypeId: original.jobTypeId,
          date: job.date,
          startTime: job.startTime,
          summary,
          technicianIds: [],
          sendConfirmation: false,
          ...requestLinks(kind, original.id),
        });
      });

      const booked = await test.step(`The response holds the ${kind} job: Scheduled, No Charge, for the original job`, async () => {
        const data = (await response.json()).data;
        expect(data).toMatchObject({
          status: 'scheduled',
          customerId: customer.id,
          locationId: location.id,
          jobTypeId: original.jobTypeId,
          summary,
          noCharge: true,
          ...followUpFields(kind, original),
        });
        expect(data.appointments, 'visits').toHaveLength(1);
        expect(data.appointments[0], 'the visit').toMatchObject({ sequence: 1, status: 'unassigned', technicians: [] });
        return data;
      });
      testInfo.annotations.push({
        type: 'created-job',
        description: `#${booked.number} (${booked.id}) ${kind} job for #${original.number}, "${customerData.name}", kept in QA`,
      });

      const jobPage = new JobPage(page, booked.id);
      await test.step('Booking opens the new job', async () => {
        await expect(page).toHaveURL(new RegExp(`${escapeRegExp(jobPage.path)}$`));
        await expect(jobPage.heading).toHaveText(new RegExp(`^#${booked.number}: ${escapeRegExp(JOB_TYPE.name)}\\b`));
        await expect(jobPage.status('Scheduled')).toBeVisible();
        await monitor.waitForApiToSettle();
      });

      // Like any new job, a follow-up job starts with its notifications on (10 Dec 2026).
      await test.step(`Turn off the ${kind} job's notifications`, () => turnOffJobNotifications(jobPage, monitor));

      const invoiceResponse = await test.step(`After a reload, the ${kind} job is saved as No Charge for the original job, its visit ahead and its notifications off`, async () => {
        const [invoice, loaded] = await Promise.all([jobPage.waitForInvoice(), jobPage.open()]);
        await monitor.waitForApiToSettle();
        expect(loaded.status(), 'GET /api/v1/jobs/<id>').toBe(200);
        const saved = (await loaded.json()).data;
        expect(saved).toMatchObject({
          id: booked.id,
          status: 'scheduled',
          notificationsEnabled: false,
          noCharge: true,
          ...followUpFields(kind, original),
          recalledBy: [],
          warrantiedBy: [],
        });
        expect(saved.appointments, 'visits').toHaveLength(1);
        const [visit] = saved.appointments;
        expect(visit, 'the visit').toMatchObject({ sequence: 1, status: 'unassigned', durationMinutes: job.durationMinutes, technicians: [] });
        expect(localDateTime(visit.start), "visit start, in the browser's time zone").toBe(`${job.date} ${job.startTime}`);
        expect(Date.parse(visit.end) - Date.parse(visit.start), 'visit length in ms').toBe(job.durationMinutes * 60_000);
        expect(Date.parse(visit.start), 'visit start').toBeGreaterThan(Date.now());
        // The API dates a visit in the tenant's time zone (10 Dec 2026).
        expect(visit.date, `visit date in the tenant's time zone (${TENANT_TIME_ZONE})`).toBe(localDate(new Date(visit.start), TENANT_TIME_ZONE));
        await expect(jobPage.jobNotificationsSwitch).not.toBeChecked();
        await expect(jobPage.section('Job summary')).toContainText(summary);
        return invoice;
      });

      await test.step(`The ${kind} job's Bill to card links to the original job and says No Charge`, async () => {
        const badge = jobPage.billToBadge(followUp.badgeTitle(original.number, JOB_TYPE.name));
        await expect(badge).toHaveText(followUp.badge);
        await expect(badge).toHaveAttribute('href', originalPage.path);
        await expect(jobPage.billToBadge(NO_CHARGE.badgeTitle)).toHaveText(NO_CHARGE.label);
      });

      await test.step(`The ${kind} job's invoice is No Charge, with no lines and $0.00 totals`, async () => {
        expect(invoiceResponse.status(), 'GET /api/v1/jobs/<id>/invoice').toBe(200);
        const invoice = (await invoiceResponse.json()).data;
        expect(invoice).toMatchObject({
          jobId: booked.id,
          displayNumber: String(booked.number),
          exportStatus: 'pending',
          reviewStatus: 'needs_review',
          job: { id: booked.id, noCharge: true },
          items: [],
        });
        expect(invoice.totals, 'invoice totals in cents').toMatchObject({ services: 0, subtotal: 0, tax: 0, total: 0, paid: 0, balance: 0 });

        await jobPage.tab('Invoice').click();
        await expect(jobPage.invoiceChip(NO_CHARGE.invoiceChipTitle)).toHaveText(NO_CHARGE.label);
        await expect(jobPage.invoiceChip('Pending')).toBeVisible();
        await expect(jobPage.invoiceChip('Needs review')).toBeVisible();
        await monitor.waitForApiToSettle();
      });

      await test.step(`The ${kind} job's History has it booked as ${followUp.bookedAs} from the original job`, async () => {
        const [events] = await Promise.all([jobPage.waitForEvents(), jobPage.tab('History').click()]);
        expect(events.status(), 'GET /api/v1/jobs/<id>/events').toBe(200);
        const bookings = (await events.json()).data.filter(event => event.kind === 'job.booked');
        expect(bookings, 'job.booked events').toHaveLength(1);
        const [{ detail }] = bookings;
        expect(detail, 'the job.booked event').toMatchObject({
          bookedAs: followUp.bookedAs,
          fromJobId: original.id,
          fromJobNumber: original.number,
          jobTypeName: JOB_TYPE.name,
          sequence: 1,
        });
        expect(localDateTime(detail.startAt), "booked visit start, in the browser's time zone").toBe(`${job.date} ${job.startTime}`);
        await monitor.waitForApiToSettle();
      });

      return booked;
    };

    const recall = await bookFollowUp('recall');

    await test.step('Open the original job again', async () => {
      const response = await originalPage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      await expect(originalPage.status('Completed')).toBeVisible();
    });

    const warranty = await bookFollowUp('warranty');

    await test.step('After a reload, the original job lists both follow-up jobs, links to each, and is still charged', async () => {
      const response = await originalPage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      expect((await response.json()).data).toMatchObject({
        id: original.id,
        status: 'completed',
        noCharge: false,
        ...followUpFields(null, original),
        recalledBy: [expect.objectContaining({ id: recall.id, number: recall.number, jobType: JOB_TYPE.name })],
        warrantiedBy: [expect.objectContaining({ id: warranty.id, number: warranty.number, jobType: JOB_TYPE.name })],
      });
      for (const [kind, followUpJob] of [
        ['recall', recall],
        ['warranty', warranty],
      ]) {
        const followUp = FOLLOW_UPS[kind];
        const badge = originalPage.billToBadge(followUp.reverseBadgeTitle(followUpJob.number, JOB_TYPE.name));
        await expect(badge).toHaveText(followUp.badge);
        await expect(badge).toHaveAttribute('href', new JobPage(page, followUpJob.id).path);
      }
      // Only the follow-up jobs are No Charge. The badges above show the card has loaded.
      await expect(originalPage.billToBadge(NO_CHARGE.badgeTitle)).toHaveCount(0);
    });

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
