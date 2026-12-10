// Scenario 10: rescheduling a visit and adding a return visit. The test creates
// its own customer (Scenario 1's flow, with Job Notifications off on both
// contacts), books a service call for it a week ahead (Scenario 2's flow: no
// technician, no booking confirmation) and turns the job's notifications off.
// Then, on the job's Appointments tab:
// - the visit's Edit appointment panel starts with the booked date and time;
//   Save Changes waits for a change, and Delete is disabled while the job has
//   one visit;
// - an end time before the start time is refused at once (Save Changes stays
//   disabled), and an empty start time on Save Changes, without a request;
// - the visit is moved to the next day, 14:00 to 16:30, with special
//   instructions: PATCH /api/v1/appointments/<id> updates the same visit;
// - Add Appointment adds a return visit a week later at 09:00 with special
//   instructions (POST /api/v1/jobs/<id>/appointments), and its booking
//   confirmation box is disabled;
// - the job then counts two visits ("1 of 2", "2 of 2"), and Delete is
//   enabled. The test never clicks it;
// - after a reload the job holds both visits as saved, its History has one
//   appointment.rescheduled and one appointment.added event, and the
//   Schedule's GET /api/v1/appointments lists both visits at their new times.
// Explored by hand on 10 Dec 2026 on the automation tenant (customer #1102,
// job #1048, visits #1048-1 and #1048-2).
//
// Every run keeps in the tenant a customer and a job with two visits, both
// Scheduled with no technician: one about a week ahead and one about two weeks
// ahead. They are noted as "created-customer", "created-job" and
// "created-visit" (twice). The visits show on the Schedule and in the Dispatch
// board's Unassigned list.
//
// Nothing is sent: the tenant's Customer and Technician Notifications are all
// off (README > Environments), both contacts and the job have Job
// Notifications off, and no technician is assigned. The edit panel has no
// booking confirmation box; the Add appointment panel's box is disabled, which
// the test checks along with the request's sendConfirmation. The test never
// clicks Delete, Assign, Now or the visit's Appointment actions.
//
// Not covered: arrival windows, technicians, deleting a visit, the end date
// check ("Start Date cannot occur after End Date."), the History tab's
// wording (its dates follow the browser's locale), and the Schedule's
// calendar blocks (busy slots fold visits into "+N overlapping").
const { test, expect } = require('../../fixtures');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { JobPage } = require('../../pages/JobPage');
const { SchedulePage } = require('../../pages/SchedulePage');
const { residentialCustomer } = require('../../data/customers');
const { JOB_TYPE, localDate, localDateTime, dateLabel, timeRangeLabel } = require('../../data/jobs');
const { TENANT_TIME_ZONE } = require('../../data/dispatch');
const { APPOINTMENT_TEXT, APPOINTMENT_EVENTS, appointmentCountLabel, visitsHeading, durationLabel, visitPlan } = require('../../data/visits');
const { API } = require('../../config/constants');
const env = require('../../config/env');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Each contact's kind and Job Notifications flag (doNotContact), by kind. */
const notificationFlags = contacts =>
  contacts.map(({ kind, doNotContact }) => ({ kind, doNotContact })).sort((a, b) => a.kind.localeCompare(b.kind));

/** Both contacts (mobile phone and email) saved with Job Notifications off. */
const NOTIFICATIONS_OFF = [
  { kind: 'email', doNotContact: true },
  { kind: 'mobile', doNotContact: true },
];

/** A job's visits in sequence order. */
const bySequence = visits => [...visits].sort((a, b) => a.sequence - b.sequence);

/** The Appointments tab's name with its count badge: "Appointments 2". */
const appointmentsTabName = count => new RegExp(`^Appointments\\s*${count}$`);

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

/**
 * Collects the requests the page sends with `method` to `path` until stop().
 * The PageMonitor only records failed calls, so this shows that a refused
 * save sent nothing.
 */
function recordRequests(page, method, path) {
  const sent = [];
  const listener = request => {
    if (request.method() === method && new URL(request.url()).pathname === path) sent.push(`${method} ${path}`);
  };
  page.on('request', listener);
  return { sent, stop: () => page.off('request', listener) };
}

/**
 * A visit from the API, as the test set it: its sequence, no technician, its
 * length, its special instructions (when given), and its start at `date`
 * `startTime` in the browser's time zone. The API dates a visit in the
 * tenant's time zone (10 Dec 2026), so its `date` is worked out from its start.
 */
