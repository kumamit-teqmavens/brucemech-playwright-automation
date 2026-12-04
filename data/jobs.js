// Job booking test data, and the way the job page writes dates and times.
const env = require('../config/env');

/** The automation tenant's only business unit. */
const BUSINESS_UNIT = 'BruceMech Automation QA';

/**
 * Created in the automation tenant on 30 Nov 2026 for the job booking test
 * (README > Environments): Normal priority, 2 hours, offered in every
 * business unit. A booked appointment takes the job type's duration.
 */
const JOB_TYPE = { name: 'AUTO Service Call', durationMinutes: 120 };

const DAY = 24 * 60 * 60 * 1000;

/**
 * A High-priority service call a week from today at 10:00, in the browser's
 * time zone (BM_TIMEZONE), with no technician. The PO and summary carry the
 * test's prefix, so the job can be traced back to its test.
 */
function serviceCall(testData, { daysAhead = 7, startTime = '10:00' } = {}) {
  return {
    jobType: JOB_TYPE.name,
    durationMinutes: JOB_TYPE.durationMinutes,
    businessUnit: BUSINESS_UNIT,
    priority: 'High',
    date: localDate(new Date(Date.now() + daysAhead * DAY)),
    startTime,
    customerPo: testData.name('PO'),
    summary: `${testData.name('Job')}: no cool, blowing warm air`,
  };
}

/** "2026-12-07": the date of a moment in the browser's time zone. */
function localDate(moment, timeZone = env.timezoneId) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(moment);
}

/** "2026-12-07 10:00": a moment (such as an ISO string from the API) as date and time in the browser's time zone. */
function localDateTime(moment, timeZone = env.timezoneId) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(moment));
  const part = type => parts.find(p => p.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}`;
}

/** "2026-12-07" → "Dec 7, 2026", as the job's Appointments tab writes it. */
function dateLabel(date) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** "10:00" and 120 minutes → "10:00 AM – 12:00 PM", as the job's Appointments tab writes it. */
function timeRangeLabel(startTime, durationMinutes) {
  const [hours, minutes] = startTime.split(':').map(Number);
  const start = hours * 60 + minutes;
  return `${clockLabel(start)} – ${clockLabel(start + durationMinutes)}`;
}

/** Minutes after midnight → "12:00 PM". Spelled out, because Intl may put a narrow no-break space before AM/PM. */
function clockLabel(minutesAfterMidnight) {
  const hours = Math.floor(minutesAfterMidnight / 60) % 24;
  const minutes = String(minutesAfterMidnight % 60).padStart(2, '0');
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
}

module.exports = { JOB_TYPE, BUSINESS_UNIT, serviceCall, localDate, localDateTime, dateLabel, timeRangeLabel };
