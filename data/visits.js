// Visit test data: when the visit test books its job, moves the first visit
// and adds the return visit, and what the job's appointment panels, cards and
// History say. Read from the automation tenant on 10 Dec 2026 (job #1048,
// visits #1048-1 and #1048-2; the single-visit panel on job #1049).
const { JOB_TYPE, serviceCall } = require('./jobs');
const { tenantToday } = require('./estimates');
const { addDays } = require('./recalls');

/** What the panels, the cards and the toasts say, word for word (10 Dec 2026). */
const APPOINTMENT_TEXT = {
  editTitle: visitNumber => `Edit appointment ${visitNumber}`,
  editSubtitle: 'Reschedule the visit or change who is going.',
  addTitle: 'Add appointment',
  addSubtitle: jobNumber => `Job #${jobNumber}`,
  /** The title of the edit panel's Delete while it is disabled. */
  deleteDisabledReason: 'A job needs at least one appointment',
  endBeforeStart: 'The end time must be after the start time.',
  startTimeRequired: 'Start time is required.',
  /** Under the Add appointment panel's disabled "Send booking confirmation" box. */
  confirmationTextsOff: 'Booking confirmation texts are turned off in Customer Notifications.',
  updatedToast: 'Appointment updated',
  addedToast: 'Appointment added',
};

/** The job's History events for the two changes (GET /api/v1/jobs/<id>/events). */
const APPOINTMENT_EVENTS = { rescheduled: 'appointment.rescheduled', added: 'appointment.added' };

/** 2 → "2 appointments", as the job's header counts its visits. */
const appointmentCountLabel = count => `${count} appointment${count === 1 ? '' : 's'}`;

/** 2 → "2 visits", the heading of the Appointments tab's card. */
const visitsHeading = count => `${count} visit${count === 1 ? '' : 's'}`;

/** 150 → "2h 30m", 120 → "2h": a visit card's Duration. */
function durationLabel(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && `${hours}h`, rest && `${rest}m`].filter(Boolean).join(' ');
}

/** "14:00" and 150 minutes → "16:30", on the same day. */
function endTime(startTime, durationMinutes) {
  const [hours, minutes] = startTime.split(':').map(Number);
  const end = hours * 60 + minutes + durationMinutes;
  if (end >= 24 * 60) throw new Error(`A ${durationMinutes}-minute visit from ${startTime} would end the next day.`);
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}

/**
 * The job the test books and the two changes it makes. Dates are counted from
 * today's date in the tenant's time zone (America/Winnipeg), so they are in
 * the future for the tenant and for the browser. Times are in the browser's
 * time zone (BM_TIMEZONE), which the panels' "Start time (IST)" label names.
 * - job: Scenario 2's service call (High priority, no technician) a week ahead
 *   at 10:00, for the job type's 2 hours.
 * - invalidEndTime: an end time before the booked 10:00 start, which the edit
 *   panel refuses.
 * - reschedule: the first visit moved to the next day, 14:00 to 16:30 (2h
 *   30m, set with Edit Appointment End Time), with special instructions.
 * - returnVisit: a second visit a week after that, at 09:00, with special
 *   instructions and no length (the job type's 2 hours).
 * India is 11.5 hours ahead of Winnipeg (10.5 in summer), so a 09:00 or 10:00
 * visit falls on the day before in the tenant's time zone, and 14:00 on the
 * same day. The test works out the tenant's date of each visit from its
 * start, instead of assuming it.
 */
function visitPlan(testData, now = new Date()) {
  const today = tenantToday(now);
  const job = { ...serviceCall(testData), date: addDays(today, 7) };
  const rescheduleStart = '14:00';
  const rescheduleMinutes = 150;
  return {
    job: { ...job, endTime: endTime(job.startTime, job.durationMinutes) },
    invalidEndTime: '09:00',
    reschedule: {
      date: addDays(today, 8),
      startTime: rescheduleStart,
      endTime: endTime(rescheduleStart, rescheduleMinutes),
      durationMinutes: rescheduleMinutes,
      instructions: `${testData.name('Visit')}: ring the side door`,
    },
    returnVisit: {
      date: addDays(today, 15),
      startTime: '09:00',
      durationMinutes: JOB_TYPE.durationMinutes,
      instructions: `${testData.name('Return visit')}: check the repair`,
    },
  };
}

module.exports = { APPOINTMENT_TEXT, APPOINTMENT_EVENTS, appointmentCountLabel, visitsHeading, durationLabel, visitPlan };
