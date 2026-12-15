// Scenario 12: projects. The test creates its own customer (Scenario 1's flow,
// with Job Notifications off on both contacts), books a service call for it
// (Scenario 2's flow: no technician, no booking confirmation) and turns the
// job's notifications off. Then:
// - the customer page's Create Project asks first, with the customer's one
//   service location chosen, and Next creates the project (POST
//   /api/v1/customers/<id>/projects with only the location's id) and opens it.
//   A new project is Bid, with no name, type or dates;
// - Edit Project sets the name, type Install, status Pending Scheduling, and
//   the start and target completion dates. Save sends only those five fields
//   (PATCH /api/v1/projects/<id>), and the project keeps them after a reload;
// - Project actions > Attach Existing Job offers only the booked job and asks
//   again before it attaches it (POST /api/v1/projects/<id>/jobs). The
//   project's status doesn't change, its Jobs & Appointments lists the job,
//   and the job links to the project;
// - Project actions > Book New Job opens Call Booking with the project's
//   banner and the project's service location chosen. A second job is booked
//   there with the project's id and location (no technician, no booking
//   confirmation); it links to the project, and its notifications are turned
//   off;
// - after reloads, the project lists both jobs and both visits, and the
//   customer page shows the project with its two jobs;
// - the project's History has its creation, the edit, the status change and
//   the first job's attachment, and no event for the job booked from the
//   project; each job's History has it booked and attached to the project.
// Explored by hand on 15 Dec 2026 on the automation tenant (customer #1108,
// project #1002, jobs #1054 and #1055).
//
// Every run keeps in the tenant a customer, a project (Pending Scheduling,
// type Install, about a week to five weeks ahead) and two jobs on it, each
// Scheduled with one unassigned visit about a week ahead and a pending $0
// invoice. They are noted as "created-customer", "created-project" and
// "created-job" (twice). The visits show on the Schedule and in the Dispatch
// board's Unassigned list.
//
// Nothing is sent: the tenant's Customer and Technician Notifications are all
// off (README > Environments), both contacts and both jobs have Job
// Notifications off, no technician is assigned and no booking confirmation is
// sent (the box is disabled when booking from the project, which the test
// checks). The test never uses Copy project, Detach from Project, Add Invoice,
// Build Estimate, the project's Documents or notes, or Call Booking's location
// search.
//
// The project's location: when booking from a project, Call Booking says the
// service location is fixed to the project's, yet on 15 Dec 2026 its search
// could still pick another customer's location (reported separately). The
// test doesn't search. It checks that the project's location is the one
// chosen before it books, and stops there if not, and that the booking
// request sends it.
//
// Not covered: a customer with several locations, Edit Project's other fields
// (business units, managers, payment term, retainage …), the Dashboard,
// Financials and other parts of the project page, the project's money figures
// (its jobs show $0.00 whatever their invoices hold), and the History list's
// times (they follow the browser's locale).
const { test, expect } = require('../../fixtures');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { CustomerPage } = require('../../pages/CustomerPage');
const { JobPage } = require('../../pages/JobPage');
const { ProjectPage } = require('../../pages/ProjectPage');
const { residentialCustomer } = require('../../data/customers');
const { JOB_TYPE, localDateTime } = require('../../data/jobs');
const { PROJECT_DEFAULTS, PROJECT_TEXT, PROJECT_EVENTS, JOB_EVENTS, HISTORY_TEXT, projectPlan } = require('../../data/projects');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Each contact's kind and Job Notifications flag (doNotContact), by kind. */
const notificationFlags = contacts =>
  contacts.map(({ kind, doNotContact }) => ({ kind, doNotContact })).sort((a, b) => a.kind.localeCompare(b.kind));

/** Both contacts (mobile phone and email) saved with Job Notifications off. */
const NOTIFICATIONS_OFF = [
  { kind: 'email', doNotContact: true },
  { kind: 'mobile', doNotContact: true },
];

