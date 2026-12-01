const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');

// The Job Details part of a Call Booking call card. Read from the automation
// tenant on 30 Nov 2026.
// - Job Type, Business Unit, Priority and Technician are <div role="button">
//   elements that open a list of options and show the choice. Their <label for>
//   can't name a div (only form controls take labels), so their accessible
//   name is the value shown, such as "Select a job type". They are found by
//   the id their label points to.
// - Book job stays disabled until the call has a service location, a Job Type,
//   a Business Unit and a Start Date (the fields marked *).
// - Times are in the browser's time zone, which the labels name: "Start Time (IST)".
// - Assigning a technician makes the app email and text that technician, and
//   "Send booking confirmation" messages the customer, so tests leave both off.
class JobDetailsForm {
  constructor(page) {
    this.page = page;
    // The header's "+ Book job" (which starts a new call) is outside <main>.
    this.root = page.getByRole('main');
  }

  get jobTypeSelect() {
    return this.root.locator('#job-type');
  }

  get businessUnitSelect() {
    return this.root.locator('#business-unit');
  }

  get prioritySelect() {
    return this.root.locator('#priority');
  }

  /** A date input: fill() takes "2026-12-07". */
  get startDateInput() {
    return this.root.getByLabel(/^Start Date/);
  }

  /** A time input: fill() takes "10:00". */
  get startTimeInput() {
    return this.root.getByLabel(/^Start Time/);
  }

  get customerPoInput() {
    return this.root.getByRole('textbox', { name: 'Customer PO #' });
  }

  /** The Summary box has no label, so its placeholder names it. */
  get summaryInput() {
    return this.root.getByPlaceholder("In the customer's words");
  }

  /** Each tag in the Tags field has a "Remove <tag>" button. */
  get tagRemoveButtons() {
    return this.root.getByRole('button', { name: /^Remove / });
  }

  get sendConfirmationCheckbox() {
    return this.root.getByRole('checkbox', { name: 'Send booking confirmation' });
  }

  get bookJobButton() {
    return this.root.getByRole('button', { name: 'Book job', exact: true });
  }

  /** The option lists open outside the form. */
  option(name) {
    return this.page.getByRole('option', { name, exact: true });
  }

  /** Opens a list (Job Type, Business Unit, Priority) and picks an option by its exact name. */
  async choose(select, name) {
    await select.click();
    await expect(this.option(name), `"${name}" in the list. Check the tenant setup in README > Environments.`).toBeVisible();
    await this.option(name).click();
    await expect(select).toContainText(name);
  }

  /** Priority, start time, customer PO and summary. Makes sure the booking confirmation is unticked. */
  async fillDetails({ priority, startTime, customerPo, summary }) {
    await this.choose(this.prioritySelect, priority);
    await this.startTimeInput.fill(startTime);
    await this.customerPoInput.fill(customerPo);
    await this.summaryInput.fill(summary);
    await this.sendConfirmationCheckbox.setChecked(false);
  }

  /** The tags in the Tags field, which booking adds to the job. */
  async tags() {
    const labels = await this.tagRemoveButtons.evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')));
    return labels.map(label => label.replace(/^Remove /, ''));
  }

  /**
   * Clicks Book job and returns the POST /api/v1/calls/book response. The wait
   * starts before the click, so a fast response can't be missed.
   */
  async book() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response => response.request().method() === 'POST' && new URL(response.url()).pathname === API.bookJob,
        { timeout: TIMEOUTS.action },
      ),
      this.bookJobButton.click(),
    ]);
    return response;
  }
}

module.exports = { JobDetailsForm };
