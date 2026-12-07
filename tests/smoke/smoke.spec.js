const { test, expect } = require('../../fixtures');
const env = require('../../config/env');
const { BasePage } = require('../../pages/BasePage');
const { MODULES, TITLE_SUFFIX, API } = require('../../config/constants');
const KNOWN_API_FAILURES = require('../../config/knownApiFailures');
const { localDate, dateLabel } = require('../../data/jobs');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const DAY = 24 * 60 * 60 * 1000;

/**
 * The automation tenant's time zone (Settings > Company Profile). The Dashboard
 * asks its server for "today" without a date, so the server decides which day
 * and month it is in this zone, not in the browser's (read on 7 Dec 2026). From
 * midnight to about 11:30 IST the tenant's date is still the day before.
 */
const TENANT_TIME_ZONE = 'America/Winnipeg';

/** "2026-12-07" → "2026-12-06": the calendar day before, whatever the clock changes. */
const previousDate = date => localDate(new Date(Date.parse(`${date}T12:00:00Z`) - DAY), 'UTC');

/** A dollar figure as the Dashboard writes it: "$0", "$1,050", "-$150", "$1.5K". */
const MONEY = String.raw`-?\$[\d,.]+[KM]?`;

/** "Dec 2026": a month as the Dashboard's revenue trend names it, in the tenant's time zone. */
const monthLabel = moment =>
  new Intl.DateTimeFormat('en-US', { timeZone: TENANT_TIME_ZONE, month: 'short', year: 'numeric' }).format(moment);

/** The built-in reports and their templates, listed on 7 Dec 2026. */
const BUILT_IN_REPORTS = [
  { name: 'Empty Invoices', template: 'Invoices' },
  { name: 'Jobs without Payments', template: 'Jobs' },
];

/** The Reports list request: GET /api/v1/reports, with ?q= when searching (null = no search). */
const isReportList = (response, query) => {
  const url = new URL(response.url());
  return response.request().method() === 'GET' && url.pathname === API.reports && url.searchParams.get('q') === query;
};

