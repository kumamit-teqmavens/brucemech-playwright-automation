// Dispatch lifecycle test data: the technician the test dispatches, and a visit
// time later today that falls on the same date for the browser and the tenant.
const env = require('../config/env');
const { localDate, localDateTime } = require('./jobs');

/**
 * The automation tenant's time zone (Settings > Company Profile). The API's
 * appointment `date` is the visit's date there.
 */
const TENANT_TIME_ZONE = 'America/Winnipeg';

/**
 * The technician the dispatch test assigns, dispatches and marks as arrived.
 * Set up by hand in the automation tenant on 8 Dec 2026 for automation
 * (README > Environments): status Invited (never signed in), Technician role,
 * business unit BruceMech Automation QA. AUTO Technician 3 is the second
 * automation technician and AUTO Technician 1 a spare. Tests never dispatch
 * the technician linked to the existing Technician login.
 */
const TECHNICIAN = 'AUTO Technician 2';

/**
 * A visit later today: the first quarter hour at least `leadMinutes` from now,
 * as `{ date: "2026-12-08", startTime: "12:30" }` in the browser's time zone
 * (BM_TIMEZONE). The visit starts and ends on today's date both there and in
 * the tenant's time zone.
 *
 * India is 11.5 hours ahead of Winnipeg (10.5 in summer), so the two dates
 * differ until 11:30 IST (10:30 in summer). A 2-hour visit must end before
 * midnight IST, so the latest start is 21:45 IST. With the default 30-minute
 * lead and quarter-hour starts, a call at 21:15 IST still gets 21:45. From
 * about 21:16 IST until the dates match again the next morning, there is no
 * such time, and `{ reason }` says why.
 */
function sameDayVisit({ durationMinutes, now = new Date(), leadMinutes = 30, stepMinutes = 15 }) {
  const today = localDate(now);
  const tenantToday = localDate(now, TENANT_TIME_ZONE);
  if (tenantToday !== today) {
    return {
      reason: `it is ${today} in ${env.timezoneId} but still ${tenantToday} in the tenant's time zone (${TENANT_TIME_ZONE})`,
    };
  }
  const step = stepMinutes * 60_000;
  const start = new Date(Math.ceil((now.getTime() + leadMinutes * 60_000) / step) * step);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const dates = [start, end].flatMap(moment => [localDate(moment), localDate(moment, TENANT_TIME_ZONE)]);
  if (dates.some(date => date !== today)) {
    return { reason: `a ${durationMinutes}-minute visit from ${localDateTime(start)} (${env.timezoneId}) would not end on ${today} in both time zones` };
  }
  const [date, startTime] = localDateTime(start).split(' ');
  return { date, startTime };
}

module.exports = { TENANT_TIME_ZONE, TECHNICIAN, sameDayVisit };
