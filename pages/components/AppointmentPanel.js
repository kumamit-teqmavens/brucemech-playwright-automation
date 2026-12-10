const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');

// The job's appointment panel. Read from the automation tenant on 10 Dec 2026
// (jobs #1048 and #1049). It comes in two forms:
// - "Edit appointment #1048-1", from a visit card's Edit appointment button.
//   Under the title: "Reschedule the visit or change who is going." Its
//   buttons are Delete, Cancel and Save Changes. Save Changes is disabled
//   until a value changes. Delete is disabled while the job has one visit (its
//   title then says "A job needs at least one appointment") and enabled with
//   two. Tests never click Delete.
// - "Add appointment", from the Appointments tab's Add Appointment button.
//   Under the title: "Job #1048". The start date starts as today and the
//   start time empty. It has a "Send booking confirmation" box, disabled while
//   the tenant's booking confirmation texts are off ("Booking confirmation
//   texts are turned off in Customer Notifications."). Its buttons are Cancel
//   and Schedule Appointment.
// Both forms:
// - are a dialog whose title is a <div> with a title attribute that repeats it;
// - have Start date (#appt-date) and Start time (#appt-start, labelled with
//   the browser's time zone: "Start time (IST)") with a Now button;
// - have an "Edit Appointment End Time" box, which shows End date
//   (#appt-end-date) and End time (#appt-end). Left unticked, Save Changes
//   keeps the visit's length, so the end moves with the start;
// - have Technicians ("Unassigned" and Assign; tests never assign) and
//   Special instructions (#appt-instructions, up to 3000 characters).
// A problem shows as a line under its field, and the field gets aria-invalid:
// - an end time before the start time: "The end time must be after the start
//   time.", and Save Changes is disabled;
// - an empty start time leaves Save Changes enabled. Clicking it shows "Start
//   time is required." and sends nothing.
// Save Changes sends PATCH /api/v1/appointments/<id>. Schedule Appointment
// sends POST /api/v1/jobs/<job id>/appointments. Both answer with the whole
// job, and the panel closes.
class AppointmentPanel {
  /**
   * @param {import('@playwright/test').Page} page
   * @param {string} title "Edit appointment #1048-1" or "Add appointment"
   * @param {{ appointmentId?: string, jobId?: string }} ids the visit being edited, or the job a visit is added to
   */
  constructor(page, title, { appointmentId = null, jobId = null } = {}) {
    this.page = page;
    this.title = title;
    this.appointmentId = appointmentId;
    this.jobId = jobId;
    this.root = page.getByRole('dialog').filter({ has: page.getByTitle(title, { exact: true }) });
  }

  /** The panel's title. */
  get titleText() {
    return this.root.getByTitle(this.title, { exact: true });
  }

  /** The line under the title, such as "Reschedule the visit or change who is going." or "Job #1048". */
  subtitle(text) {
    return this.root.getByTitle(text, { exact: true });
  }

  /** A date input: fill() takes "2026-12-18". */
  get startDateInput() {
    return this.root.locator('#appt-date');
  }

  /** A time input: fill() takes "14:00". */
  get startTimeInput() {
    return this.root.locator('#appt-start');
  }

  get editEndTimeCheckbox() {
    return this.root.getByRole('checkbox', { name: 'Edit Appointment End Time', exact: true });
  }

  /** Shown once Edit Appointment End Time is ticked. */
  get endDateInput() {
    return this.root.locator('#appt-end-date');
  }

  /** Shown once Edit Appointment End Time is ticked. */
  get endTimeInput() {
    return this.root.locator('#appt-end');
  }

  get instructionsInput() {
    return this.root.locator('#appt-instructions');
  }

  /** Only in the Add appointment panel. */
  get sendConfirmationCheckbox() {
    return this.root.getByRole('checkbox', { name: 'Send booking confirmation', exact: true });
  }

  /** "Unassigned", shown under Technicians while nobody is assigned. */
  get unassigned() {
    return this.root.getByText('Unassigned', { exact: true });
  }

  /** A line of text in the panel, such as a field's problem or the note under the booking confirmation box. */
  message(text) {
    return this.root.getByText(text, { exact: true });
  }

  /** Only in the Edit appointment panel. Tests never click it. */
  get deleteButton() {
    return this.root.getByRole('button', { name: 'Delete', exact: true });
  }

  get cancelButton() {
    return this.root.getByRole('button', { name: 'Cancel', exact: true });
  }

  get saveChangesButton() {
    return this.root.getByRole('button', { name: 'Save Changes', exact: true });
  }

  get scheduleAppointmentButton() {
    return this.root.getByRole('button', { name: 'Schedule Appointment', exact: true });
  }

  /** Closes the panel without saving. */
  async cancel() {
    await this.cancelButton.click();
    await expect(this.root).toBeHidden();
  }

  /**
   * Clicks Save Changes and returns the PATCH /api/v1/appointments/<id>
   * response for the visit being edited. The wait starts before the click.
   */
  async saveChanges() {
    if (!this.appointmentId) throw new Error('Save Changes needs the appointment id of the visit being edited.');
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'PATCH' &&
          new URL(response.url()).pathname === `${API.appointments}/${this.appointmentId}`,
        { timeout: TIMEOUTS.action },
      ),
      this.saveChangesButton.click(),
    ]);
    return response;
  }

  /**
   * Clicks Schedule Appointment and returns the POST
   * /api/v1/jobs/<id>/appointments response. The wait starts before the click.
   */
  async scheduleAppointment() {
    if (!this.jobId) throw new Error('Schedule Appointment needs the id of the job the visit is added to.');
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === `${API.jobs}/${this.jobId}/appointments`,
        { timeout: TIMEOUTS.action },
      ),
      this.scheduleAppointmentButton.click(),
    ]);
    return response;
  }
}

module.exports = { AppointmentPanel };