/** How many History events there are of each kind: { 'project.created': 1, … }. */
const countByKind = events => events.reduce((counts, { kind }) => ({ ...counts, [kind]: (counts[kind] ?? 0) + 1 }), {});

/** Ids in a stable order, to compare two lists of records. */
const sortedIds = records => records.map(record => record.id).sort();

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
 * Opens a job's History tab and checks it has the job booked once, for `job`'s
 * date and time, and attached once to the project. Returns the events.
 */
async function expectJobHistory(jobPage, job, project, projectName) {
  const [response] = await Promise.all([jobPage.waitForEvents(), jobPage.tab('History').click()]);
  expect(response.status(), 'GET /api/v1/jobs/<id>/events').toBe(200);
  const events = (await response.json()).data;

  const bookings = events.filter(event => event.kind === JOB_EVENTS.booked);
  expect(bookings, `${JOB_EVENTS.booked} events`).toHaveLength(1);
  expect(bookings[0].detail, `the ${JOB_EVENTS.booked} event`).toMatchObject({ jobTypeName: JOB_TYPE.name, sequence: 1 });
  expect(localDateTime(bookings[0].detail.startAt), "booked visit start, in the browser's time zone").toBe(`${job.date} ${job.startTime}`);

  const attachments = events.filter(event => event.kind === JOB_EVENTS.attachedToProject);
  expect(attachments, `${JOB_EVENTS.attachedToProject} events`).toHaveLength(1);
  expect(attachments[0].detail, `the ${JOB_EVENTS.attachedToProject} event`).toMatchObject({
    projectId: project.id,
    projectNumber: project.number,
    projectName,
  });
  return events;
}

