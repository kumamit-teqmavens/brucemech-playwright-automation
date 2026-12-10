const { expect } = require('@playwright/test');
const { AppointmentPanel } = require('./AppointmentPanel');
const { API, TIMEOUTS } = require('../../config/constants');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A technician's name inside a menu item's text, which also holds their
 * initials and, in the Dispatch and Arrive menus, their status. "AUTO
 * Technician 2" doesn't match "AUTO Technician 20".
 */
const technicianText = name => new RegExp(`${escapeRegExp(name)}(?!\\d)`);

// A visit's card on the job's Appointments tab, with the technician actions the
// dispatch test uses. Read from the automation tenant on 8 Dec 2026 (job #1027).
// - The card has a header row (number, status, "1 of 1", Assign, Edit
//   appointment, Appointment actions ⋮), a list (Start Date, Start Time, End
//   Time, Duration), and a line per technician: a "<name> actions" button and
//   a status chip whose title is the status. With no technician the line
//   reads "Unassigned".
// - The header shows "Scheduled" for the API statuses unassigned and assigned,
//   then "Dispatched", "Working" and "Done".
// - Assign opens a menu of the tenant's technicians (menuitemcheckbox,
//   aria-checked; the initials are hidden from the name). Picking one saves at
//   once: POST /api/v1/appointments/<id>/technicians {technicianIds}. Picking
//   an assigned technician removes them.
// - Appointment actions > "Dispatch/Cancel Dispatch…" and "Arrive…" open a
//   menu listing the visit's technicians with their status, such as "AUTO
//   Technician 2 Scheduled". Picking one saves at once: POST
//   /api/v1/appointments/<id>/dispatch or /arrive {technicianIds}.
// - Actions that don't apply are disabled, and the title of the item's wrapper
//   says why.
// - Read again on 10 Dec 2026 (job #1048): the header row's position reads "1
//   of 2" once the job has two visits; the list's Duration reads "2h" or "2h
//   30m"; special instructions show as a line under the list. Edit
//   appointment opens the Edit appointment panel (AppointmentPanel).
class VisitCard {
  /**
   * @param {import('../JobPage').JobPage} jobPage
   * @param {{ number: string, appointmentId: string }} visit its number ("#1027-1") and its appointment id
   */
  constructor(jobPage, { number, appointmentId }) {
    this.jobPage = jobPage;
    this.page = jobPage.page;
    this.number = number;
    this.appointmentId = appointmentId;
    // JobPage.visit() is only the header row; the whole card is the parent of its list.
    this.root = jobPage
      .section(/^\d+ visits?$/)
      .locator('dl')
      .locator('..')
      .filter({ has: this.page.getByText(number, { exact: true }) });
  }

  /** The status in the card's header row, such as "Dispatched". */
  status(name) {
    return this.jobPage.visit(this.number).getByText(name, { exact: true });
  }

  /** The visit's place among the job's visits, in the header row: "1 of 2". */
  get position() {
    return this.jobPage.visit(this.number).getByText(/^\d+ of \d+$/);
  }

  /** A value in the card's list: "Start Date", "Start Time", "End Time" or "Duration". */
  value(label) {
    return this.root
      .locator('dl > div')
      .filter({ has: this.page.getByRole('term').filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) }) })
      .getByRole('definition');
  }

  get editButton() {
    return this.root.getByRole('button', { name: 'Edit appointment', exact: true });
  }

  /** Edit appointment. Returns the Edit appointment panel; nothing is saved until its Save Changes. */
  async openEdit() {
    await this.editButton.click();
    const panel = new AppointmentPanel(this.page, `Edit appointment ${this.number}`, { appointmentId: this.appointmentId });
    await expect(panel.root).toBeVisible();
    return panel;
  }

  /** A technician on the visit: the menu button named after them. */
  technician(name) {
    return this.root.getByRole('button', { name: `${name} actions`, exact: true });
  }

  /** The status chip next to a technician's name, such as "Working". */
  technicianStatus(name, status) {
    return this.technician(name).locator('xpath=ancestor::div[1]').getByTitle(status, { exact: true });
  }

  get assignButton() {
    return this.root.getByRole('button', { name: 'Assign technicians', exact: true });
  }

  get actionsButton() {
    return this.root.getByRole('button', { name: 'Appointment actions', exact: true });
  }

  /** The list Assign opens. It starts with a "Search technicians" box. */
  get technicianList() {
    return this.page.getByRole('menu').filter({ has: this.page.getByRole('textbox', { name: 'Search technicians' }) });
  }

  /**
   * Assign > a technician who isn't on the visit yet. Returns the POST
   * /api/v1/appointments/<id>/technicians response. The list stays open for
   * checks; close it with closeTechnicianList().
   */
  async assign(name) {
    await this.assignButton.click();
    const option = this.technicianList.getByRole('menuitemcheckbox').filter({ hasText: technicianText(name) });
    // Picking a technician who is already assigned would remove them.
    await expect(option).toHaveAttribute('aria-checked', 'false');
    const [response] = await Promise.all([this.waitForSave('technicians'), option.click()]);
    return response;
  }

  async closeTechnicianList() {
    await this.page.keyboard.press('Escape');
    await expect(this.technicianList).toBeHidden();
  }

  /** Appointment actions > Dispatch/Cancel Dispatch… > the technician, now "Scheduled". Returns the POST …/dispatch response. */
  dispatch(name) {
    return this.pickTechnician({ action: 'Dispatch/Cancel Dispatch', name, currentStatus: 'Scheduled', endpoint: 'dispatch' });
  }

  /** Appointment actions > Arrive… > the technician, now "Dispatched". Returns the POST …/arrive response. */
  arrive(name) {
    return this.pickTechnician({ action: 'Arrive', name, currentStatus: 'Dispatched', endpoint: 'arrive' });
  }

  async pickTechnician({ action, name, currentStatus, endpoint }) {
    await this.actionsButton.click();
    await this.page.getByRole('menuitem', { name: new RegExp(`^${escapeRegExp(action)}…?$`) }).click();
    const menu = this.page.getByRole('menu', { name: action, exact: true });
    const option = menu.getByRole('menuitem').filter({ hasText: technicianText(name) });
    await expect(option).toContainText(currentStatus);
    const [response] = await Promise.all([this.waitForSave(endpoint), option.click()]);
    await expect(menu).toBeHidden();
    return response;
  }

  /** The POST /api/v1/appointments/<id>/<endpoint> response. Start it before the click. */
  waitForSave(endpoint) {
    const path = `${API.appointments}/${this.appointmentId}/${endpoint}`;
    return this.page.waitForResponse(
      response => response.request().method() === 'POST' && new URL(response.url()).pathname === path,
      { timeout: TIMEOUTS.action },
    );
  }
}

module.exports = { VisitCard };
