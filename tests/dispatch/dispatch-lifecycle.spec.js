// Scenario 7: the same-day field visit lifecycle, run from the office. The test
// creates its own customer (Scenario 1's flow, with Job Notifications off on
// both contacts) and books a job for later today (Scenario 2's flow: no
// technician, no booking confirmation). It turns the job's notifications off,
// then works the visit on the job's Appointments tab. Statuses as explored by
// hand on 8 Dec 2026 on the automation tenant (customer #1081, job #1027), in
// the API and, after the slash, on the page:
// - Assign AUTO Technician 2: job scheduled / Scheduled; visit assigned /
//   Scheduled; the technician scheduled.
// - Dispatch: job dispatched / In Progress; visit and technician dispatched.
// - Arrive: job working / In Progress; visit and technician working. The
//   technician is clocked in.
// - Job Actions > Complete Job: job completed / Completed; visit and
//   technician done.
//
// Every run keeps a completed job, its visit and its $0 invoice in the tenant,
// noted as "created-customer", "created-job", "created-visit" and
// "created-invoice". Complete Job dates the invoice; the test adds no lines and
// no payment.
//
// The technician (data/dispatch.js):
// - must be available, off a meal break and not clocked in. The test checks
//   that before it creates anything, and stops if not.
// - is clocked in by Arrive, which the test checks after a reload. On 8 Dec
//   2026 Arrive reopened the technician's earlier clock entry of the day
//   instead of starting a new one, so the clock-in time can be before the
//   Arrive. Whether that is intended is an open question, not a known bug, so
//   only the clocked-in state is checked: not the clock-in time, and not that
//   a new time entry was started.
// - stays clocked in after Complete Job (8 Dec 2026). The test notes the clock
//   as "technician-clock-after-complete" but doesn't check it. It never clocks
//   anyone out or edits time entries, so clock the technician out by hand
//   before the next run (README > Environments).
// - may be used by one test at a time, so the group runs serially.
//
// Nothing is sent. Before it creates anything, the test reads Settings >
// Communications > Technician Notifications and stops if any message is on by
// text or email. It never changes notification settings or anyone's phone
// number. The tenant's Customer Notifications are all off too (README >
// Environments), both contacts and the job have Job Notifications off, and no
// booking confirmation is sent. The app still adds in-app notifications (the
// bell); the test doesn't check those.
//
// Not covered: Cancel Dispatch and dispatching again; Done Working and Mark
// Appointment as Done (both disabled for the last working technician of a
// one-visit job); holds; invoice lines and payments.
const { test, expect } = require('../../fixtures');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { JobPage } = require('../../pages/JobPage');
const { TechnicianNotificationsPage } = require('../../pages/TechnicianNotificationsPage');
const { residentialCustomer } = require('../../data/customers');
const { JOB_TYPE, serviceCall, localDate, localDateTime } = require('../../data/jobs');
const { TECHNICIAN, TENANT_TIME_ZONE, sameDayVisit } = require('../../data/dispatch');
const { API, TIMEOUTS } = require('../../config/constants');
const env = require('../../config/env');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Waits for a page's GET /api/v1/technicians: the whole list, not the job
 * page's second call with ?businessUnitId=. Start it before the page loads.
 */
function waitForTechnicians(page) {
  return page.waitForResponse(
    response => {
      const url = new URL(response.url());
      return response.request().method() === 'GET' && url.pathname === API.technicians && url.search === '';
    },
    { timeout: TIMEOUTS.navigation },
  );
}

/** The test's technician in a GET /api/v1/technicians response: id, availability, clockedInAt, mealBreakStartedAt … */
async function technicianIn(response) {
  expect(response.status(), 'GET /api/v1/technicians').toBe(200);
  const matches = (await response.json()).data.filter(technician => technician.displayName === TECHNICIAN);
  expect(matches, `technicians named "${TECHNICIAN}" (README > Environments)`).toHaveLength(1);
  return matches[0];
}

/**
 * The technician messages switched on, as "jobBooked by text" …, in a GET
 * /api/v1/settings/technician-notifications response's data. Every entry with
 * a text or an email switch counts, so a message added later is checked too.
 */
function technicianMessagesOn(settings) {
  return Object.entries(settings)
    .filter(([, message]) => typeof message?.text === 'boolean' || typeof message?.email === 'boolean')
    .flatMap(([name, message]) => ['text', 'email'].filter(channel => message[channel] === true).map(channel => `${name} by ${channel}`));
}

/** "clocked in since 2026-12-08 12:33 (Asia/Kolkata)" or "not clocked in". */
function clockState({ clockedInAt }) {
  return clockedInAt ? `clocked in since ${localDateTime(clockedInAt)} (${env.timezoneId})` : 'not clocked in';
}

