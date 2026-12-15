// Shared values. Page titles and messages were read from the QA app on
// 23 Nov 2026; headings and ready markers on 25 Nov 2026, and for Dashboard
// and Reports on 7 Dec 2026, once they were built (they had been "Planned for
// … phase" placeholders).

const TITLE_SUFFIX = ' — Bruce Ops';

// Sidebar modules.
// - `title`: the page title without the suffix.
// - `landsOn`: where the app redirects.
// - `ready`: what the page shows once it has rendered: its level-1 heading
//   (`heading`; true = any), a text inside <main> (`text`) or a button (`button`).
//   Dispatch has no level-1 heading.
const MODULES = [
  // The heading is the dashboard's name: "Modular Dashboard", the default one.
  { name: 'Dashboard', path: '/', title: 'Dashboard', ready: { heading: true } },
  { name: 'Dispatch', path: '/dispatch', title: 'Dispatch', ready: { button: 'Refresh board' } },
  // The heading is the week shown, for example "Nov 22 – 28, 2026".
  { name: 'Schedule', path: '/schedule', title: 'Schedule', ready: { heading: true } },
  { name: 'Call Booking', path: '/calls', title: 'Call Booking', ready: { heading: 'Calls' } },
  { name: 'Jobs', path: '/jobs', title: 'Jobs', ready: { heading: 'Jobs' } },
  // The heading ends with a count, for example "Unsold Estimates 0".
  { name: 'Follow Up', path: '/follow-up', landsOn: '/follow-up/unsold-estimates', title: 'Unsold Estimates', ready: { heading: /^Unsold Estimates\b/ } },
  { name: 'Customers', path: '/customers', title: 'Customers', ready: { heading: 'Customers' } },
  { name: 'Memberships', path: '/memberships', title: 'Memberships', ready: { heading: 'Memberships' } },
  { name: 'Pricebook', path: '/pricebook', title: 'Services', ready: { heading: 'Services' } },
  { name: 'Inventory', path: '/inventory', title: 'Inventory Items', ready: { heading: 'Items Overview' } },
  { name: 'Accounting', path: '/accounting/journal-entries', title: 'Journal Entries', ready: { heading: 'Journal Entries' } },
  // Its side menu has a level-1 heading "Reports" too.
  { name: 'Reports', path: '/reports', title: 'Reports', ready: { heading: 'All Reports' } },
  { name: 'Import', path: '/import', title: 'Import', ready: { heading: 'Import' } },
  { name: 'Settings', path: '/settings', title: 'Settings', ready: { heading: 'Settings' } },
];

const API = {
  health: '/api/v1/health',
  login: '/api/v1/auth/login',
  refresh: '/api/v1/auth/refresh',
  /** POST creates a customer and its first location (Call Booking > New Customer). */
  customers: '/api/v1/customers',
  /** GET searches service locations (Call Booking: ?name=, ?phone= …). */
  locations: '/api/v1/locations',
  /** POST books a job from a Call Booking call card. */
  bookJob: '/api/v1/calls/book',
  /** GET /api/v1/jobs/<id> returns a job with its appointments. POST /api/v1/jobs/<id>/appointments adds a visit (Add Appointment). */
  jobs: '/api/v1/jobs',
  /** PATCH /api/v1/contacts/<id> saves a changed contact method. New ones go to POST /api/v1/customers/<id>/contacts. */
  contacts: '/api/v1/contacts',
  /**
   * GET /api/v1/projects/<id> reads a project; PATCH saves Edit Project's changed fields. …/<id>/jobs: GET lists the project's jobs,
   * POST {jobId} attaches one. …/<id>/appointments, …/<id>/history and …/<id>/attachable-jobs: GET. A customer's projects are at
   * /api/v1/customers/<id>/projects (GET; POST {locationId} creates one).
   */
  projects: '/api/v1/projects',
  /** POST /api/v1/invoices/<id>/items adds a line to a job's invoice. GET /api/v1/jobs/<id>/invoice reads that invoice. */
  invoices: '/api/v1/invoices',
  /** POST records a payment and applies it to invoices (the payment dialog's Save payment). */
  payments: '/api/v1/accounting/payments',
  /** GET: the payment types ({ id, label, attribute }) and credits the payment dialog offers. */
  paymentOptions: '/api/v1/accounting/payment-options',
  /** GET: the Accounting > Invoices list. Its search sends ?q=<invoice number>. */
  invoiceRegister: '/api/v1/accounting/invoice-register',
  /** GET: the Accounting > Customer Payments list. Its search sends ?q=<payment number>. */
  paymentRegister: '/api/v1/accounting/payment-register',
  /** POST: the figures of Dashboard cards. The page sends one call per batch of cards on screen; cards below them load when scrolled to. */
  dashboardData: '/api/v1/dashboard/data',
  /** GET: the Reports list. Its search sends ?q=<text>. */
  reports: '/api/v1/reports',
  /**
   * POST /api/v1/appointments/<id>/technicians, /dispatch and /arrive, each with {technicianIds}: a visit's Assign, Dispatch and Arrive.
   * PATCH /api/v1/appointments/<id> saves the Edit appointment panel. GET ?from=&to= lists the Schedule's visits for a range of dates.
   */
  appointments: '/api/v1/appointments',
  /** GET: the tenant's technicians, with availability and clockedInAt. Call Booking and the job page load it; the job page also asks for ?businessUnitId=. */
  technicians: '/api/v1/technicians',
  /** GET: Settings > Communications > Technician Notifications, each message's text and email switch ({ jobBooked: { text, email, … } }). */
  technicianNotifications: '/api/v1/settings/technician-notifications',
  /**
   * POST builds an estimate on a job. GET /api/v1/estimates/<id> reads one, with its items, totals in cents,
   * opportunity and created jobs. POST /api/v1/estimates/<id>/items adds a line; POST …/<id>/sell sells it.
   */
  estimates: '/api/v1/estimates',
  /** GET: the pricebook search of the estimate's Add a Service panel (?q=<code>&kind=service). */
  itemSearch: '/api/v1/invoices/item-search',
  /** GET: Follow Up > Unsold Estimates, one row per opportunity (?from=&to=&stage=open). */
  followUpOpportunities: '/api/v1/follow-up/opportunities',
  /** GET: Follow Up > Sold Estimates, the sales waiting to be booked (?from=&to=). */
  followUpSoldEstimates: '/api/v1/follow-up/sold-estimates',
};

const MESSAGES = {
  wrongCredentials: 'That username and password do not match.',
};

const TIMEOUTS = {
  test: 60_000,
  expect: 10_000,
  action: 15_000,
  navigation: 30_000,
  signIn: 20_000,
  /** The setup test gets this much for each sign-in (one per worker slot). */
  signInPerSlot: 90_000,
  pageReady: 15_000,
  /** Longest wait for a page's API calls to finish. */
  apiSettle: 10_000,
  /** No API call running for this long counts as finished. */
  apiQuietWindow: 500,
};

module.exports = { TITLE_SUFFIX, MODULES, API, MESSAGES, TIMEOUTS };
