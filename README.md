# Brucemech Automation

Playwright UI and API tests for the Brucemech CRM ("Bruce Ops") QA environment.

This is a separate project. It reaches the app only through its URL and APIs, and it contains no CRM application files.

**Status:** foundation only. It has the configuration, sign-in setup, fixtures, BasePage, the login and smoke tests, and the safety checks described below. Module scenarios come next.

## Requirements

- Node.js 24. Node 22.19 or later also works.
- Playwright 1.62.0 browsers. If they aren't cached yet, run `npx playwright install chromium`.

## First-time setup

```powershell
npm ci
Copy-Item .env.example .env.qa   # then fill in the logins
```

- Fill in at least `BM_ADMIN_USERNAME` and `BM_ADMIN_PASSWORD`. A role left empty is skipped.
- On a PC where Kaspersky scans HTTPS, set `BM_TRUST_SYSTEM_CA=true` (see Troubleshooting).

## Commands

| Command | What it does |
|---|---|
| `npm test` | Sign-in setup, then every test except the dispatch test |
| `npm run test:smoke` | Setup, then the `@smoke` tests |
| `npm run test:login` | Setup, then the `@login` tests |
| `npx playwright test --grep @call-booking` | Setup, then the Call Booking tests (each run creates a customer in QA) |
| `npx playwright test --grep @billing` | Setup, then the billing test (each run completes a job and records a $150.00 cash payment in QA) |
| `npx playwright test --grep @estimates` | Setup, then the estimate test (each run books two jobs and sells a $95.00 estimate in QA) |
| `npx playwright test --grep @recall` | Setup, then the recall test (each run completes a job and books a No Charge recall job and warranty job from it in QA) |
| `npx playwright test --grep @visits` | Setup, then the visit test (each run books a job, moves its visit and adds a return visit in QA) |
| `npx playwright test --grep @projects` | Setup, then the project test (each run creates a project for a new customer, attaches a booked job to it and books a second job from it in QA) |
| `npm run test:dispatch` | Setup, then only the dispatch test, with one worker. Run it on its own, after AUTO Technician 2 has been clocked out by hand (see Environments). Each run completes a same-day job with AUTO Technician 2, who stays clocked in. |
| `npm run test:headed` | Everything except the dispatch test, with the browser visible |
| `npm run auth` | Only the sign-in setup (refreshes the saved sessions) |
| `npm run report` | Opens the last HTML report |
| `npm run scan` | Checks `reports/` for logins and tokens and says whether it is safe to share. `npm run scan -- <folder>` checks other folders. |

`npm test` and `npm run test:headed` leave out the dispatch test with `--grep-invert "(^|\s)@dispatch(\s|$)"`. It matches only the whole tag `@dispatch`, so tests tagged, for example, `@dispatch-board` or `@dispatcher` still run. Each run of the dispatch test leaves AUTO Technician 2 clocked in, and it can't run again until they are clocked out by hand. Plain `npx playwright test` still runs every test, the dispatch test included.

Every run ends with a **safety check** printed under the results (see Reports and security).

## Environments