/** Each contact's kind and Job Notifications flag (doNotContact), by kind. */
const notificationFlags = contacts =>
  contacts.map(({ kind, doNotContact }) => ({ kind, doNotContact })).sort((a, b) => a.kind.localeCompare(b.kind));

/** Both contacts (mobile phone and email) saved with Job Notifications off. */
const NOTIFICATIONS_OFF = [
  { kind: 'email', doNotContact: true },
  { kind: 'mobile', doNotContact: true },
];

/**
 * In a job from the API: the job's status, its one visit's status, and the
 * status of the technician on that visit (the visit's crew).
 */
function expectStatuses(job, { job: jobStatus, visit: visitStatus, technician: technicianStatus }, technicianId) {
  expect(job.status, 'job status').toBe(jobStatus);
  expect(job.appointments, 'visits').toHaveLength(1);
  const [visit] = job.appointments;
  expect(visit.status, 'visit status').toBe(visitStatus);
  expect(visit.crew, "the visit's technicians and their status").toEqual([expect.objectContaining({ technicianId, status: technicianStatus })]);
}

test.describe('Dispatch', { tag: '@dispatch' }, () => {
  // One test at a time may work with the technician. A retry would find them
  // still clocked in by the first attempt, so there is none.
  test.describe.configure({ mode: 'serial', retries: 0 });

  test('Same-day visit: assign, dispatch, arrive and complete the job', async ({ page, monitor, testData }, testInfo) => {
    // A settings page and Call Booking, then the job page through five saves and two reloads.
    test.slow();

    const slot = sameDayVisit({ durationMinutes: JOB_TYPE.durationMinutes });
    test.skip(Boolean(slot.reason), `No time later today falls on the same date in ${env.timezoneId} and ${TENANT_TIME_ZONE}: ${slot.reason}.`);

    await test.step('Technician Notifications are all off', async () => {
      const settingsPage = new TechnicianNotificationsPage(page);
      const response = await settingsPage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/settings/technician-notifications').toBe(200);
      const settings = (await response.json()).data;
      // Checked before anything is created, so Assign and Dispatch can't text or email the technician.
      // The test only reads these settings: if one is on, it stops.
      expect(settings.jobBooked, '"Job booked" by text and by email (Settings > Communications > Technician Notifications)').toMatchObject({
        text: false,
        email: false,
      });
      expect(technicianMessagesOn(settings), 'technician messages switched on (Settings > Communications > Technician Notifications)').toEqual([]);
      await expect(settingsPage.checkbox('Job booked', 'text')).not.toBeChecked();
      await expect(settingsPage.checkbox('Job booked', 'email')).not.toBeChecked();
    });

    const callBooking = new CallBookingPage(page);
    const technician = await test.step(`${TECHNICIAN} is available and not clocked in`, async () => {
      const [response] = await Promise.all([waitForTechnicians(page), callBooking.open()]);
      await monitor.waitForApiToSettle();
      const found = await technicianIn(response);
      // Checked before anything is created. The test never changes a technician's state by hand.
      expect(found.availability, `${TECHNICIAN}'s availability`).toBe('available');
      expect(found.mealBreakStartedAt, `${TECHNICIAN} is on a meal break (mealBreakStartedAt)`).toBeNull();
      expect(
        found.clockedInAt,
        `${TECHNICIAN} is already clocked in (clockedInAt). An earlier run leaves them clocked in: clock them out by hand first (README > Environments)`,
      ).toBeNull();
      return found;
    });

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

    const job = { ...serviceCall(testData, { daysAhead: 0, startTime: slot.startTime }), date: slot.date };
    const booked = await test.step(`Book the job for today at ${job.startTime}, with no technician and no booking confirmation`, async () => {
      const form = callBooking.jobDetails;
      await form.choose(form.jobTypeSelect, job.jobType);
      await form.choose(form.businessUnitSelect, job.businessUnit);
      await form.startDateInput.fill(job.date);
      await form.fillDetails(job);
      const response = await form.book();
      expect(response.status(), 'POST /api/v1/calls/book').toBe(201);
      expect(response.request().postDataJSON()).toMatchObject({
        customerId: customer.id,
        locationId: location.id,
        date: job.date,
        startTime: job.startTime,
        technicianIds: [],
        sendConfirmation: false,
      });
      await expect(callBooking.jobBookedToast).toBeVisible();
      return (await response.json()).data;
    });
    testInfo.annotations.push({ type: 'created-job', description: `#${booked.number} (${booked.id}) for "${customerData.name}", kept in QA` });

    const visit = await test.step('The job has one unassigned visit today, on the same date for the browser and the tenant', () => {
      expect(booked.status, 'job status').toBe('scheduled');
      expect(booked.appointments, 'visits').toHaveLength(1);
      const [first] = booked.appointments;
      expect(first).toMatchObject({ sequence: 1, status: 'unassigned', date: job.date, durationMinutes: job.durationMinutes, technicians: [] });
      expect(localDateTime(first.start), 'visit start').toBe(`${job.date} ${job.startTime}`);
      for (const [label, moment] of [['start', first.start], ['end', first.end]]) {
        expect(localDate(new Date(moment)), `visit ${label} date in ${env.timezoneId}`).toBe(job.date);
        expect(localDate(new Date(moment), TENANT_TIME_ZONE), `visit ${label} date in ${TENANT_TIME_ZONE}`).toBe(job.date);
      }
      return first;
    });
    const visitNumber = `#${booked.number}-1`;
    testInfo.annotations.push({
      type: 'created-visit',
      description: `${visitNumber} (${visit.id}) on ${job.date} at ${job.startTime} (${env.timezoneId}), kept in QA`,
    });

    const jobPage = new JobPage(page, booked.id);
    await test.step('Booking opens the new job', async () => {
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(jobPage.path)}$`));
      await expect(jobPage.heading).toHaveText(new RegExp(`^#${booked.number}: `));
      await expect(jobPage.status('Scheduled')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    await test.step("Turn off the job's notifications", async () => {
      const response = await jobPage.turnOffJobNotifications();
      expect(response.status(), 'PATCH /api/v1/jobs/<id>/notifications').toBe(200);
      expect(response.request().postDataJSON()).toMatchObject({ enabled: false });
      await expect(jobPage.toast('Notifications off for this job')).toBeVisible();
      await expect(jobPage.jobNotificationsSwitch).not.toBeChecked();
      await expect(jobPage.jobNotificationsHint('Silenced for this job only.')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    const card = jobPage.visitCard(visitNumber, visit.id);
    const technicianId = technician.id;

    const assigned = await test.step(`Assign ${TECHNICIAN} on the Appointments tab`, async () => {
      await jobPage.tab('Appointments').click();
      await expect(card.status('Scheduled')).toBeVisible();
      await expect(card.root.getByText('Unassigned', { exact: true })).toBeVisible();
      const response = await card.assign(TECHNICIAN);
      expect(response.status(), 'POST /api/v1/appointments/<id>/technicians').toBe(201);
      await expect(jobPage.toast('Technicians updated')).toBeVisible();
      await card.closeTechnicianList();
      return response;
    });

    await test.step('Assigned: the job stays Scheduled, the visit is assigned', async () => {
      expect(assigned.request().postDataJSON()).toMatchObject({ technicianIds: [technicianId] });
      const data = (await assigned.json()).data;
      expectStatuses(data, { job: 'scheduled', visit: 'assigned', technician: 'scheduled' }, technicianId);
      const [saved] = data.appointments;
      expect(saved.technicians, "the visit's technicians").toEqual([expect.objectContaining({ id: technicianId, label: TECHNICIAN })]);
      // Not on a meal break and not on another visit at this time.
      expect(saved.crew[0]).toMatchObject({ onMealBreak: false, busyElsewhere: null });
      await expect(jobPage.status('Scheduled')).toBeVisible();
      await expect(card.status('Scheduled')).toBeVisible();
      await expect(card.technicianStatus(TECHNICIAN, 'Scheduled')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    const dispatched = await test.step(`Dispatch ${TECHNICIAN}`, async () => {
      const response = await card.dispatch(TECHNICIAN);
      expect(response.status(), 'POST /api/v1/appointments/<id>/dispatch').toBe(201);
      await expect(jobPage.toast('Dispatched')).toBeVisible();
      return response;
    });

    await test.step('Dispatched: the job (shown In Progress) and the visit are dispatched', async () => {
      expect(dispatched.request().postDataJSON()).toMatchObject({ technicianIds: [technicianId] });
      expectStatuses((await dispatched.json()).data, { job: 'dispatched', visit: 'dispatched', technician: 'dispatched' }, technicianId);
      await expect(jobPage.status('In Progress')).toBeVisible();
      await expect(card.status('Dispatched')).toBeVisible();
      await expect(card.technicianStatus(TECHNICIAN, 'Dispatched')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    const arrived = await test.step(`Mark ${TECHNICIAN} as arrived`, async () => {
      const response = await card.arrive(TECHNICIAN);
      expect(response.status(), 'POST /api/v1/appointments/<id>/arrive').toBe(201);
      await expect(jobPage.toast('Marked as arrived')).toBeVisible();
      return response;
    });

    await test.step('Arrived: the job (shown In Progress) and the visit are working', async () => {
      expect(arrived.request().postDataJSON()).toMatchObject({ technicianIds: [technicianId] });
      expectStatuses((await arrived.json()).data, { job: 'working', visit: 'working', technician: 'working' }, technicianId);
      await expect(jobPage.status('In Progress')).toBeVisible();
      await expect(card.status('Working')).toBeVisible();
      await expect(card.technicianStatus(TECHNICIAN, 'Working')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    await test.step(`After a reload, the job and the visit are working and ${TECHNICIAN} is clocked in`, async () => {
      const [technicians, loaded] = await Promise.all([waitForTechnicians(page), jobPage.open()]);
      await monitor.waitForApiToSettle();
      expect(loaded.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      expectStatuses((await loaded.json()).data, { job: 'working', visit: 'working', technician: 'working' }, technicianId);
      const current = await technicianIn(technicians);
      testInfo.annotations.push({ type: 'technician-clock-after-arrive', description: `${TECHNICIAN}: ${clockState(current)}` });
      expect(current.clockedInAt, `${TECHNICIAN} clocked in by Arrive (clockedInAt)`).toEqual(expect.any(String));
      await expect(jobPage.status('In Progress')).toBeVisible();
      await jobPage.tab('Appointments').click();
      await expect(card.status('Working')).toBeVisible();
      await expect(card.technicianStatus(TECHNICIAN, 'Working')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    const completed = await test.step('Complete the job with Job Actions > Complete Job, keeping the pre-filled values', async () => {
      // The visit isn't Done, so the app asks first. It is Working, so nothing is marked Unused.
      const confirmation = await jobPage.openCompleteJob();
      await expect(confirmation.root).toContainText('There is 1 appointment that is not yet Done.');
      await expect(confirmation.root).not.toContainText('Unused');
      await expect(confirmation.unassignTechniciansCheckbox).not.toBeChecked();
      const panel = await confirmation.continueToPanel();
      await expect(panel.invoiceNumberInput).toHaveValue(String(booked.number));
      await expect(panel.invoiceDateInput).toHaveValue(job.date);
      await expect(panel.dateCompletedInput).not.toHaveValue('');
      await expect(panel.timeCompletedInput).not.toHaveValue('');
      const response = await panel.complete();
      expect(response.status(), 'POST /api/v1/jobs/<id>/complete').toBe(201);
      await expect(jobPage.jobCompletedToast).toBeVisible();
      await expect(panel.root).toBeHidden();
      await monitor.waitForApiToSettle();
      return response;
    });

    await test.step('The request sends the pre-filled invoice values', () => {
      expect(completed.request().postDataJSON()).toMatchObject({
        invoice: {
          displayNumber: String(booked.number),
          invoiceDate: job.date,
          completedAt: expect.any(String),
          taxZoneId: null,
          customerPo: job.customerPo,
          excludeFromPayroll: false,
        },
      });
    });

    await test.step('Completed: the job is completed and the visit done', async () => {
      const data = (await completed.json()).data;
      expect(data).toMatchObject({ id: booked.id, number: booked.number, completedAt: expect.any(String) });
      expectStatuses(data, { job: 'completed', visit: 'done', technician: 'done' }, technicianId);
    });

    const invoice = await test.step('After a reload, the job is Completed, the visit Done and the invoice $0', async () => {
      const [invoiceResponse, technicians, loaded] = await Promise.all([jobPage.waitForInvoice(), waitForTechnicians(page), jobPage.open()]);
      await monitor.waitForApiToSettle();
      expect(loaded.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      const saved = (await loaded.json()).data;
      expect(saved).toMatchObject({ completedAt: expect.any(String), notificationsEnabled: false });
      expectStatuses(saved, { job: 'completed', visit: 'done', technician: 'done' }, technicianId);

      expect(invoiceResponse.status(), 'GET /api/v1/jobs/<id>/invoice').toBe(200);
      const data = (await invoiceResponse.json()).data;
      expect(data).toMatchObject({ jobId: booked.id, displayNumber: String(booked.number), invoiceDate: job.date });
      expect(data.totals, 'invoice totals in cents').toMatchObject({ total: 0, paid: 0, balance: 0 });

      // Noted only: Complete Job left the technician clocked in on 8 Dec 2026.
      const current = await technicianIn(technicians);
      testInfo.annotations.push({ type: 'technician-clock-after-complete', description: `${TECHNICIAN}: ${clockState(current)} (not checked)` });

      await expect(jobPage.status('Completed')).toBeVisible();
      await jobPage.tab('Appointments').click();
      await expect(card.status('Done')).toBeVisible();
      await expect(card.technicianStatus(TECHNICIAN, 'Done')).toBeVisible();
      await monitor.waitForApiToSettle();
      return data;
    });
    testInfo.annotations.push({
      type: 'created-invoice',
      description: `#${invoice.displayNumber} (${invoice.id}) $0.00 for job #${booked.number}, kept in QA`,
    });

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
