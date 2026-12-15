const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');
const { PROJECT_TEXT } = require('../../data/projects');

// The project page's Attach existing job dialog (Project actions > Attach
// Existing Job). Read from the automation tenant on 15 Dec 2026 (project
// #1002).
// - Its list (a <div role="button"> named "Select job") offers the jobs at the
//   project's service location that are on no project yet (GET
//   /api/v1/projects/<id>/attachable-jobs), each as "Job #1054 AUTO Service
//   Call · 12/22/2026 Scheduled". With none, it says so.
// - Attach stays disabled until a job is chosen. It then asks first, in the
//   dialog's place (one dialog stays open): "Are you sure you want to add this
//   job to the project? Job #1054 — AUTO Service Call will be added to project
//   #1002: <name>. …" with Cancel and Yes. Yes attaches the job (POST
//   /api/v1/projects/<id>/jobs with its id). No toast was shown.
class AttachJobDialog {
  constructor(page, projectId) {
    this.page = page;
    this.projectId = projectId;
    this.root = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: PROJECT_TEXT.attachTitle, exact: true }) });
  }

  get jobSelect() {
    return this.root.getByRole('button', { name: 'Select job', exact: true });
  }

  /** A job in the open list. Its name starts with "Job #1054". The list opens outside the dialog. */
  jobOption(number) {
    return this.page.getByRole('option', { name: new RegExp(`^Job #${number}\\b`) });
  }

  get attachButton() {
    return this.root.getByRole('button', { name: 'Attach', exact: true });
  }

  /** What Attach opens: the question, the job and the project, Cancel and Yes. */
  get confirmation() {
    return this.page.getByRole('dialog').filter({ hasText: PROJECT_TEXT.attachQuestion });
  }

  get yesButton() {
    return this.confirmation.getByRole('button', { name: 'Yes', exact: true });
  }

  /** Opens the list and picks the job with this number. */
  async chooseJob(number) {
    await this.jobSelect.click();
    await expect(this.jobOption(number)).toBeVisible();
    await this.jobOption(number).click();
    await expect(this.jobSelect).toContainText(`Job #${number}`);
  }

  /** Clicks Attach, which only asks first. Nothing is sent yet. */
  async attach() {
    await this.attachButton.click();
    await expect(this.confirmation).toBeVisible();
  }

  /**
   * Answers Yes and returns the POST /api/v1/projects/<id>/jobs response. The
   * wait starts before the click.
   */
  async confirm() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response => response.request().method() === 'POST' && new URL(response.url()).pathname === `${API.projects}/${this.projectId}/jobs`,
        { timeout: TIMEOUTS.action },
      ),
      this.yesButton.click(),
    ]);
    return response;
  }
}

module.exports = { AttachJobDialog };