- `BM_ENV` picks the file `.env.<name>`. The default is `qa`.
- To switch in PowerShell: `$env:BM_ENV='uat'; npm test`.
- Real environment variables, such as CI secrets, override the file.
- Each tenant (company) has its own subdomain, so a second tenant gets its own `.env` file.
- `.env.qa` points at the automation tenant **BruceMech Automation QA** (`https://brucemech-qa-auto.crm.brucemech.com`, workspace `brucemech-qa-auto`) since 27 Nov 2026. Before that it was the shared manual QA tenant (`qa-tqm`). Its logins must be accounts of that tenant.
- Saved sessions are kept in a folder per tenant host (`.auth/<host>/`). Changing `BM_BASE_URL` therefore never reuses another tenant's sessions; the next run signs in again. The auth pacer's budget (`.auth/auth-calls.<env>.json`) stays shared, because the server's limit may cover every tenant.
- Setup the tests need in the tenant (`data/jobs.js`, `data/billing.js`, `data/estimates.js`). A new tenant needs the same:
  - Business unit **BruceMech Automation QA**.
  - Job type **AUTO Service Call**: Normal priority, 2 hours, no business unit (so it is offered in all of them). It was created on 30 Nov 2026 for the job booking test, because the tenant had no job types. Without it, the test fails when it can't find the option.
  - General ledger account **4000 - Revenue - Income - Income** and payment type **Cash**: both come with a new tenant. The billing test puts its typed service line on that account and pays in cash.
  - Pricebook service **AUTO-DIAG** "AUTO Diagnostic Service" (`data/estimates.js`), for the estimate test: a static $95.00 price, Taxable, general ledger account 4000 - Revenue - Income - Income, active in every business unit. Created by hand on 9 Dec 2026, because the tenant's Pricebook had no active services and an estimate line must come from it. Tests only pick it; they never change or deactivate it.
  - **BruceMech Automation QA** in the estimate's "Sold by" list (Sold / Convert). It was the first name there on 9 Dec 2026.
  - **Customer Notifications and Technician Notifications all off** (Settings > Communications; checked 3 Dec 2026). Tests book and complete jobs, which would otherwise email or text the customer (booking confirmation, reminder, completion survey) and the technician.
  - Technician **AUTO Technician 2** (`data/dispatch.js`), for the dispatch test: Technician role, business unit BruceMech Automation QA, status Invited (never signed in). Set up by hand on 8 Dec 2026. AUTO Technician 3 is the second automation technician and AUTO Technician 1 a spare. Tests never dispatch the technician linked to the existing Technician login.
    - Before each run of the dispatch test the technician must be available, off a meal break and **not clocked in**. The test checks this before it creates anything and fails if not; it never changes the technician by hand.
    - Before it creates anything, the test also checks that every Technician Notification is off (Settings > Communications > Technician Notifications), and stops if one is on. Otherwise assigning and dispatching could text or email the technician, whose mobile phone is not a fictional 555 number. The test never changes notification settings or phone numbers.
    - Arrive clocks the technician in, and Complete Job doesn't clock them out (8 Dec 2026). So after a run, clock them out by hand before the next one, or that run stops at the check. That is why `npm test` leaves the dispatch test out; run it with `npm run test:dispatch`.
    - Arrive may reopen the technician's earlier clock entry of the day instead of starting a new one (seen 8 Dec 2026; an open question, not a known bug), so the clock-in time the test notes can be before the Arrive. The test checks only that the technician is clocked in: not the clock-in time, and not that a new time entry was started.
    - The test books a 2-hour visit for later today, at the first quarter hour at least 30 minutes ahead. The visit must start and end on the same date in India and in the tenant's time zone (America/Winnipeg). So the latest start is 21:45 IST, which a run at 21:15 still gets. The test runs from 11:30 IST (10:30 when Winnipeg is on summer time) to 21:15 IST. From about 21:16 IST until the next morning's start, it is skipped, with the reason.

## Authentication

- **Refresh tokens are single-use.** The app calls `POST /api/v1/auth/refresh` on every page load and gets a new `bruce_rt` cookie (httpOnly, valid 30 days) and a 10-minute access token. A second browser starting from an already-used session gets 401. So:
  - The `setup` project (`auth/auth.setup.js`) runs before the tests. For every role with credentials, it signs in **once per parallel worker slot** and saves `.auth/<tenant host>/<env>-<role>-<slot>.json`. These files are gitignored because they contain tokens.
  - After each test, the `context` fixture saves the refreshed session back to the slot's file, so the slot's next test starts from the newest token.
  - With 2 workers, a run signs in twice per role.
  - Only one run at a time from this folder: runs share the session files (see Known limitations).
- **Roles are independent.**
  - A role with no login in `.env.<env>` is skipped, and so are the tests that need it.
  - If the Field Manager or Technician sign-in fails, that role's tests are skipped and the Admin tests still run. The safety check then names the role and the reason, and marks the run as failed.
  - If the Admin sign-in fails, the run stops, because most tests need Admin.
  - Sign-ins are never retried, so a wrong password isn't tried twice (account lockout).
