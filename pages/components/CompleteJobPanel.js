const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');

// The Complete Job panel ("Complete Job", "Invoice #<n>"), opened from Job
// Actions > Complete Job. Read from the automation tenant on 3 Dec 2026.
// - It opens pre-filled: Invoice Number * (the job number), Invoice Date and
//   Date Completed * (today), Time Completed * (when the panel opened), Payment
//   Term (Due Upon Receipt), the business unit and the customer PO.
// - Emptying a required field doesn't disable Complete Job or show a message
//   (Jobs bug report 7, 16 Nov 2026), so tests keep the pre-filled values.
// - Complete Job sends POST /api/v1/jobs/<job id>/complete with the invoice's
//   fields; the response is the completed job.
//
// Since a build first seen on 4 Dec 2026, a job with a visit that isn't Done
// (unassigned, assigned, dispatched, working or on hold) asks for a
// Confirmation before the panel opens: "Are you sure you want to mark this Job
// as complete? There is 1 appointment that is not yet Done. 1 appointment will
// be marked as Unused." Its options ("Unassign all scheduled technicians." and,
// when an unused visit can be deleted, "Delete all unused appointments.") are
// left unticked.
class CompleteJobPanel {
  constructor(page, jobId) {
    this.page = page;
    this.jobId = jobId;
    // The panel's title is plain text; its Complete Job button names it.
    this.root = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Complete Job', exact: true }) });
  }

  get invoiceNumberInput() {
    return this.root.getByRole('textbox', { name: /^Invoice Number\b/ });
  }

  /** A date input: inputValue() reads "2026-12-03". */
  get invoiceDateInput() {
    return this.root.getByLabel(/^Invoice Date\b/);
  }

  get dateCompletedInput() {
    return this.root.getByLabel(/^Date Completed\b/);
  }

  /** A time input: inputValue() reads "12:25". */
  get timeCompletedInput() {
    return this.root.getByLabel(/^Time Completed\b/);
  }

  get completeButton() {
    return this.root.getByRole('button', { name: 'Complete Job', exact: true });
  }

  /**
   * Clicks Complete Job and returns the POST /api/v1/jobs/<id>/complete
   * response. The wait starts before the click.
   */
  async complete() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === `${API.jobs}/${this.jobId}/complete`,
        { timeout: TIMEOUTS.action },
      ),
      this.completeButton.click(),
    ]);
    return response;
  }
}

/** The Confirmation before the panel: an alertdialog titled "Confirmation", with Cancel and Continue. */
class CompleteJobConfirmation {
  constructor(page, jobId) {
    this.page = page;
    this.jobId = jobId;
    this.root = page.getByRole('alertdialog').filter({ has: page.getByRole('heading', { name: 'Confirmation', exact: true }) });
  }

  get unassignTechniciansCheckbox() {
    return this.root.getByRole('checkbox', { name: 'Unassign all scheduled technicians.', exact: true });
  }

  get continueButton() {
    return this.root.getByRole('button', { name: 'Continue', exact: true });
  }

  /** Clicks Continue and returns the Complete Job panel it opens. Nothing is saved yet. */
  async continueToPanel() {
    await this.continueButton.click();
    const panel = new CompleteJobPanel(this.page, this.jobId);
    await expect(panel.root).toBeVisible();
    return panel;
  }
}

module.exports = { CompleteJobPanel, CompleteJobConfirmation };
