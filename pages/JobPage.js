const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { AddServicePanel } = require('./components/AddServicePanel');
const { AppointmentPanel } = require('./components/AppointmentPanel');
const { CompleteJobConfirmation } = require('./components/CompleteJobPanel');
const { FollowUpJobPanel } = require('./components/FollowUpJobPanel');
const { PaymentDialog } = require('./components/PaymentDialog');
const { VisitCard } = require('./components/VisitCard');
const { API, TIMEOUTS } = require('../config/constants');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A job record, /jobs/<id> (the UUID, not the job number). Booking a job in
// Call Booking opens it. Read from the automation tenant on 30 Nov 2026.
// Below the header, the page is made of cards (<section>) with a heading:
// "Job summary", "Job details", "Status" …; the Appointments tab has "1 visit".
class JobPage extends BasePage {
  constructor(page, id) {
    super(page);
    this.id = id;
  }

  get path() {
    return `/jobs/${this.id}`;
  }

  /**
   * Loads the page and returns its GET /api/v1/jobs/<id> response: the job as
   * saved, with its appointments.
   */
  async open() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${API.jobs}/${this.id}`,
        { timeout: TIMEOUTS.navigation },
      ),
      super.open(),
    ]);
    await expect(this.heading).toBeVisible();
    return response;
  }

  /** "#1000: AUTO Service Call in Spring". */
  get heading() {
    return this.page.getByRole('main').getByRole('heading', { level: 1 });
  }

  /** Links under the title: the customer's name and the service location's address. */
  link(name) {
    return this.page.getByRole('main').getByRole('link', { name, exact: true });
  }

  /** A tag shown next to the title. */
  tag(name) {
    return this.page.getByRole('main').getByText(name, { exact: true });
  }

  tab(name) {
    return this.page.getByRole('tab', { name: new RegExp(`^${escapeRegExp(name)}\\b`) });
  }

  /** A card by its heading (a string matches exactly). */
  section(heading) {
    return this.page
      .getByRole('main')
      .locator('section')
      .filter({ has: this.page.getByRole('heading', { name: heading, exact: true }) });
  }

  /**
   * A badge next to the customer's name in the Overview tab's Bill to card, by
   * its title: a recall or warranty job's link to its original job ("R",
   * "Recall for #1039 · AUTO Service Call"), the original job's links back
   * ("Recalled by #1040 · AUTO Service Call"), and "N/C" ("No Charge —
   * excluded from conversion reporting"). Read on 10 Dec 2026.
   */
  billToBadge(title) {
    return this.section('Bill to').getByTitle(title, { exact: true });
  }

  /** A value under "Job details": "Business unit", "Job type", "Priority", "Customer PO" … */
  detail(label) {
    return this.section('Job details')
      .locator('dl > div')
      .filter({ has: this.page.getByRole('term').filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) }) })
      .getByRole('definition');
  }

  /** The job's status badge in the Status card, such as "Scheduled". */
  status(name) {
    return this.section('Status').getByTitle(name, { exact: true });
  }

  /**
   * A visit on the Appointments tab, by its number ("#1000-1"): one line with
   * its date, time range, length and status badge, e.g.
   * "#1000-1  Dec 7, 2026  10:00 AM – 12:00 PM  2h  Unassigned".
   */
  visit(number) {
    return this.section(/^\d+ visits?$/).getByText(number, { exact: true }).locator('..');
  }

  /**
   * A visit's whole card on the Appointments tab, by its number ("#1027-1") and
   * its appointment id: its status, values and technicians, and Assign, Edit
   * appointment, Dispatch and Arrive.
   */
  visitCard(number, appointmentId) {
    return new VisitCard(this, { number, appointmentId });
  }

  /** The header's count of visits, such as "2 appointments" (10 Dec 2026). */
  get appointmentCount() {
    return this.page.getByRole('main').getByText(/^\d+ appointments?$/);
  }

  /**
   * The Appointments tab's Add Appointment. Returns the Add appointment panel;
   * nothing is saved until its Schedule Appointment.
   */
  async openAddAppointment() {
    await this.section(/^\d+ visits?$/).getByRole('button', { name: 'Add Appointment', exact: true }).click();
    const panel = new AppointmentPanel(this.page, 'Add appointment', { jobId: this.id });
    await expect(panel.root).toBeVisible();
    return panel;
  }

  /** The Status card's "Job notifications" switch. A new job starts with it on. */
  get jobNotificationsSwitch() {
    return this.section('Status').getByRole('switch', { name: 'Job notifications', exact: true });
  }

  /** The line under the switch, such as "Silenced for this job only." once it is off. */
  jobNotificationsHint(text) {
    return this.section('Status').getByText(text, { exact: true });
  }

  /**
   * Turns the job's notifications off with the switch and returns the PATCH
   * /api/v1/jobs/<id>/notifications response. The wait starts before the click.
   */
  async turnOffJobNotifications() {
    await expect(this.jobNotificationsSwitch).toBeChecked();
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'PATCH' &&
          new URL(response.url()).pathname === `${API.jobs}/${this.id}/notifications`,
        { timeout: TIMEOUTS.action },
      ),
      this.jobNotificationsSwitch.click(),
    ]);
    return response;
  }

  /**
   * A toast message, such as "Dispatched". Toasts have the role status, so
   * this doesn't also match the same words elsewhere on the page.
   */
  toast(text) {
    return this.page.getByRole('status').getByText(text, { exact: true });
  }

  /**
   * Waits for the page's GET /api/v1/jobs/<id>/invoice response: the job's
   * invoice, with its lines and totals in cents. The page loads it with the
   * job, so start it with open():
   * `const [invoice] = await Promise.all([jobPage.waitForInvoice(), jobPage.open()])`.
   */
  waitForInvoice() {
    return this.page.waitForResponse(
      response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${API.jobs}/${this.id}/invoice`,
      { timeout: TIMEOUTS.navigation },
    );
  }

  /**
   * Waits for the page's GET /api/v1/jobs/<id>/events response (?page=1&pageSize=25):
   * the job's History, newest first, each event with its kind and detail. The
   * page loads it when the History tab is opened, so start it with the click:
   * `const [events] = await Promise.all([jobPage.waitForEvents(), jobPage.tab('History').click()])`.
   */
  waitForEvents() {
    return this.page.waitForResponse(
      response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${API.jobs}/${this.id}/events`,
      { timeout: TIMEOUTS.action },
    );
  }

  get jobActionsButton() {
    return this.page.getByRole('button', { name: 'Job actions', exact: true });
  }

  /** On the Invoice tab. */
  get invoiceActionsButton() {
    return this.page.getByRole('button', { name: 'Invoice actions', exact: true });
  }

  /** An item of the open Job Actions or Invoice Actions menu. Its name ends with the hint shown under it, so it is matched by its start. */
  menuItem(name) {
    return this.page.getByRole('menuitem', { name: new RegExp(`^${escapeRegExp(name)}\\b`) });
  }

  /** Closes the open Job Actions or Invoice Actions menu without choosing anything. */
  async closeMenu() {
    await this.page.keyboard.press('Escape');
    await expect(this.page.getByRole('menu')).toBeHidden();
  }

  /**
   * Job Actions > Recall or Warranty (`action`) on a completed job. Returns the
   * panel it opens, titled `panelTitle` ("Recall Job" or "Create Warranty").
   * Nothing is saved yet. On a job that isn't completed both items are
   * disabled, and the line under each says why (10 Dec 2026).
   */
  async openFollowUpJob(action, panelTitle) {
    await this.jobActionsButton.click();
    await expect(this.menuItem(action)).toBeEnabled();
    await this.menuItem(action).click();
    const panel = new FollowUpJobPanel(this.page, panelTitle);
    await expect(panel.root).toBeVisible();
    return panel;
  }

  get jobCompletedToast() {
    return this.page.getByText('Job completed', { exact: true });
  }

  get paymentRecordedToast() {
    return this.page.getByText('Payment recorded', { exact: true });
  }

  /**
   * Job Actions > Complete Job on a job with a visit that isn't Done, such as a
   * booked job: the app asks for a Confirmation first. Returns it; its
   * continueToPanel() opens the Complete Job panel.
   */
  async openCompleteJob() {
    await this.jobActionsButton.click();
    await this.menuItem('Complete Job').click();
    const confirmation = new CompleteJobConfirmation(this.page, this.id);
    await expect(confirmation.root).toBeVisible();
    return confirmation;
  }

  /**
   * A status chip in the Invoice tab's "Invoice #<n>" card, by its title:
   * "Pending", "Needs review", and "N/C" on a No Charge job (10 Dec 2026). The
   * same card has Print, SMS and Email; tests never use them.
   */
  invoiceChip(title) {
    return this.section(/^Invoice #\d+$/).getByTitle(title, { exact: true });
  }

  /** The Invoice tab's Services card. Its heading counts the lines: "Services (1)". */
  get servicesSection() {
    return this.section(/^Services\b/);
  }

  /** A line in the Services card, by the service's name. */
  serviceLine(name) {
    return this.servicesSection.getByRole('row').filter({ hasText: name });
  }

  /** Services > Add a service, for the invoice with this id. */
  async openAddService(invoiceId) {
    await this.servicesSection.getByRole('button', { name: 'Add a service', exact: true }).click();
    const panel = new AddServicePanel(this.page, invoiceId);
    await expect(panel.root).toBeVisible();
    return panel;
  }

  /**
   * Invoice Actions > Add a payment (enabled once the job is completed).
   * Returns the dialog and its GET /api/v1/accounting/payment-options response,
   * which lists the payment types with their ids.
   */
  async openAddPayment() {
    await this.invoiceActionsButton.click();
    const [options] = await Promise.all([
      this.page.waitForResponse(
        response => response.request().method() === 'GET' && new URL(response.url()).pathname === API.paymentOptions,
        { timeout: TIMEOUTS.action },
      ),
      this.menuItem('Add a payment').click(),
    ]);
    const dialog = new PaymentDialog(this.page);
    await expect(dialog.root).toBeVisible();
    return { dialog, options };
  }

  /** A figure in the Invoice tab's Totals card: "Subtotal", "Tax", "Total", "Paid", "Balance" … */
  invoiceTotal(label) {
    return this.section('Totals')
      .locator('dl > div')
      .filter({ has: this.page.getByRole('term').filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) }) })
      .getByRole('definition');
  }
}

module.exports = { JobPage };
