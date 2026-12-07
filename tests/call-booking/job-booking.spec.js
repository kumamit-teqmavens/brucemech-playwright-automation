// Scenario 2: Call Booking > Book job books a job from the call card, for a
// customer the test creates first with New Customer (Scenario 1's flow).
// Explored by hand on 30 Nov 2026 on the automation tenant, where that
// exploration booked job #1000 for customer #1010. It needs the tenant's job
// type "AUTO Service Call" (README > Environments).
//
// The customer and the job are kept in QA (the job stays Scheduled, a week
// ahead): cleanup waits until cancelling has been checked. The test notes them
// as "created-customer" and "created-job". No technician is assigned and
// "Send booking confirmation" stays unticked, because both make the app
// message people.
const { test, expect } = require('../../fixtures');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { JobPage } = require('../../pages/JobPage');
const { residentialCustomer, addressLine } = require('../../data/customers');
const { serviceCall, localDateTime, dateLabel, timeRangeLabel } = require('../../data/jobs');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Tag names in alphabetical order, ignoring ids and colours. */
const tagNames = tags => tags.map(tag => tag.name).sort();

/**
 * A visit's card on the job's Appointments tab, by its number ("#1021-1").
 * Since a build first seen on 4 Dec 2026 each visit is a card:
 * - a header row: number, status, "1 of 1", Assign, Edit and ⋮;
 * - a list (dl): Start Date, Start Time, End Time, Duration;
 * - a technician line, "Unassigned" when no technician is assigned.
 * JobPage.visit() returns only the header row, so the card is found as the
 * parent of its list instead.
 */
function visitCard(jobPage, number) {
  return jobPage
    .section(/^\d+ visits?$/)
    .locator('dl')
    .locator('..')
    .filter({ has: jobPage.page.getByText(number, { exact: true }) });
}

/** A value in a visit card's list: "Start Date", "Start Time", "End Time" or "Duration". */
function visitValue(card, label) {
  return card
    .locator('dl > div')
    .filter({ has: card.page().getByRole('term').filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) }) })
    .getByRole('definition');
}

/**
 * The booking's one visit: at the date and time entered (in the browser's
 * time zone), as long as the job type's duration, with no technician.
 */
function expectOneVisit(appointments, job) {
  expect(appointments, 'appointments').toHaveLength(1);
  const [visit] = appointments;
  expect(visit).toMatchObject({ sequence: 1, status: 'unassigned', durationMinutes: job.durationMinutes, technicians: [] });
  expect(localDateTime(visit.start), 'appointment start').toBe(`${job.date} ${job.startTime}`);
  expect(Date.parse(visit.end) - Date.parse(visit.start), 'appointment length in ms').toBe(job.durationMinutes * 60_000);
}

