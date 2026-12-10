const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');

// The panel that Job Actions > Recall or Warranty opens on a completed job:
// "Recall Job" or "Create Warranty". Both are the same form. Read from the
// automation tenant on 10 Dec 2026 (job #1039).
// - The title is a <div> whose title attribute repeats it, not a heading.
//   Under it: "Recall of" or "Warranty on", a link to the original job
//   ("#1039: AUTO Service Call"), an N/C chip and "The customer and service
//   location come from that job. This job is booked as No Charge."
// - The fields are found by id, like Call Booking's: Business Unit, Job Type,
//   Priority and Technician are <div role="button"> lists, which their
//   <label for> can't name. Business Unit * (#linked-bu) starts as the
//   original job's; Job Type * (#linked-type) as "Select a job type"; Job Start
//   Date * (#linked-date) and Job Start Time * (#linked-start, labelled with
//   the browser's time zone, such as "(IST)") empty; Technician (#linked-techs)
//   "Unassigned"; Summary (#linked-summary) the original job's summary after
//   "Possible recall: " or "Warranty: ". Job Tags starts with the tenant's
//   default tag.
// - There is no booking confirmation box and no notifications switch.
// - Book is disabled until Job Type and Job Start Date are set. With both set,
//   Book was enabled even while Job Start Time was empty (10 Dec 2026), so
//   tests set the time too before they check Book.
// - Book sends POST /api/v1/calls/book with the original job's id in
//   recallForJobId or warrantyForJobId, then opens the new job.
class FollowUpJobPanel {
  /**
   * @param {import('@playwright/test').Page} page
   * @param {string} title the panel's title: "Recall Job" or "Create Warranty"
   */
  constructor(page, title) {
    this.page = page;
    this.title = title;
    this.root = page.getByRole('dialog').filter({ has: page.getByTitle(title, { exact: true }) });
  }

  /** The panel's title. */
  get titleText() {
    return this.root.getByTitle(this.title, { exact: true });
  }

  /** The link to the original job, such as "#1039: AUTO Service Call". */
  originLink(name) {
    return this.root.getByRole('link', { name, exact: true });
  }

  /** A chip by its title, such as the N/C chip ("Excluded from conversion reporting"). */
  chip(title) {
    return this.root.getByTitle(title, { exact: true });
  }

  get businessUnitSelect() {
    return this.root.locator('#linked-bu');
  }

  get jobTypeSelect() {
    return this.root.locator('#linked-type');
  }

  /** A date input: fill() takes "2026-12-24". */
  get startDateInput() {
    return this.root.locator('#linked-date');
  }

  /** A time input: fill() takes "14:00". */
  get startTimeInput() {
    return this.root.locator('#linked-start');
  }

  get technicianSelect() {
    return this.root.locator('#linked-techs');
  }

  get summaryInput() {
    return this.root.locator('#linked-summary');
  }

  get bookButton() {
    return this.root.getByRole('button', { name: 'Book', exact: true });
  }

  /** The option lists open outside the panel. */
  option(name) {
    return this.page.getByRole('option', { name, exact: true });
  }

  /** Opens Job Type and picks a job type by its exact name. */
  async chooseJobType(name) {
    await this.jobTypeSelect.click();
    await expect(this.option(name), `"${name}" in the Job Type list. Check the tenant setup in README > Environments.`).toBeVisible();
    await this.option(name).click();
    await expect(this.jobTypeSelect).toContainText(name);
  }

  /**
   * Clicks Book and returns the POST /api/v1/calls/book response. The wait
   * starts before the click, so a fast response can't be missed.
   */
  async book() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response => response.request().method() === 'POST' && new URL(response.url()).pathname === API.bookJob,
        { timeout: TIMEOUTS.action },
      ),
      this.bookButton.click(),
    ]);
    return response;
  }
}

module.exports = { FollowUpJobPanel };
