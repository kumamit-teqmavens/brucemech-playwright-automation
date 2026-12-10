const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { API, MODULES, TIMEOUTS } = require('../config/constants');

const MODULE = MODULES.find(module => module.name === 'Schedule');

/** The from and to dates ("2026-12-13") of a GET /api/v1/appointments response's request. */
function weekRange(response) {
  const url = new URL(response.url());
  return { from: url.searchParams.get('from'), to: url.searchParams.get('to') };
}

// Schedule (/schedule). Read from the automation tenant on 10 Dec 2026.
// - It opens on the Week view ("Calendar span": Month, Week, 3 day, Day) of
//   the current week, Sunday to Saturday. The level-1 heading names the week:
//   "Dec 6 – 12, 2026". The URL stays /schedule; only Previous week, Next week,
//   Today and the side calendar change the week.
// - Each week's visits come from one call: GET
//   /api/v1/appointments?from=2026-12-06&to=2026-12-12&pageSize=1500&timeZone=<the browser's>.
//   The dates are in the browser's time zone. After Next week the heading
//   changes first and the call starts a moment later.
// - The response has a row per visit: id (the appointment's), jobId,
//   jobNumber, sequence, status, date (in the tenant's time zone), start, end,
//   technicianIds, specialInstructions, jobTypeName, confirmed, alerts
//   (["unassigned"] for a visit with no technician) …
// - Busy time slots fold visits into "+N overlapping", so tests look for a
//   visit in the rows, not on the calendar.
class SchedulePage extends BasePage {
  get path() {
    return MODULE.path;
  }

  /** Loads the page and returns the GET /api/v1/appointments response of the week it opens on. */
  async open() {
    const [response] = await Promise.all([this.waitForWeek(), super.open()]);
    await expect(this.readyMarker(MODULE.ready)).toBeVisible();
    return response;
  }

  /** A view in "Calendar span": "Month", "Week", "3 day" or "Day". */
  view(name) {
    return this.page.getByRole('radiogroup', { name: 'Calendar span' }).getByRole('radio', { name, exact: true });
  }

  get nextWeekButton() {
    return this.page.getByRole('button', { name: 'Next week', exact: true });
  }

  /**
   * Waits for a GET /api/v1/appointments response for a range of dates; with
   * `after`, only for a range starting after that date. Start it before the
   * page load or the click.
   */
  waitForWeek({ after } = {}) {
    return this.page.waitForResponse(
      response => {
        if (response.request().method() !== 'GET' || new URL(response.url()).pathname !== API.appointments) return false;
        const { from, to } = weekRange(response);
        return Boolean(from && to) && (!after || from > after);
      },
      { timeout: TIMEOUTS.navigation },
    );
  }

  /**
   * Clicks Next week until the week shown holds `date` ("2026-12-18", a date
   * in the browser's time zone), and returns that week's GET
   * /api/v1/appointments response. `current` is the response of the week shown
   * now. Only moves forward, at most `maxClicks` weeks.
   */
  async showWeekOf(date, current, { maxClicks = 8 } = {}) {
    await expect(this.view('Week'), 'the Week view (Next week moves by a week)').toBeChecked();
    let response = current;
    for (let clicks = 0; ; clicks++) {
      const { from, to } = weekRange(response);
      if (from <= date && date <= to) return response;
      if (date < from) throw new Error(`${date} is before the week shown (${from} to ${to}): showWeekOf only moves forward.`);
      if (clicks === maxClicks) throw new Error(`${date} not reached after ${maxClicks} clicks on Next week (last week shown: ${from} to ${to}).`);
      [response] = await Promise.all([this.waitForWeek({ after: from }), this.nextWeekButton.click()]);
    }
  }
}

module.exports = { SchedulePage };