function expectVisit(visit, { sequence, date, startTime, durationMinutes, instructions }, label) {
  expect(visit, label).toMatchObject({
    sequence,
    status: 'unassigned',
    durationMinutes,
    technicians: [],
    ...(instructions === undefined ? {} : { specialInstructions: instructions }),
  });
  expect(localDateTime(visit.start), `${label}: start, in the browser's time zone`).toBe(`${date} ${startTime}`);
  expect(Date.parse(visit.end) - Date.parse(visit.start), `${label}: length in ms`).toBe(durationMinutes * 60_000);
  expect(visit.date, `${label}: date in the tenant's time zone (${TENANT_TIME_ZONE})`).toBe(localDate(new Date(visit.start), TENANT_TIME_ZONE));
}

/**
 * A visit's card on the Appointments tab: its place among the job's visits
 * ("1 of 2"), status, date, times, length, special instructions (when given)
 * and no technician.
 */
async function expectCard(card, { date, startTime, durationMinutes, instructions }, position) {
  // The card writes the time range as two values: "2:00 PM" and "4:30 PM".
  const [startTimeLabel, endTimeLabel] = timeRangeLabel(startTime, durationMinutes).split(' – ');
  await expect(card.position).toHaveText(position);
  await expect(card.status('Scheduled')).toBeVisible();
  await expect(card.value('Start Date')).toHaveText(dateLabel(date));
  await expect(card.value('Start Time')).toHaveText(startTimeLabel);
  await expect(card.value('End Time')).toHaveText(endTimeLabel);
  await expect(card.value('Duration')).toHaveText(durationLabel(durationMinutes));
  if (instructions !== undefined) await expect(card.root.getByText(instructions, { exact: true })).toBeVisible();
  await expect(card.root.getByText('Unassigned', { exact: true })).toBeVisible();
}