- **Real logins are typed only while nothing is recorded.**
  - Sign in with `loginPage.signInAs('admin')`. It refuses to type while trace, video or screenshots are on.
  - Turn recording off at the top of the test file: `test.use({ trace: 'off', video: 'off', screenshot: 'off' })`. A setting made in the file also wins over `--trace on`, UI mode and the VS Code extension.
  - `loginPage.signIn({ username, password })` is for made-up values only, like the unknown-user test.
  - If a sign-in fails, the typed values are cleared before Playwright saves anything about the failure. In worker processes that type a real login, Playwright's text snapshot of the page for failed tests (`error-context.md`) is also switched off: it would include the value of every input.
  - `locator.fill()` puts the typed value in the report's step title, so logins are set inside the page instead (`fillWithoutReporting`). Never use `fill()` with a real credential.
- **The QA server limits sign-in and session-refresh calls.**
  - Above about 20 a minute it answers `429 Too many attempts. Try again in N seconds` (seen 25 Nov 2026). It isn't known yet whether the limit is per user or per network address, so other people on the same network may share it.
  - Every test that opens the app makes one refresh call; a sign-in makes two.
  - The app treats a 429 on refresh as signed out: it sends the page to `/login`, the page stays blank, and the signed-out state is stored in localStorage.
  - So every such call is booked first in `.auth/auth-calls.<env>.json` (`utils/authPacer.js`). When the last minute's budget (`BM_AUTH_CALLS_PER_MINUTE`, default 12) is used up, the test waits before it starts, and the wait is added to its timeout.
  - The budget is shared, through that file and a lock file next to it, by every process that runs from this folder with the same `BM_ENV`: all workers of a run, the end-of-run rotation, back-to-back runs, and separate runs at the same time (for example a terminal run and the VS Code extension).
  - It doesn't cover other copies of the project, other PCs or CI, scripts that don't use the fixtures, or people using QA in a browser.
  - 12 is a conservative, temporary setting until the devs confirm the real limit and whether it is per user or per network.
  - If a refresh still fails, the test gets a `session-refresh-failed` note, and the slot keeps its last signed-in state for its next test.
- **Sessions are rotated after every run.** `auth/rotate-sessions.js` (global teardown) refreshes each saved session once, so any session cookie captured in this run's traces no longer works. This is the same refresh the app does on every page load; it doesn't sign anyone out.
- **No automatic sign-out yet.** Waiting for the devs to confirm whether signing out ends only that session or all of the user's sessions. Until then each run leaves its sessions open on the server (see Known limitations).
- Brucemech allows several sessions per user, so automation runs don't sign anyone out of their own browser (checked 23 Nov 2026).
- Tests are signed in as **Admin** by default.
  - Pick another role with `test.use({ role: 'technician' })`.
  - Use `test.use({ role: null })` to start signed out.
  - A test whose role has no saved session is skipped, with the reason shown.
- Passwords come only from `.env.<env>` or CI secrets.
- **Second step:** the login page says "Accounts with access to billing or employee records require a second step." The Admin login didn't get one on 23 Nov 2026.
  - If setup ever fails with "Sign-in did not reach the app" and the headings show a verification screen, the account needs that step.
  - Options: an automation user without that access, a test bypass from the devs, or a manual session capture (not built yet).

## Test data

- Each run gets an ID such as `261125-1430-k3f` (`BM_RUN_ID`). Each test attempt gets a key such as `t4f1a2`: a short hash of the test's ID, plus `r1`, `r2` … on retries and `x1`, `x2` … on `--repeat-each` copies.
- The `testData` fixture builds names and emails from both, so two tests (or two attempts of one test) never share a value:
  - `testData.name('Customer')` gives `AUTO 261125-1430-k3f t4f1a2 Customer 1` (the number counts per label).
  - `testData.email('customer')` gives `bm.auto.261125-1430-k3f.t4f1a2.customer1@yopmail.com`.
  - The report notes each test's prefix as `test-data`, so a record in QA can be traced back to its test.
