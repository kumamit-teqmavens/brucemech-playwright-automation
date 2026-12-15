// Project test data: the two jobs the project test books, the changes it makes
// to its project, and what the project pages, their dialogs, Call Booking and
// the History say. Read from the automation tenant on 15 Dec 2026 (customer
// #1108, project #1002, jobs #1054 and #1055).
const { serviceCall } = require('./jobs');
const { tenantToday } = require('./estimates');
const { addDays } = require('./recalls');

/**
 * What a new project starts with (POST /api/v1/customers/<id>/projects, 15 Dec
 * 2026): the status Bid, and no type, which the page shows as "Not set". The
 * tenant's statuses are Bid, Pending Scheduling, Scheduled, In Progress, Hold,
 * Completed and Canceled; its types Install, Progress Billing with AFP,
 * Progress Billing without AFP, Sales and Service.
 */
const PROJECT_DEFAULTS = { status: 'Bid', type: 'Not set', typePlaceholder: 'Select project type' };

/** What the dialogs, the panel and Call Booking say, word for word (15 Dec 2026). */
const PROJECT_TEXT = {
  /** The heading of the customer page's Create Project dialog. */
  createQuestion: 'Are you sure you want to create a project?',
  editTitle: 'Edit Project',
  attachTitle: 'Attach existing job',
  /** What Attach asks before it attaches the job. */
  attachQuestion: 'Are you sure you want to add this job to the project?',
  attachSummary: (jobNumber, jobType, projectNumber, projectName) =>
    `Job #${jobNumber} — ${jobType} will be added to project #${projectNumber}: ${projectName}.`,
  attachNote: 'Its costs and invoices will be counted against this project.',
  /**
   * Call Booking's line once Book New Job comes from a project, word for word.
   * The spaces around its link and between its sentences may vary, and the
   * apostrophe may be straight or curly.
   */
  bookingBanner: projectNumber =>
    new RegExp(
      `^\\s*This job will be attached to\\s+project #${projectNumber}\\.\\s+Its service location is fixed to the project['’]s\\.\\s*$`,
    ),
  /** A job's link to its project under Job details, and its project.label in the API: "#1002: <name>". */
  projectLabel: (projectNumber, projectName) => `#${projectNumber}: ${projectName}`,
};

/** The project's History events (GET /api/v1/projects/<id>/history), 15 Dec 2026. */
const PROJECT_EVENTS = {
  created: 'project.created',
  edited: 'project.edited',
  statusChanged: 'project.status_changed',
  jobAttached: 'project.job_attached',
};

/** A job's History events (GET /api/v1/jobs/<id>/events) that the test reads. */
const JOB_EVENTS = { booked: 'job.booked', attachedToProject: 'job.attached_to_project' };

/** What the project's History list says for each event, after the person's name and before the time. */
const HISTORY_TEXT = {
  created: customerName => `created this project for ${customerName}`,
  edited: 'edited the project',
  statusChanged: (from, to) => `changed the status from ${from} to ${to}`,
  jobAttached: jobNumber => `attached job #${jobNumber} to this project`,
};

/**
 * The jobs the test books and the changes it makes to its project. Dates are
 * counted from today's date in the tenant's time zone (America/Winnipeg), so
 * they are in the future for the tenant and for the browser. Start times are
 * in the browser's time zone (BM_TIMEZONE), which Call Booking's "Start Time
 * (IST)" label names.
 * - jobA: Scenario 2's service call (High priority, no technician) a week
 *   ahead at 14:00, booked in Call Booking and attached to the project later.
 * - jobB: the same the day after at 15:00, booked from the project with
 *   Project actions > Book New Job.
 * - edits: the project's name (with the test's prefix), type Install, status
 *   Pending Scheduling, a start on job A's date and a target completion four
 *   weeks after that.
 * India is 11.5 hours ahead of Winnipeg (10.5 in summer), so both visits fall
 * on the same date in both time zones.
 */
function projectPlan(testData, now = new Date()) {
  const today = tenantToday(now);
  const jobA = { ...serviceCall(testData, { startTime: '14:00' }), date: addDays(today, 7) };
  const jobB = { ...serviceCall(testData, { startTime: '15:00' }), date: addDays(today, 8) };
  return {
    jobA,
    jobB,
    edits: {
      name: testData.name('Project'),
      type: 'Install',
      status: 'Pending Scheduling',
      startDate: jobA.date,
      targetCompletionDate: addDays(jobA.date, 28),
    },
  };
}

module.exports = { PROJECT_DEFAULTS, PROJECT_TEXT, PROJECT_EVENTS, JOB_EVENTS, HISTORY_TEXT, projectPlan };
