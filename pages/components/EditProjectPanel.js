const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');
const { PROJECT_TEXT } = require('../../data/projects');

// The project page's Edit Project panel (a dialog titled "Edit Project", then
// "Project #1002"). Read from the automation tenant on 15 Dec 2026 (project
// #1002).
// - Every field has an id. The name and the dates are inputs. Project type,
//   Status, Business units, Project managers and Payment term are
//   <div role="button"> elements that open a list of options; their <label for>
//   can't name a div, so they are found by id, like Call Booking's lists.
// - Save sends only the fields that changed (PATCH /api/v1/projects/<id>) and
//   closes the panel. No toast was shown.
class EditProjectPanel {
  constructor(page, projectId) {
    this.page = page;
    this.projectId = projectId;
    this.root = page.getByRole('dialog').filter({ has: page.locator('#proj-name') });
  }

  /** The panel's title. It is not a heading. */
  get titleText() {
    return this.root.getByText(PROJECT_TEXT.editTitle, { exact: true });
  }

  get nameInput() {
    return this.root.locator('#proj-name');
  }

  get typeSelect() {
    return this.root.locator('#proj-type');
  }

  get statusSelect() {
    return this.root.locator('#proj-status');
  }

  /** A date input: fill() takes "2026-12-22". */
  get startDateInput() {
    return this.root.locator('#proj-start');
  }

  /** A date input: fill() takes "2026-12-22". */
  get targetDateInput() {
    return this.root.locator('#proj-target');
  }

  get saveButton() {
    return this.root.getByRole('button', { name: 'Save', exact: true });
  }

  get cancelButton() {
    return this.root.getByRole('button', { name: 'Cancel', exact: true });
  }

  /** The option lists open outside the panel. */
  option(name) {
    return this.page.getByRole('option', { name, exact: true });
  }

  /** Opens a list (Project type, Status) and picks an option by its exact name. */
  async choose(select, name) {
    await select.click();
    await expect(this.option(name), `"${name}" in the list. Check the tenant's project settings.`).toBeVisible();
    await this.option(name).click();
    await expect(select).toContainText(name);
  }

  /**
   * Clicks Save and returns the PATCH /api/v1/projects/<id> response. The wait
   * starts before the click.
   */
  async save() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `${API.projects}/${this.projectId}`,
        { timeout: TIMEOUTS.action },
      ),
      this.saveButton.click(),
    ]);
    return response;
  }

  /** Closes the panel without saving. */
  async cancel() {
    await this.cancelButton.click();
    await expect(this.root).toBeHidden();
  }
}

module.exports = { EditProjectPanel };