- `testData.phone()` gives a fictional US number such as `(202) 555-0142` (555-0100 to 555-0199 are reserved for fiction). It is random and other testers use the same range, so check it isn't on a record yet before relying on that: `CallBookingPage.findUnusedPhone()` searches locations by phone first.
- `data/customers.js` builds customer data from these (`residentialCustomer(testData)`) and formats addresses the way the customer page shows them.
- **Records are kept for now.** Each Call Booking test, each customer test, the billing test, the dispatch test, the estimate test, the recall test, the visit test and the project test create one customer per run and don't clean it up: deactivation hasn't been checked yet. The test notes it as `created-customer` (number, id and name). The edit test renames its customer to "… Customer 2"; the contacts test adds an office phone to its customer; the contact-edit test adds one and then changes its number and memo.
  - The job booking test also books one job per run. The job stays Scheduled a week ahead, with no technician; it is noted as `created-job`. Cancelling hasn't been checked yet either.
  - The billing test also books a job, completes it and pays its invoice in cash. The job stays Completed and its invoice Paid, and the $150.00 cash payment is kept; they are noted as `created-job` and `created-payment`. The app offers Unapply and Delete Payment on a payment, but the test never uses them.
  - The dispatch test also books a job for later today, assigns, dispatches and arrives AUTO Technician 2 on its visit, and completes the job, which dates its $0 invoice. The job stays Completed, its visit Done and its invoice unpaid at $0; they are noted as `created-job`, `created-visit` and `created-invoice`. The technician stays clocked in: the test notes the clock as `technician-clock-after-complete` but doesn't check it.
  - The estimate test also books a diagnostic job a week ahead, builds an estimate on it with the AUTO-DIAG line, sells it and books the line into a second job two weeks ahead. Both jobs stay Scheduled with no technician and their notifications off; the estimate stays Sold, its opportunity Won, and the second job's invoice keeps the $95.00 line. They are noted as `created-job` (twice) and `created-estimate`. Booking also creates a project holding both jobs, which the test neither notes nor checks. The test never unsells or dismisses the estimate.
  - The recall test also books a job a week ahead and completes it before its visit, then books a recall job and a warranty job from it with Job Actions, two weeks ahead. The original job stays Completed, its visit Unused and its $0 invoice dated; the recall and warranty jobs stay Scheduled with no technician and their notifications off, as No Charge jobs with $0 invoices. They are noted as `created-job` (three times). The test never uses Call Booking's Recall and Warranty, Lead, or the invoices' Print, SMS and Email.
  - The visit test also books a job a week ahead, moves its visit to the next day (14:00–16:30, with special instructions) and adds a return visit a week after that (09:00, with special instructions). The job stays Scheduled with its notifications off, and both visits stay unassigned, so they show on the Schedule and in the Dispatch board's Unassigned list. They are noted as `created-job` and `created-visit` (twice). The test never clicks the edit panel's Delete, Assign or the visit's Appointment actions; the Add appointment panel's booking confirmation box is disabled while the tenant's booking confirmation texts are off, and the test checks that.
  - The project test also books a job a week ahead in Call Booking, creates a project on its customer's location from the customer page, names it and makes it Install and Pending Scheduling with a start and a target completion date, attaches the job to it, and books a second job the day after from the project (Project actions > Book New Job). The project stays Pending Scheduling with both jobs on it; both jobs stay Scheduled with no technician and their notifications off, each with an unassigned visit (on the Schedule and in the Dispatch board's Unassigned list) and a pending $0 invoice. They are noted as `created-project` and `created-job` (twice). The test never detaches a job, copies the project, or uses Add Invoice, Build Estimate or Call Booking's location search; Call Booking's booking confirmation box is disabled while the tenant's booking confirmation texts are off, and the test checks that before booking the second job.
- Register how to undo every record a test creates:
  ```js
  const name = testData.name('Customer');
  const customer = await api.createCustomer({ name });
  testData.track({ type: 'customer', name }, async () => {
    const current = await api.getCustomer(customer.id);
    testData.assertOwned(current.name); // never change a record this test didn't create
    await api.deactivateCustomer(customer.id);
  });
  ```
  - `track()` refuses a record whose name or email doesn't carry this test's key, so cleanup can't reach manual QA data or another test's records.
  - The undo step should load the record again and call `assertOwned()` before changing it.
  - The undo steps run after the test, last-in, first-out. If one fails, the test gets a `cleanup-failed` note.
  - Brucemech never hard-deletes, so "undo" means cancel or deactivate.
- Rules:
  - Touch only records the run created. Other testers work in QA at the same time.
  - Find rows by name or code, never by position.
  - Check changes (deltas), not absolute totals, because shared figures such as stock move under you.
  - Don't put real people's emails or phone numbers on test records.

