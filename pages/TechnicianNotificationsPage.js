const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { API, TIMEOUTS } = require('../config/constants');

// Settings > Communications > Technician Notifications
// (/settings/communications/technician-notifications). Read from the automation
// tenant on 7 and 8 Dec 2026. Tests only read this page: they never tick a box,
// open a message or save.
// - "Texts and emails sent to technicians automatically when the office books
//   work for them." Texts go to the mobile phone on the technician's profile.
// - Its one message, "Job booked", has two checkboxes: "Job booked by text" and
//   "Job booked by email".
// - The page reads GET /api/v1/settings/technician-notifications:
//   { data: { jobBooked: { text, email, textMessage, emailFrom, … },
//   messageTemplates: { jobBooked } } }.
class TechnicianNotificationsPage extends BasePage {
  get path() {
    return '/settings/communications/technician-notifications';
  }

  /** Loads the page and returns its GET /api/v1/settings/technician-notifications response. */
  async open() {
    const [response] = await Promise.all([this.waitForSettings(), super.open()]);
    await expect(this.heading).toBeVisible();
    return response;
  }

  get heading() {
    return this.page.getByRole('main').getByRole('heading', { level: 1, name: 'Technician Notifications', exact: true });
  }

  /** A message's box for one channel: checkbox('Job booked', 'text') is "Job booked by text". */
  checkbox(message, channel) {
    return this.page.getByRole('main').getByRole('checkbox', { name: `${message} by ${channel}`, exact: true });
  }

  waitForSettings() {
    return this.page.waitForResponse(
      response => response.request().method() === 'GET' && new URL(response.url()).pathname === API.technicianNotifications,
      { timeout: TIMEOUTS.navigation },
    );
  }
}

module.exports = { TechnicianNotificationsPage };