test.describe('Call Booking', { tag: '@call-booking' }, () => {
  test('Book job books a job for a new customer', async ({ page, monitor, testData }, testInfo) => {
    const callBooking = new CallBookingPage(page);
    await callBooking.open();
    await monitor.waitForApiToSettle();

    const customerData = residentialCustomer(testData, {
      phone: await test.step('Find a phone number no location has', () => callBooking.findUnusedPhone(() => testData.phone())),
    });
    const { customer, location } = await test.step('Create the customer with New Customer', async () => {
      const panel = await callBooking.openNewCustomer();
      await panel.fillSameAsTenant(customerData);
      const response = await panel.create();
      expect(response.status(), 'POST /api/v1/customers').toBe(201);
      return (await response.json()).data;
    });
    testInfo.annotations.push({ type: 'created-customer', description: `#${customer.number} (${customer.id}) "${customerData.name}", kept in QA` });
    await expect(callBooking.locationResult(customerData.name, customerData.address)).toHaveAttribute('aria-pressed', 'true');

    const job = serviceCall(testData);
    const form = callBooking.jobDetails;

    await test.step('Book job stays disabled until Job Type, Business Unit and Start Date are set', async () => {
      await expect(form.bookJobButton).toBeDisabled();
      await form.choose(form.jobTypeSelect, job.jobType);
      await form.choose(form.businessUnitSelect, job.businessUnit);
      await expect(form.bookJobButton).toBeDisabled();
      await form.startDateInput.fill(job.date);
      await expect(form.bookJobButton).toBeEnabled();
    });
    await test.step('Fill in priority, start time, PO and summary', () => form.fillDetails(job));
    // The form starts with a tag ("Potential Member" on 30 Nov 2026). Why isn't
    // confirmed, so the test only checks that booking keeps the tags shown.
    const tags = (await form.tags()).sort();

    const response = await test.step('Book the job', () => form.book());
    expect(response.status(), 'POST /api/v1/calls/book').toBe(201);
    const booked = (await response.json()).data;
    testInfo.annotations.push({ type: 'created-job', description: `#${booked.number} (${booked.id}) for "${customerData.name}", kept in QA` });

    const expectedJob = {
      id: booked.id,
      number: booked.number,
      status: 'scheduled',
      priority: job.priority.toLowerCase(),
      customerId: customer.id,
      locationId: location.id,
      locationAddress: addressLine(customerData.address),
      jobType: { label: job.jobType },
      businessUnit: { label: job.businessUnit },
      summary: job.summary,
      customerPo: job.customerPo,
      isFake: false,
    };

    await test.step('The request sent no technician and no booking confirmation', () => {
      expect(response.request().postDataJSON()).toMatchObject({
        customerId: customer.id,
        locationId: location.id,
        date: job.date,
        startTime: job.startTime,
        technicianIds: [],
        sendConfirmation: false,
      });
    });

    await test.step('The response holds the booked job', () => {
      expect(booked.number, 'job number').toEqual(expect.any(Number));
      expect(booked).toMatchObject(expectedJob);
      expect(tagNames(booked.tags), 'tags').toEqual(tags);
      expectOneVisit(booked.appointments, job);
    });

    const jobPage = new JobPage(page, booked.id);
    await test.step('Booking opens the new job', async () => {
      await expect(callBooking.jobBookedToast).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(jobPage.path)}$`));
      await expect(jobPage.heading).toHaveText(new RegExp(`^#${booked.number}: ${escapeRegExp(job.jobType)}\\b`));
      // Let the page finish loading before the reload, so a failure there is
      // caught by expectHealthy() rather than cut off.
      await monitor.waitForApiToSettle();
    });

    await test.step('After a reload, the job is saved as booked', async () => {
      const loaded = await jobPage.open();
      await monitor.waitForApiToSettle();
      expect(loaded.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      const saved = (await loaded.json()).data;
      expect(saved).toMatchObject(expectedJob);
      expect(tagNames(saved.tags), 'tags').toEqual(tags);
      expectOneVisit(saved.appointments, job);
    });

    await test.step('The job page shows the booking', async () => {
      await expect(jobPage.heading).toHaveText(new RegExp(`^#${booked.number}: ${escapeRegExp(job.jobType)}\\b`));
      await expect(jobPage.status('Scheduled')).toBeVisible();
      await expect(jobPage.link(customerData.name)).toBeVisible();
      await expect(jobPage.link(addressLine(customerData.address))).toBeVisible();
      for (const tag of tags) await expect(jobPage.tag(tag)).toBeVisible();
      await expect(jobPage.detail('Business unit')).toHaveText(job.businessUnit);
      await expect(jobPage.detail('Job type')).toHaveText(job.jobType);
      await expect(jobPage.detail('Priority')).toHaveText(job.priority);
      await expect(jobPage.detail('Customer PO')).toHaveText(job.customerPo);
      await expect(jobPage.section('Job summary')).toContainText(job.summary);
    });

    await test.step('The Appointments tab shows the visit', async () => {
      await jobPage.tab('Appointments').click();
      const visit = visitCard(jobPage, `#${booked.number}-1`);
      await expect(visit).toHaveCount(1);
      // The card writes the time range as two values: "10:00 AM" and "12:00 PM".
      const [startTimeLabel, endTimeLabel] = timeRangeLabel(job.startTime, job.durationMinutes).split(' – ');
      await expect(visitValue(visit, 'Start Date')).toHaveText(dateLabel(job.date));
      await expect(visitValue(visit, 'Start Time')).toHaveText(startTimeLabel);
      await expect(visitValue(visit, 'End Time')).toHaveText(endTimeLabel);
      await expect(visit.getByText('Unassigned', { exact: true })).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