## Smoke tests

Each module page must:
1. open at the expected URL with the expected title;
2. show its **ready marker**: its main heading, or on pages without one a text or button (`MODULES[].ready` in `config/constants.js`);
3. let its API calls finish: no `/api/` call running for 0.5 s (`monitor.waitForApiToSettle()`). If that doesn't happen within 10 s, the test fails and names the calls still running;
4. show no crash screen, and have no failed API call and no uncaught page error.

Dashboard and Reports have one more test each, on what they show. Neither test clicks anything that saves a setting.
- **Dashboard:** the date range is Today, compared with yesterday. The cards shown first have loaded their figures: Revenue and its three parts, the 18-month trend up to this month, and Company metrics. The cards further down load only when scrolled to, so only their headings are checked.
- **Reports:** All Reports lists the built-in reports "Empty Invoices" and "Jobs without Payments". Searching "payments" asks the server (`GET /api/v1/reports?q=payments`) and lists only the second one.

Why not wait for "network idle": Next.js loads the other pages in the background (13–28 page loads and 80–108 scripts per page, measured 25 Nov 2026). So the network goes idle 5–9 s after a page opens, while the page's own API calls finish 0.4–2 s after it loads.

**Expected API failures** (for example a feature the devs haven't finished) go in `config/knownApiFailures.js`:
- Each entry names the module, method, path and exact status, with a reason and the bug ID.
- A call that matches is noted on the test (`expected-api-failure`) instead of failing it. Anything else still fails, including another status on the same path and calls that get no response.
- If a listed failure stops happening, the passing test gets an `expected-api-failure-not-seen` note, so the entry can be removed.
- Other tests can declare their own with `monitor.expectApiFailures([...])`.

## Never automate

- Send, Email, SMS, or Create-and-Send actions that reach real people. Brucemech sends emails immediately, with no confirmation dialog.
- Booking a job with a technician assigned, or with "Send booking confirmation" ticked. The app then emails and texts the technician, or the customer.
- Posting or exporting accounting batches (QuickBooks).
- One-way settings: inventory tracking activation, the inventory tracking start date, unit-of-measure activation.
- Saving Managed (billable) technicians.
- Online payments (GoodLeap, Braintree), and an estimate's Apply for Financing.
- On an estimate: Email this estimate, Print, Unsell, Dismiss and Delete.
- Adding, editing or deactivating Pricebook items. The estimate test only picks AUTO-DIAG.
- In the payment dialog: any payment type but Cash (the first one, "Email payment link (GoodLeap)", emails the customer), and Save & Add to Batch. On a recorded payment: Unapply, Delete Payment and refunds.
- The ServiceTitan sandbox.
- Clocking a technician in or out, editing time entries, and meal breaks. Arrive clocks the technician in by itself; that is the app's doing, and the dispatch test only reads the clock.
- Changing notification settings (Settings > Communications) or a technician's phone number. The dispatch test only reads Technician Notifications.

## Reports and security

| Path | Contents |
|---|---|
| `reports/html/` | HTML report |
| `reports/results.json` | JSON results |
| `reports/artifacts/` | Traces, screenshots, videos and error context of failed tests |

`reports/`, `test-results/`, `.auth/` and every `.env.*` file except `.env.example` are git-ignored.

**Safety check.** After every run (`reporters/safety-reporter.js`), every file under `reports/` is searched, including the zipped data inside the HTML report and inside traces. It prints counts and file names only, never the values:
- **Passwords** from `.env.<env>`: must be none.
- **Session cookies that still work** (the ones in `.auth/`): must be none.
- **Access tokens**, found by shape (JWT), in `Bearer` headers and in `accessToken` fields: every file holding one is listed with whether its tokens are still valid. They last 10 minutes and can't be revoked.
- **Older session cookies**: counted and listed per file. They stopped working when the sessions were rotated at the end of the run.
- **Usernames**: listed for checking but allowed, because the app itself returns them (`GET /api/v1/auth/me`, the employee list).

The run is marked failed if a password or a working session cookie is found, or if a role's sign-in failed. Valid access tokens only give a warning ("not safe to share yet"), because every failed test's trace holds one for up to 10 minutes.

**Before you share a report**, run `npm run scan` (or `npm run scan -- <folder>` for a copied folder). It ends with `Safe to share: yes` or `Safe to share: NO` (exit code 1): NO means a password, a working session cookie, or an access token that is still valid or of unknown expiry. Wait until the time it shows, then scan again.

What a report can still contain:
- Older session cookies and expired access tokens, in traces of failed tests (and in every trace with `--trace on`).
- **QA data on screen**: screenshots, videos, traces and `error-context.md` show whatever was on the page, such as customer names and addresses. Share reports only within the team.

## Known limitations

**Concurrent runs**
- Run one test run at a time from this folder. Two runs at once (two terminals, or a terminal and the VS Code extension) share `.auth/<tenant host>/<env>-<role>-<slot>.json`: the second run's setup replaces the first run's sessions, and either run's end-of-run rotation uses up a token the other is still using. Both then fail with 401s.
- The auth pacer is shared by such runs, but the session files are not separated per run.
- Separate copies of the project, other PCs and CI have their own session files and their own pacer budget.

**Session cleanup**
- Nothing signs out yet (waiting for the devs to confirm what sign-out ends). Each full run opens 7 sessions on the server (one per role and worker slot, plus the valid-login test), and they stay valid for up to 30 days.
- The rotation at the end of a run refreshes the saved sessions; it doesn't end them. The next run's setup replaces the files, and the older sessions are abandoned but still valid on the server until they expire.
- `.auth/` holds working session cookies between runs. Deleting it removes them from this PC but doesn't end the sessions on the server.
- Sessions of a tenant the project no longer points at (for example the old `qa-tqm` files directly in `.auth/`) are no longer used, rotated or checked by the safety scan. They stay valid on the server until they expire (30 days).
- The rotation runs after a normal run and after a single Ctrl+C. A second Ctrl+C, a closed terminal, a crash or a killed process skips it, so the session cookies in that run's traces keep working. The next run's setup then only replaces the files (the scan reports those cookies as "older"), and `reports/` is emptied at the start of the next run. Don't share reports from a run that didn't finish.
- UI mode keeps its own traces in a temporary folder while it's open and rotates the sessions only when you close it. UI mode and `--reporter=…` also skip the end-of-run safety check; run `npm run scan` afterwards.

**Other**
- Access tokens in traces work for up to 10 minutes and can't be revoked without sign-out.
- The pacer budget (12 a minute) is an estimate of a limit the devs haven't confirmed. If other people on the same network share the limit, tests can still get 429; they then fail with a `session-refresh-failed` note.

## Structure

```
playwright.config.js        projects: setup → chromium; reporters; global teardown
config/env.js               loads .env.<BM_ENV>, checks required values, run ID, roles, session files
config/constants.js         modules (titles, ready markers), API paths, messages, timeouts
config/knownApiFailures.js  API failures accepted for now (empty)
auth/auth.setup.js          signs in per role and worker slot; roles independent; nothing recorded
auth/rotate-sessions.js     after the run: refreshes each saved session once
fixtures/index.js           role, per-slot session + save-back, loginPage, app, api, monitor, testData
pages/BasePage.js           open, waitForReady, readyMarker, expectNoErrorScreen
pages/LoginPage.js          signInAs (real logins, recording guard), signIn (made-up values)
pages/CallBookingPage.js    location search (by phone), New Customer, call card and selected location, Job Details, the banner when booking from a project
pages/CustomerPage.js       customer record: name, type, header details, contact methods, additional info, Edit customer, Edit contact methods, the Projects card (title, rows, Create Project) and the Jobs card's rows; open() returns the saved customer
pages/JobPage.js            job record: title, links, tags, the header's visit count, cards (Job details, Status, Job summary, Bill to badges), Job notifications switch, toasts, visits and visit cards, Add Appointment, Invoice tab (Services, Totals, status chips), History's events, Complete Job, Recall and Warranty, Add a payment; open() returns the saved job
pages/SchedulePage.js       Schedule: the week shown and its GET /api/v1/appointments response, Next week until a date's week
pages/AccountingInvoicesPage.js   Accounting > Invoices: search by invoice number, cells by column
pages/CustomerPaymentsPage.js     Accounting > Customer Payments: search by payment number, cells by column
pages/TechnicianNotificationsPage.js   Settings > Communications > Technician Notifications, read only: the settings it loads, the message boxes
pages/EstimatePage.js       estimate record: header values, Estimate items (lines, checkboxes, Book New Job), Costing, Sale, Created jobs, Unsell's state; open() returns the saved estimate. Also the job's Build Estimate(s) dialog
pages/ProjectPage.js        project record: title, header values, Project type, Edit project, Project actions (Attach Existing Job, Book New Job), the parts menu, Jobs & Appointments (cards, rows), History (event lines); open() returns the saved project
pages/components/AppShell.js   main navigation
pages/components/CreateCustomerPanel.js   Call Booking's Create Customer dialog (manual address, Job Notifications boxes)
pages/components/JobDetailsForm.js        Call Booking's Job Details and Book job
pages/components/EditCustomerPanel.js     the customer page's Edit Customer dialog
pages/components/ContactMethodsPanel.js   the customer page's Edit Contact Methods dialog
pages/components/AddServicePanel.js       the job's Invoice tab: Add a Service (typed lines)
pages/components/CompleteJobPanel.js      the job's Complete Job confirmation and panel
pages/components/PaymentDialog.js         the payment dialog (Add a payment)
pages/components/VisitCard.js             a visit's card on the job's Appointments tab: position ("1 of 2"), status, values, technicians, Assign, Edit appointment, Dispatch, Arrive
pages/components/AppointmentPanel.js      the job's Edit appointment and Add appointment panels (dates, times, End Time, instructions, Delete's state, booking confirmation box)
pages/components/EstimateServicePanel.js  the estimate's Add a Service panel (pricebook search and pick)
pages/components/SellEstimateDialog.js    the estimate's "Who sold this estimate?" dialog (Sold / Convert)
pages/components/FollowUpJobPanel.js      the job's Recall Job and Create Warranty panels (Job Actions > Recall or Warranty)
pages/components/CreateProjectDialog.js   the customer page's Create Project dialog (service location, Next)
pages/components/EditProjectPanel.js      the project page's Edit Project panel (name, type, status, start and target completion dates)
pages/components/AttachJobDialog.js       the project page's Attach existing job dialog and its confirmation
api/ApiClient.js            health check (signed-in calls come later)
data/TestData.js            names, emails and fictional phones per run and test, cleanup register with ownership check
data/customers.js           customer test data, the edit test's changes, the contacts test's phone, the contact-edit test's changes, address format
data/jobs.js                job booking data (the tenant's job type and business unit), date and time formats
data/billing.js             the billing test's typed service line and cash payment, money formats
data/dispatch.js            the dispatch test's technician, and a visit time later today on the same date for the browser and the tenant
data/estimates.js           the estimate test's pricebook service, Sold by, the estimate page's messages, the tenant's date
data/recalls.js             the recall test's follow-up jobs (what the menu, the panels and the badges say), No Charge's wording, its three jobs' dates
data/visits.js              the visit test's job, move and return visit (dates and times), what the appointment panels, cards and toasts say, the History event kinds
data/projects.js            the project test's two jobs and project changes, what the project's dialogs, Call Booking's banner and the History say, the History event kinds
utils/pageMonitor.js        failed API calls, page errors, expected failures, waitForApiToSettle
utils/authPacer.js          keeps sign-in and refresh calls under the server's per-minute limit
utils/artifactScanner.js    searches run output for logins and session tokens
reporters/safety-reporter.js   the safety check at the end of every run
scripts/scan-artifacts.js   npm run scan
utils/logger.js
tests/login/                signed-out redirect, unknown user, valid Admin login
tests/smoke/                health API, main navigation, every module page opens cleanly; what the Dashboard (today's cards and figures, the 18-month trend) and Reports (the built-in reports, the search) show
tests/call-booking/         New Customer creates a residential customer (checked in the response, on the card and on the customer page);
                            Book job books a job for a new customer (checked in the request, the response, the saved job and the job page)
tests/customers/            Edit customer saves new details and keeps the rest (checked in the request, the response, the saved customer and the customer page);
                            Edit contact methods adds a phone (checked in the request, the response, the saved contact methods and the side panel);
                            Edit contact methods updates a phone the test added (checked in the request, the response, the saved contact methods, the side panel and the dialog)
tests/billing/              Bill and collect: a booked job gets a typed line, is completed and paid in cash (checked in the requests, the responses, the saved invoice, the job page, Accounting > Invoices and Customer Payments)
tests/estimates/            Sell an estimate and book the sold work: a pricebook line is sold and booked into a new job (checked in the requests, the responses, the saved estimate, jobs and invoice, the estimate and job pages, and Follow Up > Unsold and Sold Estimates)
tests/recalls/              Recall and warranty: a completed job gets a recall job and a warranty job, both No Charge (checked in the requests, the responses, the panels, the saved jobs and invoices, the job pages and the History)
tests/visits/               Reschedule and return visit: a booked visit is moved after two refused saves, and a return visit is added (checked in the requests, the responses, the panels, the cards and counts, the saved job, the History and the Schedule)
tests/projects/             Projects: a project is created from the customer page and edited, a booked job is attached to it and a second job is booked from it (checked in the requests, the responses, the dialogs, the saved project and jobs, the project and job pages, the customer page and both Histories)
tests/dispatch/             Same-day visit, not part of npm test: with Technician Notifications off, AUTO Technician 2 is assigned, dispatched and arrives, and the job is completed (checked in the requests, the responses, the toasts, the saved job and invoice, the job page, and the technician's clock after Arrive)
```

## Writing a test

```js
const { test, expect } = require('../../fixtures');

test.describe('Customers', { tag: '@customers' }, () => {
  test('opens the customer list', async ({ page, monitor }) => {
    await page.goto('/customers');
    await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
    await monitor.waitForApiToSettle();
    monitor.expectHealthy();
  });
});
```

- Use `getByRole` and `getByLabel` locators; the app has no `data-testid` attributes yet.
- Wait for conditions (a heading, a row, `monitor.waitForApiToSettle()`), not for time. Avoid `waitForTimeout` and `networkidle`.
- Call `monitor.waitForApiToSettle()` before leaving a page with `page.goto()`. A full page load cuts off the old page's calls that are still running:
  - **Cut off, no result:** Playwright reports nothing for such a call, or only `ERR_ABORTED`. The monitor stops waiting for it and can't know whether it would have failed.
  - **Calls that get a result are always checked:** an HTTP status of 400 or more, or a network error such as a reset connection, is recorded and fails `monitor.expectHealthy()`, even if it arrives after the page load.
  - Waiting first lets the old page's calls finish, so they are checked too.
- To check what a save sent back, start `page.waitForResponse(...)` before the click and read the response (see `CreateCustomerPanel.create()`).
- Put tags in the `{ tag }` option. Tags written only in a comment are invisible to `--grep`.
- One browser context per role in a test: two contexts from the same saved session would share one single-use token.
- Don't sign out, switch users or close the page inside a signed-in test: the saved session would stop working for the slot's next tests.

## Troubleshooting

- **`self-signed certificate in certificate chain`** on API calls: antivirus HTTPS scanning re-signs traffic with its own root certificate, which Node doesn't trust. Set `BM_TRUST_SYSTEM_CA=true` so Node also trusts the Windows certificate store. Certificates are still checked.
- **`BM_BASE_URL is not set`**: create `.env.qa` from `.env.example`.
- **Safety check FAILED with "SIGN-IN FAILED"**: that role's login is wrong, locked, or now needs a second step. Fix `.env.qa` or the account; the other roles' tests have run.
- **Safety check found a password or a working session cookie**: don't share that report. Delete `reports/`, find which file it was in (the check names it), and fix the cause before running again.
- **`npm run scan` says `Safe to share: NO` because of access tokens**: wait until the time it shows (at most 10 minutes after the run), then scan again.
- **"Refusing to type a real login while recording is on"**: add `test.use({ trace: 'off', video: 'off', screenshot: 'off' })` at the top of that test file.
- **Tests fail with a `session-refresh-failed` note saying 429**: the server's sign-in/refresh limit was reached, possibly by other people on the same network. Wait a minute and run again, or lower `BM_AUTH_CALLS_PER_MINUTE`.
