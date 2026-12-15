const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { AttachJobDialog } = require('./components/AttachJobDialog');
const { EditProjectPanel } = require('./components/EditProjectPanel');
const { API, TIMEOUTS } = require('../config/constants');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A project record, /projects/<id> (the UUID, not the project number). The
// customer page's Create Project opens it; there is no list of projects
// (/projects is "Page not found"). Read from the automation tenant on 15 Dec
// 2026 (project #1002).
// - The header (<header>) has the title, Copy project, Edit project, Project
//   actions (Book New Job, Attach Existing Job, Add Invoice, Build Estimate),
//   and Status, Business units, Bill to and Service address, each a label
//   with its value. Project type is just below it.
// - A menu of the project's parts (a <nav> of buttons): Dashboard,
//   Financials, Jobs & Appointments, Estimates, Purchasing, Technicians,
//   Documents and History. The part shown has aria-current="page". Each part
//   loads its own data when it is opened.
class ProjectPage extends BasePage {
  constructor(page, id) {
    super(page);
    this.id = id;
  }

  get path() {
    return `/projects/${this.id}`;
  }

  /** Loads the page and returns its GET /api/v1/projects/<id> response: the project as saved. */
  async open() {
    const [response] = await Promise.all([this.waitForProject(), super.open()]);
    await expect(this.heading).toBeVisible();
    return response;
  }

  /**
   * Waits for the page's GET /api/v1/projects/<id> response. Start it with
   * whatever opens the page, such as a link to the project.
   */
  waitForProject() {
    return this.page.waitForResponse(
      response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${API.projects}/${this.id}`,
      { timeout: TIMEOUTS.navigation },
    );
  }

  /** "Project #1002: <name>", or "Project #1002" while it has no name. */
  get heading() {
    return this.page.getByRole('main').getByRole('heading', { level: 1 });
  }

  get header() {
    return this.page.getByRole('main').locator('header');
  }

  /** A box in the header by its label ("Status", "Business units", "Bill to", "Service address"): the label and the value. */
  headerField(label) {
    return this.header.getByText(label, { exact: true }).locator('..');
  }

  /** The box under the header with "Project type" and the type ("Not set" until one is chosen). */
  get projectTypeField() {
    return this.page.getByRole('main').getByText('Project type', { exact: true }).locator('..');
  }

  get editButton() {
    return this.page.getByRole('button', { name: 'Edit project', exact: true });
  }

  /** The header's "Actions". */
  get actionsButton() {
    return this.page.getByRole('button', { name: 'Project actions', exact: true });
  }

  /** An item of the open Project actions menu. A disabled one also shows why, so it is matched by its start. */
  menuItem(name) {
    return this.page.getByRole('menuitem', { name: new RegExp(`^${escapeRegExp(name)}\\b`) });
  }

  /** Opens Edit Project. Nothing is saved until its Save. */
  async openEditProject() {
    await this.editButton.click();
    const panel = new EditProjectPanel(this.page, this.id);
    await expect(panel.root).toBeVisible();
    return panel;
  }

  /**
   * Project actions > Attach Existing Job. Returns the dialog and its GET
   * /api/v1/projects/<id>/attachable-jobs response: the jobs it offers.
   */
  async openAttachExistingJob() {
    await this.actionsButton.click();
    const [attachable] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'GET' && new URL(response.url()).pathname === `${API.projects}/${this.id}/attachable-jobs`,
        { timeout: TIMEOUTS.action },
      ),
      this.menuItem('Attach Existing Job').click(),
    ]);
    const dialog = new AttachJobDialog(this.page, this.id);
    await expect(dialog.root).toBeVisible();
    return { dialog, attachable };
  }

  /** Project actions > Book New Job: opens Call Booking for a job on this project. Nothing is booked yet. */
  async openBookNewJob() {
    await this.actionsButton.click();
    await this.menuItem('Book New Job').click();
    await expect(this.page).toHaveURL(/\/calls(?:[/?#]|$)/);
  }

  /** A button in the menu of the project's parts, by the start of its name: "Jobs & Appointments", "History" … */
  partButton(name) {
    return this.page.getByRole('main').getByRole('navigation').getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}\\b`) });
  }

  /**
   * Waits for one of the project's lists: GET /api/v1/projects/<id>/<name>
   * ("jobs", "appointments", "history"). Start it with the click that opens
   * the part.
   */
  waitForList(name) {
    return this.page.waitForResponse(
      response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${API.projects}/${this.id}/${name}`,
      { timeout: TIMEOUTS.action },
    );
  }

  /**
   * Shows Jobs & Appointments. Returns its GET /api/v1/projects/<id>/jobs and
   * …/appointments responses ({ data, meta: { total } }).
   */
  async showJobsAndAppointments() {
    const button = this.partButton('Jobs & Appointments');
    const [jobs, appointments] = await Promise.all([this.waitForList('jobs'), this.waitForList('appointments'), button.click()]);
    await expect(button).toHaveAttribute('aria-current', 'page');
    return { jobs, appointments };
  }

  /** Shows History. Returns its GET /api/v1/projects/<id>/history response (?page=1&pageSize=25): the events, newest first. */
  async showHistory() {
    const button = this.partButton('History');
    const [history] = await Promise.all([this.waitForList('history'), button.click()]);
    await expect(button).toHaveAttribute('aria-current', 'page');
    return history;
  }

  /**
   * A card by its level-2 heading, such as "Jobs 2", "Appointments 2" or
   * "Activity & History 4". The count is a separate element, so the heading's
   * text has no space before it ("Jobs2").
   */
  section(heading) {
    return this.page.getByRole('main').locator('section').filter({ has: this.page.locator('h2', { hasText: heading }) });
  }

  /** The Jobs card of Jobs & Appointments. Its heading counts the jobs: "Jobs 2". */
  get jobsSection() {
    return this.section(/^Jobs\s*\d+$/);
  }

  /** The Appointments card of Jobs & Appointments. Its heading counts the visits: "Appointments 2". */
  get appointmentsSection() {
    return this.section(/^Appointments\s*\d+$/);
  }

  /** A job's row in the Jobs card, by its number (link "#1054" to the job). Cells: type, appointments, status, total … */
  jobRow(number) {
    return this.jobsSection.getByRole('row').filter({ has: this.page.getByRole('link', { name: `#${number}`, exact: true }) });
  }

  /** A visit's row in the Appointments card, by its number ("1054-1"). */
  appointmentRow(appointmentNumber) {
    return this.appointmentsSection.getByRole('row').filter({ has: this.page.getByText(appointmentNumber, { exact: true }) });
  }

  /** The History card. Its heading counts the events, with no space before the count: "Activity & History4". */
  get historySection() {
    return this.section(/^Activity & History\s*\d*$/);
  }

  /** An event line in the History card, such as "BruceMech Automation QA created this project for <customer> Today, 3:03 PM". */
  historyItem(text) {
    return this.historySection.getByRole('listitem').filter({ hasText: text });
  }
}

module.exports = { ProjectPage };
