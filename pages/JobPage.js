const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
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
}

module.exports = { JobPage };