test.describe('Projects', { tag: '@projects' }, () => {
  test('Create and edit a project, attach a booked job and book another job from it', async ({ page, monitor, testData }, testInfo) => {
    // Call Booking twice, the customer page twice, the project page through two dialogs, a panel and reloads, and two job pages.
    test.slow();

    const { jobA, jobB, edits } = projectPlan(testData);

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

    const bookedA = await test.step(`Book job A for ${jobA.date} at ${jobA.startTime}, with no technician and no booking confirmation`, async () => {
      const form = callBooking.jobDetails;
      await form.choose(form.jobTypeSelect, jobA.jobType);
      await form.choose(form.businessUnitSelect, jobA.businessUnit);
      await form.startDateInput.fill(jobA.date);
      await form.fillDetails(jobA);
      const response = await form.book();
      expect(response.status(), 'POST /api/v1/calls/book').toBe(201);
      // A job booked in Call Booking is on no project (15 Dec 2026).
      expect(response.request().postDataJSON()).toMatchObject({
        customerId: customer.id,
        locationId: location.id,
        date: jobA.date,
        startTime: jobA.startTime,
        technicianIds: [],
        sendConfirmation: false,
        projectId: null,
      });
      await expect(callBooking.jobBookedToast).toBeVisible();
      return (await response.json()).data;
    });
    testInfo.annotations.push({
      type: 'created-job',
      description: `#${bookedA.number} (${bookedA.id}) job A for "${customerData.name}", attached to the project later, kept in QA`,
    });

    const jobPageA = new JobPage(page, bookedA.id);
    await test.step('Booking opens job A', async () => {
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(jobPageA.path)}$`));
      await expect(jobPageA.heading).toHaveText(new RegExp(`^#${bookedA.number}: `));
      await expect(jobPageA.status('Scheduled')).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    await test.step("Turn off job A's notifications", () => turnOffJobNotifications(jobPageA, monitor));

    const customerPage = new CustomerPage(page, customer.id);
    await test.step('The customer page has no project yet', async () => {
      const [projects, loaded] = await Promise.all([customerPage.waitForProjects(), customerPage.open()]);
      await monitor.waitForApiToSettle();
      expect(loaded.status(), 'GET /api/v1/customers/<id>').toBe(200);
      expect(projects.status(), 'GET /api/v1/customers/<id>/projects').toBe(200);
      expect((await projects.json()).meta.total, "the customer's projects").toBe(0);
      await expect(customerPage.projectsTitle).toHaveText(/^Projects\s*0$/);
    });

    const created = await test.step('Create Project asks first, with the one service location chosen; Next creates the project', async () => {
      const dialog = await customerPage.openCreateProject();
      await expect(dialog.locationRadio(customerData.name)).toBeChecked();
      const response = await dialog.create();
      expect(response.status(), 'POST /api/v1/customers/<id>/projects').toBe(201);
      expect(response.request().postDataJSON(), 'the request: only the location').toEqual({ locationId: location.id });
      return (await response.json()).data;
    });
    testInfo.annotations.push({
      type: 'created-project',
      description: `#${created.number} (${created.id}) on the location of "${customerData.name}", kept in QA`,
    });

    await test.step('A new project is Bid, with no name, type or dates, and no jobs', () => {
      expect(created).toMatchObject({
        customerId: customer.id,
        locationId: location.id,
        name: null,
        projectType: null,
        status: { label: PROJECT_DEFAULTS.status },
        startDate: null,
        targetCompletionDate: null,
        jobCount: 0,
      });
      expect(created.number, 'project number').toEqual(expect.any(Number));
    });

    const projectPage = new ProjectPage(page, created.id);
    /** The project's label once it has its name: "#1002: <name>". */
    const projectLabel = PROJECT_TEXT.projectLabel(created.number, edits.name);

    await test.step('Creating opens the project: Bid, no type, for the customer and the location', async () => {
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(projectPage.path)}$`));
      await expect(projectPage.heading).toHaveText(`Project #${created.number}`);
      await expect(projectPage.headerField('Status')).toContainText(PROJECT_DEFAULTS.status);
      await expect(projectPage.headerField('Bill to')).toContainText(customerData.name);
      await expect(projectPage.headerField('Service address')).toContainText(customerData.address.street);
      await expect(projectPage.projectTypeField).toContainText(PROJECT_DEFAULTS.type);
      await monitor.waitForApiToSettle();
    });

    const editPanel = await test.step('Edit Project starts with no name or type, the status Bid and no dates', async () => {
      const panel = await projectPage.openEditProject();
      await expect(panel.titleText).toBeVisible();
      await expect(panel.nameInput).toHaveValue('');
      await expect(panel.typeSelect).toContainText(PROJECT_DEFAULTS.typePlaceholder);
      await expect(panel.statusSelect).toContainText(PROJECT_DEFAULTS.status);
      await expect(panel.startDateInput).toHaveValue('');
      await expect(panel.targetDateInput).toHaveValue('');
      return panel;
    });

    const edited = await test.step(
      `Name the project and make it ${edits.type} and ${edits.status}, from ${edits.startDate} to ${edits.targetCompletionDate}`,
      async () => {
        await editPanel.nameInput.fill(edits.name);
        await editPanel.choose(editPanel.typeSelect, edits.type);
        await editPanel.choose(editPanel.statusSelect, edits.status);
        await editPanel.startDateInput.fill(edits.startDate);
        await editPanel.targetDateInput.fill(edits.targetCompletionDate);
        const response = await editPanel.save();
        expect(response.status(), 'PATCH /api/v1/projects/<id>').toBe(200);
        await expect(editPanel.root).toBeHidden();
        return response;
      },
    );

    const saved = await test.step('Save sends only the five changed fields, and the response holds them', async () => {
      const data = (await edited.json()).data;
      expect(data).toMatchObject({
        id: created.id,
        name: edits.name,
        projectType: { label: edits.type },
        status: { label: edits.status },
        startDate: edits.startDate,
        targetCompletionDate: edits.targetCompletionDate,
        jobCount: 0,
      });
      expect(data.status.id, 'the new status').not.toBe(created.status.id);
      expect(edited.request().postDataJSON(), 'the request').toEqual({
        name: edits.name,
        projectTypeId: data.projectType.id,
        statusId: data.status.id,
        startDate: edits.startDate,
        targetCompletionDate: edits.targetCompletionDate,
      });
      return data;
    });

    await test.step('The page shows the new name, status and type', async () => {
      await expect(projectPage.heading).toHaveText(`Project ${projectLabel}`);
      await expect(projectPage.headerField('Status')).toContainText(edits.status);
      await expect(projectPage.projectTypeField).toContainText(edits.type);
      await monitor.waitForApiToSettle();
    });

    await test.step('After a reload, the project keeps the five values, and Edit Project shows them', async () => {
      const response = await projectPage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/projects/<id>').toBe(200);
      expect((await response.json()).data).toMatchObject({
        id: created.id,
        number: created.number,
        name: edits.name,
        projectType: { id: saved.projectType.id, label: edits.type },
        status: { id: saved.status.id, label: edits.status },
        startDate: edits.startDate,
        targetCompletionDate: edits.targetCompletionDate,
        jobCount: 0,
      });
      await expect(projectPage.heading).toHaveText(`Project ${projectLabel}`);
      await expect(projectPage.headerField('Status')).toContainText(edits.status);
      await expect(projectPage.projectTypeField).toContainText(edits.type);

      const panel = await projectPage.openEditProject();
      await expect(panel.nameInput).toHaveValue(edits.name);
      await expect(panel.typeSelect).toContainText(edits.type);
      await expect(panel.statusSelect).toContainText(edits.status);
      await expect(panel.startDateInput).toHaveValue(edits.startDate);
      await expect(panel.targetDateInput).toHaveValue(edits.targetCompletionDate);
      await panel.cancel();
    });

    const attachDialog = await test.step('Project actions > Attach Existing Job offers only job A, and Attach waits for a choice', async () => {
      const { dialog, attachable } = await projectPage.openAttachExistingJob();
      expect(attachable.status(), 'GET /api/v1/projects/<id>/attachable-jobs').toBe(200);
      const offered = (await attachable.json()).data;
      expect(offered.map(job => job.id), 'the jobs offered').toEqual([bookedA.id]);
      expect(offered[0]).toMatchObject({ number: bookedA.number, status: 'scheduled', jobType: { label: JOB_TYPE.name } });
      await expect(dialog.attachButton, 'Attach before a job is chosen').toBeDisabled();
      return dialog;
    });

    const attached = await test.step('Choose job A; Attach asks first, and Yes attaches it', async () => {
      await attachDialog.chooseJob(bookedA.number);
      await expect(attachDialog.attachButton).toBeEnabled();
      await attachDialog.attach();
      await expect(attachDialog.confirmation).toContainText(PROJECT_TEXT.attachSummary(bookedA.number, JOB_TYPE.name, created.number, edits.name));
      await expect(attachDialog.confirmation).toContainText(PROJECT_TEXT.attachNote);
      const response = await attachDialog.confirm();
      expect(response.status(), 'POST /api/v1/projects/<id>/jobs').toBe(201);
      expect(response.request().postDataJSON(), 'the request').toEqual({ jobId: bookedA.id });
      await expect(attachDialog.confirmation).toBeHidden();
      return (await response.json()).data;
    });

    await test.step("The response holds the project with one job, and its status hasn't changed", () => {
      expect(attached).toMatchObject({ id: created.id, jobCount: 1, status: { id: saved.status.id, label: edits.status } });
    });

    await test.step("The project's Jobs & Appointments lists job A and its visit", async () => {
      const { jobs, appointments } = await projectPage.showJobsAndAppointments();
      expect(jobs.status(), 'GET /api/v1/projects/<id>/jobs').toBe(200);
      const jobList = await jobs.json();
      expect(jobList.meta.total, "the project's jobs").toBe(1);
      expect(sortedIds(jobList.data), "the project's jobs").toEqual([bookedA.id]);
      expect(appointments.status(), 'GET /api/v1/projects/<id>/appointments').toBe(200);
      const visitList = await appointments.json();
      expect(visitList.meta.total, "the project's visits").toBe(1);
      expect(visitList.data[0], "job A's visit").toMatchObject({
        jobId: bookedA.id,
        appointmentNumber: `${bookedA.number}-1`,
        sequence: 1,
        status: 'unassigned',
        technicians: [],
      });

      await expect(projectPage.jobRow(bookedA.number)).toContainText(JOB_TYPE.name);
      await expect(projectPage.jobRow(bookedA.number)).toContainText('Scheduled');
      await expect(projectPage.appointmentRow(`${bookedA.number}-1`)).toContainText(JOB_TYPE.name);
      await monitor.waitForApiToSettle();
    });

    const projectLinkA = jobPageA.detail('Project').getByRole('link', { name: projectLabel, exact: true });
    await test.step('Job A now links to the project, in the API and under Job details', async () => {
      const response = await jobPageA.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/jobs/<id>').toBe(200);
      expect((await response.json()).data).toMatchObject({
        id: bookedA.id,
        status: 'scheduled',
        notificationsEnabled: false,
        projectId: created.id,
        project: { id: created.id, label: projectLabel },
      });
      await expect(projectLinkA).toHaveAttribute('href', projectPage.path);
    });

    await test.step("Job A's History has it booked and attached to the project", async () => {
      await expectJobHistory(jobPageA, jobA, created, edits.name);
      await monitor.waitForApiToSettle();
    });

    await test.step("Job A's project link opens the project", async () => {
      await jobPageA.tab('Overview').click();
      const [response] = await Promise.all([projectPage.waitForProject(), projectLinkA.click()]);
      expect(response.status(), 'GET /api/v1/projects/<id>').toBe(200);
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(projectPage.path)}$`));
      await expect(projectPage.heading).toHaveText(`Project ${projectLabel}`);
      await monitor.waitForApiToSettle();
    });

    await test.step("Project actions > Book New Job opens Call Booking for the project, with the project's location chosen", async () => {
      await projectPage.openBookNewJob();
      const banner = callBooking.projectBanner(created.number);
      await expect(banner).toHaveText(PROJECT_TEXT.bookingBanner(created.number));
      await expect(banner.getByRole('link', { name: `project #${created.number}`, exact: true })).toHaveAttribute('href', projectPage.path);
      // The project's location must already be the call's location. The test never searches here (see the top of this file).
      await expect(callBooking.locationResult(customerData.name, customerData.address)).toHaveAttribute('aria-pressed', 'true');
      // The tenant's booking confirmation texts are off (README > Environments), so the box can't be ticked.
      await expect(callBooking.jobDetails.sendConfirmationCheckbox).not.toBeChecked();
      await expect(callBooking.jobDetails.sendConfirmationCheckbox).toBeDisabled();
      await monitor.waitForApiToSettle();
    });

    const bookingB = await test.step(`Book job B for ${jobB.date} at ${jobB.startTime}, with no technician and no booking confirmation`, async () => {
      const form = callBooking.jobDetails;
      await form.choose(form.jobTypeSelect, jobB.jobType);
      await form.choose(form.businessUnitSelect, jobB.businessUnit);
      await form.startDateInput.fill(jobB.date);
      await form.fillDetails(jobB);
      const response = await form.book();
      expect(response.status(), 'POST /api/v1/calls/book').toBe(201);
      await expect(callBooking.jobBookedToast).toBeVisible();
      return response;
    });

    await test.step("The request books job B on the project, at the project's location", () => {
      expect(bookingB.request().postDataJSON()).toMatchObject({
        customerId: customer.id,
        locationId: created.locationId,
        projectId: created.id,
        date: jobB.date,
        startTime: jobB.startTime,
        technicianIds: [],
        sendConfirmation: false,
      });
    });

    const bookedB = await test.step('The response holds job B on the project, with one unassigned visit', async () => {
      const data = (await bookingB.json()).data;
      expect(data).toMatchObject({
        status: 'scheduled',
        customerId: customer.id,
        locationId: location.id,
        projectId: created.id,
        project: { id: created.id, label: projectLabel },
      });
      expect(data.appointments, 'visits').toHaveLength(1);
      expect(data.appointments[0], 'the visit').toMatchObject({ sequence: 1, status: 'unassigned', technicians: [] });
      return data;
    });
    testInfo.annotations.push({
      type: 'created-job',
      description: `#${bookedB.number} (${bookedB.id}) job B booked from project #${created.number}, kept in QA`,
    });

    const jobPageB = new JobPage(page, bookedB.id);
    await test.step('Booking opens job B, which links to the project', async () => {
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(jobPageB.path)}$`));
      await expect(jobPageB.heading).toHaveText(new RegExp(`^#${bookedB.number}: `));
      await expect(jobPageB.status('Scheduled')).toBeVisible();
      await expect(jobPageB.detail('Project').getByRole('link', { name: projectLabel, exact: true })).toHaveAttribute('href', projectPage.path);
      await monitor.waitForApiToSettle();
    });

    // A job booked from a project still starts with its notifications on (15 Dec 2026).
    await test.step("Turn off job B's notifications", () => turnOffJobNotifications(jobPageB, monitor));

    await test.step("Job B's History has it booked and attached to the project", async () => {
      await expectJobHistory(jobPageB, jobB, created, edits.name);
      await monitor.waitForApiToSettle();
    });

    await test.step('After a reload, the project has both jobs and both visits, and the same status', async () => {
      const response = await projectPage.open();
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/projects/<id>').toBe(200);
      expect((await response.json()).data).toMatchObject({
        id: created.id,
        jobCount: 2,
        status: { id: saved.status.id, label: edits.status },
        projectType: { label: edits.type },
      });

      const { jobs, appointments } = await projectPage.showJobsAndAppointments();
      expect(jobs.status(), 'GET /api/v1/projects/<id>/jobs').toBe(200);
      const jobList = await jobs.json();
      expect(jobList.meta.total, "the project's jobs").toBe(2);
      expect(sortedIds(jobList.data), "the project's jobs").toEqual(sortedIds([bookedA, bookedB]));
      expect(appointments.status(), 'GET /api/v1/projects/<id>/appointments').toBe(200);
      const visitList = await appointments.json();
      expect(visitList.meta.total, "the project's visits").toBe(2);
      for (const job of [bookedA, bookedB]) {
        const visits = visitList.data.filter(visit => visit.jobId === job.id);
        expect(visits, `the visits of job #${job.number}`).toHaveLength(1);
        expect(visits[0], `the visit of job #${job.number}`).toMatchObject({
          appointmentNumber: `${job.number}-1`,
          sequence: 1,
          status: 'unassigned',
          technicians: [],
        });
      }

      await expect(projectPage.section(/^Jobs\s*2$/), 'the Jobs card, counting 2').toBeVisible();
      await expect(projectPage.section(/^Appointments\s*2$/), 'the Appointments card, counting 2').toBeVisible();
      for (const job of [bookedA, bookedB]) {
        await expect(projectPage.jobRow(job.number)).toContainText('Scheduled');
        await expect(projectPage.appointmentRow(`${job.number}-1`)).toContainText(JOB_TYPE.name);
      }
      await monitor.waitForApiToSettle();
    });

    await test.step('After a reload, the customer page shows the project with its two jobs', async () => {
      const [projects, loaded] = await Promise.all([customerPage.waitForProjects(), customerPage.open()]);
      await monitor.waitForApiToSettle();
      expect(loaded.status(), 'GET /api/v1/customers/<id>').toBe(200);
      expect(projects.status(), 'GET /api/v1/customers/<id>/projects').toBe(200);
      const projectList = await projects.json();
      expect(projectList.meta.total, "the customer's projects").toBe(1);
      expect(projectList.data[0]).toMatchObject({
        id: created.id,
        number: created.number,
        name: edits.name,
        projectType: { label: edits.type },
        status: { label: edits.status },
        startDate: edits.startDate,
        targetCompletionDate: edits.targetCompletionDate,
        jobCount: 2,
      });

      await expect(customerPage.projectsTitle).toHaveText(/^Projects\s*1$/);
      const row = customerPage.projectRow(created.number);
      await expect(row.getByRole('link', { name: `#${created.number}`, exact: true })).toHaveAttribute('href', projectPage.path);
      await expect(row).toContainText(edits.name);
      await expect(row).toContainText(edits.type);
      await expect(row).toContainText(edits.status);
      for (const job of [bookedA, bookedB]) await expect(customerPage.jobRow(job.number), `job #${job.number}`).toBeVisible();
    });

    await test.step(
      "The project's History has its creation, the edit, the status change and job A's attachment, and nothing about job B",
      async () => {
        const link = customerPage.projectRow(created.number).getByRole('link', { name: `#${created.number}`, exact: true });
        const [loaded] = await Promise.all([projectPage.waitForProject(), link.click()]);
        expect(loaded.status(), 'GET /api/v1/projects/<id>').toBe(200);
        await expect(projectPage.heading).toHaveText(`Project ${projectLabel}`);
        await monitor.waitForApiToSettle();

        const response = await projectPage.showHistory();
        expect(response.status(), 'GET /api/v1/projects/<id>/history').toBe(200);
        const events = (await response.json()).data;
        expect(countByKind(events), 'History events by kind').toEqual({
          [PROJECT_EVENTS.created]: 1,
          [PROJECT_EVENTS.edited]: 1,
          [PROJECT_EVENTS.statusChanged]: 1,
          [PROJECT_EVENTS.jobAttached]: 1,
        });
        const event = kind => events.find(each => each.kind === kind);
        expect(event(PROJECT_EVENTS.created).detail, `the ${PROJECT_EVENTS.created} event`).toMatchObject({
          number: created.number,
          customerId: customer.id,
          locationId: location.id,
          customerName: customerData.name,
        });
        // The status change is an event of its own, not one of the edit's changes.
        expect(event(PROJECT_EVENTS.edited).detail.changes, `the ${PROJECT_EVENTS.edited} event's changes`).toEqual({
          name: { from: null, to: edits.name },
          projectType: { from: null, to: edits.type },
          startDate: { from: null, to: edits.startDate },
          targetCompletionDate: { from: null, to: edits.targetCompletionDate },
        });
        expect(event(PROJECT_EVENTS.statusChanged).detail, `the ${PROJECT_EVENTS.statusChanged} event`).toEqual({
          from: PROJECT_DEFAULTS.status,
          to: edits.status,
        });
        expect(event(PROJECT_EVENTS.jobAttached).detail, `the ${PROJECT_EVENTS.jobAttached} event`).toEqual({
          jobId: bookedA.id,
          jobNumber: bookedA.number,
        });
        // Booking job B from the project adds nothing here (15 Dec 2026); job B's own History has its attachment.
        expect(
          events.filter(each => JSON.stringify(each.detail ?? {}).includes(bookedB.id)),
          'project events about job B',
        ).toEqual([]);

        for (const text of [
          HISTORY_TEXT.created(customerData.name),
          HISTORY_TEXT.edited,
          HISTORY_TEXT.statusChanged(PROJECT_DEFAULTS.status, edits.status),
          HISTORY_TEXT.jobAttached(bookedA.number),
        ]) {
          await expect(projectPage.historyItem(text), `the History line "${text}"`).toHaveCount(1);
        }
        await expect(projectPage.historyItem(`#${bookedB.number}`), "History lines about job B").toHaveCount(0);
        await monitor.waitForApiToSettle();
      },
    );

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