test.describe('Smoke', { tag: '@smoke' }, () => {
  test.describe('signed out', () => {
    test.use({ role: null });

    test('the API health check responds', async ({ api }) => {
      const response = await api.health();
      expect(response.status()).toBe(200);
    });
  });

  test('the main navigation lists every module', async ({ page, app }) => {
    await new BasePage(page).open('/customers');

    await expect(app.navigation).toBeVisible();
    for (const module of MODULES) {
      await expect(app.navLink(module.name), `${module.name} link`).toBeVisible();
    }
  });

  for (const module of MODULES) {
    test(`${module.name} page opens without errors`, async ({ page, monitor }) => {
      monitor.expectApiFailures(KNOWN_API_FAILURES.filter(failure => failure.module === module.name));
      const screen = new BasePage(page);
      await screen.open(module.path);

      const expectedPath = module.landsOn || module.path;
      await expect(page).toHaveURL(new RegExp(`^${escapeRegExp(env.baseURL + expectedPath)}(\\?.*)?$`));
      await expect(page).toHaveTitle(module.title + TITLE_SUFFIX);
      // The page has rendered, then its own API calls have finished.
      await expect(screen.readyMarker(module.ready), `${module.name} content`).toBeVisible();
      await monitor.waitForApiToSettle();
      await screen.expectNoErrorScreen();
      monitor.expectHealthy();
    });
  }

  // Dashboard and Reports were "Planned for … phase" placeholders until a
  // build first seen on 4 Dec 2026. These two tests check what the built pages
  // show (read on 7 Dec 2026), without clicking anything that saves a setting.
  test('Dashboard shows today’s revenue, its 18-month trend and the company metrics', async ({ page, monitor }) => {
    const main = page.getByRole('main');
    const card = name => main.getByRole('region', { name, exact: true });
    const screen = new BasePage(page);

    const [data] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === API.dashboardData),
      screen.open('/'),
    ]);
    expect(data.status(), `POST ${API.dashboardData}`).toBe(200);

    await test.step('The date range is Today, compared with yesterday', async () => {
      // The tenant's calendar dates, for example "Dec 7, 2026 · compared with Dec 6, 2026".
      const today = localDate(new Date(), TENANT_TIME_ZONE);
      await expect(main.getByRole('radiogroup', { name: 'Date range' }).getByRole('radio', { name: 'Today', exact: true })).toBeChecked();
      await expect(main).toContainText(`${dateLabel(today)} · compared with ${dateLabel(previousDate(today))}`);
    });

    await test.step('The cards shown first load their figures', async () => {
      // The cards further down (Revenue by ZIP, Calls, Agents) load only when
      // scrolled to, so only their headings are checked.
      for (const name of ['Revenue', 'Revenue, last 18 months', 'Company metrics', 'Technician scorecards', 'Revenue by ZIP', 'Calls', 'Agents']) {
        await expect(card(name).getByRole('heading', { name, exact: true }), `${name} card`).toBeVisible();
      }
      for (const name of ['Revenue', 'Revenue, last 18 months', 'Company metrics']) {
        await expect(card(name), `${name} card loaded`).toHaveAttribute('aria-busy', 'false');
      }
      await expect(main.getByText(/^Updated \d/)).toBeVisible();
    });

    await test.step('Revenue shows a total and its three parts', async () => {
      const revenue = card('Revenue');
      await expect(revenue.getByText(new RegExp(`^${MONEY}$`)).first()).toBeVisible();
      for (const part of ['Completed revenue', 'Non-job revenue', 'Adjustments']) {
        const figure = revenue
          .locator('dl > div')
          .filter({ has: page.getByRole('term').filter({ hasText: new RegExp(`^${escapeRegExp(part)}$`) }) })
          .getByRole('definition');
        await expect(figure, part).toHaveText(new RegExp(`^${MONEY}$`));
      }
    });

    await test.step('The revenue trend has 18 months, up to this month', async () => {
      const trend = card('Revenue, last 18 months');
      await expect(trend.getByRole('radiogroup', { name: 'Trend by' }).getByRole('radio', { name: 'Month', exact: true })).toBeChecked();
      const months = trend.getByRole('group', { name: 'Revenue by period' }).getByRole('button');
      await expect(months).toHaveCount(18);
      // For example "Dec 2026: $1,050, 8 jobs, $0 the year before".
      await expect(months.last()).toHaveAccessibleName(
        new RegExp(`^${escapeRegExp(monthLabel(new Date()))}: ${MONEY}, \\d+ jobs?, ${MONEY} the year before$`),
      );
    });

    await test.step('Company metrics lists the sales and job figures', async () => {
      const metrics = card('Company metrics');
      await expect(metrics.getByRole('heading', { level: 3 })).toHaveText(['Sales', 'Jobs and customers']);
      for (const metric of ['Total sales', 'Conversion rate', 'Jobs completed', 'Jobs booked', 'Cancellations']) {
        await expect(metrics.getByText(metric, { exact: true }), metric).toBeVisible();
      }
    });

    await monitor.waitForApiToSettle();
    await screen.expectNoErrorScreen();
    monitor.expectHealthy();
  });

  test('Reports lists the built-in reports, and its search finds one', async ({ page, monitor }) => {
    const main = page.getByRole('main');
    const reportRow = name => main.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
    const screen = new BasePage(page);

    const [list] = await Promise.all([page.waitForResponse(response => isReportList(response, null)), screen.open('/reports')]);
    expect(list.status(), `GET ${API.reports}`).toBe(200);

    await test.step('All Reports lists the built-in reports', async () => {
      await expect(main.getByRole('heading', { level: 1, name: 'All Reports', exact: true })).toBeVisible();
      await expect(main.getByText('Every report you can run, grouped by category.', { exact: true })).toBeVisible();
      const menu = main.getByRole('navigation', { name: 'Reports navigation' });
      for (const link of ['All Reports', 'Scheduled', 'Bookmarks']) {
        await expect(menu.getByRole('link', { name: link, exact: true }), `${link} link`).toBeVisible();
      }
      const table = main.getByRole('table').filter({ has: page.getByRole('link', { name: BUILT_IN_REPORTS[0].name, exact: true }) });
      // The list hides columns when it is narrow: in the tests' 1440 px window
      // Created By is hidden. Hidden columns aren't counted, so cells are read
      // by the position of their visible header. Template Used shows the
      // template's name with "Built-in" under it.
      const headers = table.getByRole('columnheader');
      await expect(headers.first()).toHaveText('Name');
      const columns = await headers.allTextContents();
      expect(columns, 'columns shown').toEqual(expect.arrayContaining(['Name', 'Template Used', 'Update Date', 'Actions']));
      const templateColumn = columns.indexOf('Template Used');
      for (const { name, template } of BUILT_IN_REPORTS) {
        const row = reportRow(name);
        await expect(row.getByRole('link', { name, exact: true }), `${name} link`).toHaveAttribute('href', /^\/reports\/[0-9a-f-]{36}$/);
        await expect(row.getByRole('cell').nth(templateColumn), `${name}: Template Used`).toHaveText(
          new RegExp(`^${escapeRegExp(template)}\\s*Built-in$`),
        );
      }
    });

    await test.step('Searching "payments" asks the server and lists only Jobs without Payments', async () => {
      const [found] = await Promise.all([
        page.waitForResponse(response => isReportList(response, 'payments')),
        main.getByPlaceholder('Search reports', { exact: true }).fill('payments'),
      ]);
      expect(found.status(), `GET ${API.reports}?q=payments`).toBe(200);
      await expect(reportRow('Jobs without Payments')).toBeVisible();
      await expect(reportRow('Empty Invoices')).toHaveCount(0);
    });

    await monitor.waitForApiToSettle();
    await screen.expectNoErrorScreen();
    monitor.expectHealthy();
  });
});
