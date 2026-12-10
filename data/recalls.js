// Recall and warranty test data: what a job's Job Actions menu, the Recall Job
// and Create Warranty panels and the follow-up jobs say, and when the test
// books each job. Read from the automation tenant on 10 Dec 2026 (original job
// #1039, recall job #1040, warranty job #1041).
const { JOB_TYPE, serviceCall } = require('./jobs');
const { tenantToday } = require('./estimates');

/**
 * The two follow-up jobs that Job Actions books from a completed job. Both are
 * booked as No Charge for the original job's customer and service location,
 * with POST /api/v1/calls/book.
 * - action, disabledReason: the Job Actions item, and the line it shows under
 *   its name while the job isn't completed (the item is disabled then).
 * - panelTitle, panelLead: the panel's title, and the words before the link
 *   to the original job ("Recall of #1039: AUTO Service Call").
 * - summaryPrefix: put before the original job's summary in the panel's
 *   Summary box.
 * - requestField: the booking request's link to the original job's id.
 * - flag, originField: the new job's own flag and its link to the original
 *   job ({ id, number, jobType }); reverseField: the original job's list of
 *   these follow-up jobs.
 * - bookedAs: the "job.booked" event's bookedAs, in the job's History.
 * - badge, badgeTitle, reverseBadgeTitle: the link in each job's Bill to card,
 *   from the follow-up job to the original one and back.
 */
const FOLLOW_UPS = {
  recall: {
    action: 'Recall',
    disabledReason: 'Only a completed job can be recalled',
    panelTitle: 'Recall Job',
    panelLead: 'Recall of',
    summaryPrefix: 'Possible recall: ',
    requestField: 'recallForJobId',
    flag: 'isRecall',
    originField: 'recallFor',
    reverseField: 'recalledBy',
    bookedAs: 'recall',
    badge: 'R',
    badgeTitle: (number, jobType) => `Recall for #${number} · ${jobType}`,
    reverseBadgeTitle: (number, jobType) => `Recalled by #${number} · ${jobType}`,
  },
  warranty: {
    action: 'Warranty',
    disabledReason: 'Only a completed job can be booked as warranty work',
    panelTitle: 'Create Warranty',
    panelLead: 'Warranty on',
    summaryPrefix: 'Warranty: ',
    requestField: 'warrantyForJobId',
    flag: 'isWarranty',
    originField: 'warrantyFor',
    reverseField: 'warrantiedBy',
    bookedAs: 'warranty',
    badge: 'W',
    badgeTitle: (number, jobType) => `Warranty for #${number} · ${jobType}`,
    reverseBadgeTitle: (number, jobType) => `Warranty work booked #${number} · ${jobType}`,
  },
};

/** How the panels and the follow-up jobs show No Charge, word for word. */
const NO_CHARGE = {
  label: 'N/C',
  /** The panel's line under its title. */
  panelNote: 'The customer and service location come from that job. This job is booked as No Charge.',
  /** The title of the panel's N/C chip. */
  panelChipTitle: 'Excluded from conversion reporting',
  /** The title of the follow-up job's N/C badge in its Bill to card. */
  badgeTitle: 'No Charge — excluded from conversion reporting',
  /** The title of the N/C chip on the follow-up job's Invoice tab, next to Pending and Needs review. */
  invoiceChipTitle: 'N/C',
};

/** What the panel's Job Type list shows until a job type is chosen. */
const JOB_TYPE_PLACEHOLDER = 'Select a job type';

/** "2026-12-10" and 7 → "2026-12-17": calendar days, so no time zone can shift the date. */
function addDays(date, days) {
  const moment = new Date(`${date}T00:00:00Z`);
  moment.setUTCDate(moment.getUTCDate() + days);
  return moment.toISOString().slice(0, 10);
}

/**
 * The three jobs the test books. Their dates are counted from today's date in
 * the tenant's time zone (America/Winnipeg), so they are in the future for the
 * tenant and for the browser. Start times are in the browser's time zone
 * (BM_TIMEZONE), which the panels' "Job Start Time (IST)" label names.
 * - original: Scenario 2's service call (High priority, 10:00, no technician)
 *   a week ahead. The test completes it before its visit, which marks the
 *   visit Unused.
 * - recall: two weeks ahead at 14:00; warranty: the day after at 15:00. India
 *   is 11.5 hours ahead of Winnipeg (10.5 in summer), so these visits fall on
 *   the same date in both time zones. The test still works out the tenant's
 *   date of each visit from its start, instead of assuming it.
 */
function recallJobs(testData, now = new Date()) {
  const today = tenantToday(now);
  const followUp = (daysAhead, startTime) => ({
    jobType: JOB_TYPE.name,
    durationMinutes: JOB_TYPE.durationMinutes,
    date: addDays(today, daysAhead),
    startTime,
  });
  return {
    original: { ...serviceCall(testData), date: addDays(today, 7) },
    recall: followUp(14, '14:00'),
    warranty: followUp(15, '15:00'),
  };
}

module.exports = { FOLLOW_UPS, NO_CHARGE, JOB_TYPE_PLACEHOLDER, addDays, recallJobs };