test.describe('Visits', { tag: '@visits' }, () => {
  test('Reschedule a visit and add a return visit', async ({ page, monitor, testData }, testInfo) => {
    // Call Booking, the job page through two panels, two saves and a reload, then the Schedule over a few weeks.
    test.slow();

    const { job, invalidEndTime, reschedule, returnVisit } = visitPlan(testData);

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

    const booked = await test.step(`Book a service call for ${job.date} at ${job.startTime}, with no technician and no booking confirmation`, async () => {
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

    const firstVisit = await test.step('The job has one unassigned visit, as booked', () => {
      expect(booked.status, 'job status').toBe('scheduled');
      expect(booked.appointments, 'visits').toHaveLength(1);
      const [visit] = booked.appointments;
      expectVisit(visit, { sequence: 1, date: job.date, startTime: job.startTime, durationMinutes: job.durationMinutes }, 'the booked visit');
      return visit;
    });
    const firstNumber = `#${booked.number}-1`;
    testInfo.annotations.push({
      type: 'created-visit',
      description: `${firstNumber} (${firstVisit.id}) booked for ${job.date} ${job.startTime} (${env.timezoneId}); the test moves it. Kept in QA`,
    });

    const jobPage = new JobPage(page, booked.id);
    await test.step('Booking opens the new job', async () => {
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(jobPage.path)}$`));
      await expect(jobPage.heading).toHaveText(new RegExp(`^#${booked.number}: `));
      await expect(jobPage.status('Scheduled')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    await test.step("Turn off the job's notifications", () => turnOffJobNotifications(jobPage, monitor));

    // The panels send the browser's time zone with each date and time (10 Dec 2026).
    const browserTimeZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);

    const firstCard = jobPage.visitCard(firstNumber, firstVisit.id);
    await test.step('The Appointments tab shows the visit, and the header counts one', async () => {
      await jobPage.tab('Appointments').click();
      await expect(jobPage.appointmentCount).toHaveText(appointmentCountLabel(1));
      await expect(jobPage.tab('Appointments')).toHaveAccessibleName(appointmentsTabName(1));
      await expect(jobPage.section(visitsHeading(1))).toBeVisible();
      await expectCard(firstCard, job, '1 of 1');
      await monitor.waitForApiToSettle();
    });

    const editPanel = await test.step('Edit appointment starts with the booked visit; Save Changes waits for a change and Delete is disabled', async () => {
      const panel = await firstCard.openEdit();
      await expect(panel.titleText).toHaveText(APPOINTMENT_TEXT.editTitle(firstNumber));
      await expect(panel.subtitle(APPOINTMENT_TEXT.editSubtitle)).toBeVisible();
      await expect(panel.startDateInput).toHaveValue(job.date);
      await expect(panel.startTimeInput).toHaveValue(job.startTime);
      await expect(panel.editEndTimeCheckbox).not.toBeChecked();
      await expect(panel.endTimeInput).toBeHidden();
      await expect(panel.instructionsInput).toHaveValue('');
      await expect(panel.unassigned).toBeVisible();
      // The edit panel has no booking confirmation box (10 Dec 2026).
      await expect(panel.sendConfirmationCheckbox).toHaveCount(0);
      await expect(panel.saveChangesButton, 'Save Changes before anything changes').toBeDisabled();
      // A job keeps at least one visit, and Delete's title says so. Never clicked.
      await expect(panel.deleteButton).toBeDisabled();
      await expect(panel.deleteButton).toHaveAttribute('title', APPOINTMENT_TEXT.deleteDisabledReason);
      return panel;
    });

    // Neither refused save may send the visit's PATCH.
    const refusedSaves = recordRequests(page, 'PATCH', `${API.appointments}/${firstVisit.id}`);

    await test.step(`An end time before the start time (${invalidEndTime}) is refused at once, and Save Changes stays disabled`, async () => {
      await editPanel.editEndTimeCheckbox.check();
      // Ticked, the end fields start with the visit's end.
      await expect(editPanel.endDateInput).toHaveValue(job.date);
      await expect(editPanel.endTimeInput).toHaveValue(job.endTime);
      await editPanel.endTimeInput.fill(invalidEndTime);
      await expect(editPanel.message(APPOINTMENT_TEXT.endBeforeStart)).toBeVisible();
      await expect(editPanel.endTimeInput).toHaveAttribute('aria-invalid', 'true');
      await expect(editPanel.saveChangesButton).toBeDisabled();
    });

    await test.step('An empty start time is refused on Save Changes, without a request', async () => {
      await editPanel.endTimeInput.fill(job.endTime);
      await expect(editPanel.message(APPOINTMENT_TEXT.endBeforeStart)).toBeHidden();
      await editPanel.startTimeInput.fill('');
      // Save Changes stays enabled with no start time; the problem shows on the click (10 Dec 2026).
      await expect(editPanel.saveChangesButton).toBeEnabled();
      await editPanel.saveChangesButton.click();
      await expect(editPanel.message(APPOINTMENT_TEXT.startTimeRequired)).toBeVisible();
      await expect(editPanel.startTimeInput).toHaveAttribute('aria-invalid', 'true');
      await expect(editPanel.root).toBeVisible();
      await monitor.waitForApiToSettle();
      expect(refusedSaves.sent, 'PATCH requests for the visit, from the refused saves').toEqual([]);
    });
    refusedSaves.stop();

    const rescheduled = await test.step(
      `Move the visit to ${reschedule.date}, ${reschedule.startTime} to ${reschedule.endTime}, with special instructions`,
      async () => {
        // The end date first, so the end never comes before the start.
        await editPanel.endDateInput.fill(reschedule.date);
        await editPanel.endTimeInput.fill(reschedule.endTime);
        await editPanel.startDateInput.fill(reschedule.date);
        await editPanel.startTimeInput.fill(reschedule.startTime);
        await editPanel.instructionsInput.fill(reschedule.instructions);
        await expect(editPanel.saveChangesButton).toBeEnabled();
        const response = await editPanel.saveChanges();
        expect(response.status(), 'PATCH /api/v1/appointments/<id>').toBe(200);
        await expect(jobPage.toast(APPOINTMENT_TEXT.updatedToast)).toBeVisible();
        await expect(editPanel.root).toBeHidden();
        return response;
      },
    );

    await test.step("The request changes the same visit: its date, start time, length and instructions, with the browser's time zone", () => {
      expect(new URL(rescheduled.url()).pathname, 'the PATCH path').toBe(`${API.appointments}/${firstVisit.id}`);
      expect(rescheduled.request().postDataJSON()).toMatchObject({
        date: reschedule.date,
        startTime: reschedule.startTime,
        durationMinutes: reschedule.durationMinutes,
        timeZone: browserTimeZone,
        technicianIds: [],
        specialInstructions: reschedule.instructions,
      });
    });

    const moved = await test.step('The response holds the job with the same one visit, moved', async () => {
      const data = (await rescheduled.json()).data;
      expect(data.id, 'the job in the response').toBe(booked.id);
      expect(data.appointments, 'visits').toHaveLength(1);
      const [visit] = data.appointments;
      expect(visit.id, "the visit's id").toBe(firstVisit.id);
      expectVisit(visit, { sequence: 1, ...reschedule }, 'the moved visit');
      return visit;
    });

    await test.step('The card shows the new date, times, length and instructions', async () => {
      await expectCard(firstCard, reschedule, '1 of 1');
      await monitor.waitForApiToSettle();
    });

    const addPanel = await test.step('Add Appointment opens an empty panel for the job, with the booking confirmation box disabled', async () => {
      // Checked before the panel opens: the job says booking confirmations are off (10 Dec 2026), like the box below.
      expect((await rescheduled.json()).data.bookingConfirmationsOn, "the job's bookingConfirmationsOn").toBe(false);
      const panel = await jobPage.openAddAppointment();
      await expect(panel.titleText).toHaveText(APPOINTMENT_TEXT.addTitle);
      await expect(panel.subtitle(APPOINTMENT_TEXT.addSubtitle(booked.number))).toBeVisible();
      // The start date starts as today, in the browser's time zone.
      await expect(panel.startDateInput).toHaveValue(localDate(new Date()));
      await expect(panel.startTimeInput).toHaveValue('');
      await expect(panel.editEndTimeCheckbox).not.toBeChecked();
      await expect(panel.instructionsInput).toHaveValue('');
      await expect(panel.unassigned).toBeVisible();
      // The tenant's booking confirmation texts are off (README > Environments), so the box can't be ticked.
      await expect(panel.sendConfirmationCheckbox).toBeDisabled();
      await expect(panel.sendConfirmationCheckbox).not.toBeChecked();
      await expect(panel.message(APPOINTMENT_TEXT.confirmationTextsOff)).toBeVisible();
      await expect(panel.deleteButton).toHaveCount(0);
      return panel;
    });

    const added = await test.step(`Schedule a return visit for ${returnVisit.date} at ${returnVisit.startTime}, with special instructions`, async () => {
      await addPanel.startDateInput.fill(returnVisit.date);
      await addPanel.startTimeInput.fill(returnVisit.startTime);
      await addPanel.instructionsInput.fill(returnVisit.instructions);
      await expect(addPanel.sendConfirmationCheckbox).not.toBeChecked();
      const response = await addPanel.scheduleAppointment();
      expect(response.status(), 'POST /api/v1/jobs/<id>/appointments').toBe(201);
      await expect(jobPage.toast(APPOINTMENT_TEXT.addedToast)).toBeVisible();
      await expect(addPanel.root).toBeHidden();
      return response;
    });

    await test.step('The request adds a visit with no technician, no length of its own and no booking confirmation', () => {
      expect(added.request().postDataJSON()).toMatchObject({
        date: returnVisit.date,
        startTime: returnVisit.startTime,
        arrivalWindowId: null,
        durationMinutes: null,
        timeZone: browserTimeZone,
        technicianIds: [],
        specialInstructions: returnVisit.instructions,
        sendConfirmation: false,
      });
    });

    const second = await test.step("The response holds both visits: the moved one as saved, and the return visit with the job type's length", async () => {
      const data = (await added.json()).data;
      expect(data.id, 'the job in the response').toBe(booked.id);
      expect(data.counts, "the job's counts").toMatchObject({ appointments: 2 });
      expect(data.appointments, 'visits').toHaveLength(2);
      const [first, next] = bySequence(data.appointments);
      expect(first.id, "the first visit's id").toBe(firstVisit.id);
      expect(first.start, "the first visit's start").toBe(moved.start);
      expectVisit(first, { sequence: 1, ...reschedule }, 'the moved visit');
      expect(next.id, "the return visit's id").not.toBe(firstVisit.id);
      expectVisit(next, { sequence: 2, ...returnVisit }, 'the return visit');
      expect(next.confirmedAt, "the return visit's booking confirmation (confirmedAt)").toBeNull();
      return next;
    });
    const secondNumber = `#${booked.number}-2`;
    testInfo.annotations.push({
      type: 'created-visit',
      description: `${secondNumber} (${second.id}) on ${returnVisit.date} at ${returnVisit.startTime} (${env.timezoneId}), kept in QA`,
    });

    const secondCard = jobPage.visitCard(secondNumber, second.id);
    await test.step('The job counts two visits, and each card shows its own', async () => {
      await expect(jobPage.appointmentCount).toHaveText(appointmentCountLabel(2));
      await expect(jobPage.tab('Appointments')).toHaveAccessibleName(appointmentsTabName(2));
      await expect(jobPage.section(visitsHeading(2))).toBeVisible();
      await expectCard(firstCard, reschedule, '1 of 2');
      await expectCard(secondCard, returnVisit, '2 of 2');
      await monitor.waitForApiToSettle();
    });

    await test.step('With two visits, Delete is enabled in Edit appointment (not clicked), which shows the moved visit as saved', async () => {
      const panel = await firstCard.openEdit();
      await expect(panel.deleteButton).toBeEnabled();
      await expect(panel.startDateInput).toHaveValue(reschedule.date);
      await expect(panel.startTimeInput).toHaveValue(reschedule.startTime);
      await expect(panel.instructionsInput).toHaveValue(reschedule.instructions);
      await expect(panel.saveChangesButton).toBeDisabled();
      await panel.cancel();
    });

    await test.step('After a reload, the job holds both visits as saved', async () => {
      const response = await jobPage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      const saved = (await response.json()).data;
      expect(saved).toMatchObject({ id: booked.id, status: 'scheduled', notificationsEnabled: false });
      expect(saved.appointments, 'visits').toHaveLength(2);
      const [first, next] = bySequence(saved.appointments);
      expect(first.id, "the first visit's id").toBe(firstVisit.id);
      expectVisit(first, { sequence: 1, ...reschedule }, 'the moved visit');
      expect(next.id, "the return visit's id").toBe(second.id);
      expectVisit(next, { sequence: 2, ...returnVisit }, 'the return visit');
      await expect(jobPage.appointmentCount).toHaveText(appointmentCountLabel(2));
    });

    await test.step('The History has one appointment.rescheduled event and one appointment.added event', async () => {
      const [response] = await Promise.all([jobPage.waitForEvents(), jobPage.tab('History').click()]);
      expect(response.status(), 'GET /api/v1/jobs/<id>/events').toBe(200);
      const events = (await response.json()).data;

      const reschedules = events.filter(event => event.kind === APPOINTMENT_EVENTS.rescheduled);
      expect(reschedules, `${APPOINTMENT_EVENTS.rescheduled} events`).toHaveLength(1);
      const [{ appointmentId: movedId, detail: movedDetail }] = reschedules;
      expect(movedId, `the ${APPOINTMENT_EVENTS.rescheduled} event's visit`).toBe(firstVisit.id);
      expect(movedDetail).toMatchObject({ sequence: 1, timeZone: browserTimeZone });
      expect(Date.parse(movedDetail.fromStartAt), 'moved from the booked start').toBe(Date.parse(firstVisit.start));
      expect(Date.parse(movedDetail.startAt), 'moved to the new start').toBe(Date.parse(moved.start));

      const additions = events.filter(event => event.kind === APPOINTMENT_EVENTS.added);
      expect(additions, `${APPOINTMENT_EVENTS.added} events`).toHaveLength(1);
      const [{ appointmentId: addedId, detail: addedDetail }] = additions;
      expect(addedId, `the ${APPOINTMENT_EVENTS.added} event's visit`).toBe(second.id);
      expect(addedDetail).toMatchObject({ sequence: 2, timeZone: browserTimeZone });
      expect(Date.parse(addedDetail.startAt), "the return visit's start").toBe(Date.parse(second.start));
      await monitor.waitForApiToSettle();
    });

    const schedule = new SchedulePage(page);
    let week = await test.step('Open the Schedule', async () => {
      const response = await schedule.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/appointments').toBe(200);
      return response;
    });

    for (const [label, visit, planned] of [
      ['the moved visit', moved, { sequence: 1, ...reschedule }],
      ['the return visit', second, { sequence: 2, ...returnVisit }],
    ]) {
      week = await test.step(`The Schedule's week of ${planned.date} lists ${label} at its new time`, async () => {
        const response = await schedule.showWeekOf(planned.date, week);
        await monitor.waitForApiToSettle();
        expect(response.status(), 'GET /api/v1/appointments').toBe(200);
        // The week's dates are the browser's, as the request says.
        expect(new URL(response.url()).searchParams.get('timeZone'), "the Schedule request's time zone").toBe(browserTimeZone);
        const rows = (await response.json()).data.filter(row => row.id === visit.id);
        expect(rows, `rows for ${label}`).toHaveLength(1);
        const [row] = rows;
        expect(row).toMatchObject({
          jobId: booked.id,
          jobNumber: booked.number,
          sequence: planned.sequence,
          status: 'unassigned',
          date: visit.date,
          technicianIds: [],
          specialInstructions: planned.instructions,
          jobTypeName: JOB_TYPE.name,
          confirmed: false,
        });
        expect(Date.parse(row.start), `${label}: start`).toBe(Date.parse(visit.start));
        expect(Date.parse(row.end), `${label}: end`).toBe(Date.parse(visit.end));
        expect(row.alerts, `${label}: alerts`).toContain('unassigned');
        return response;
      });
    }

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
