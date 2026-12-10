const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { EstimateServicePanel } = require('./components/EstimateServicePanel');
const { SellEstimateDialog } = require('./components/SellEstimateDialog');
const { API, TIMEOUTS } = require('../config/constants');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// An estimate record, /estimates/<id> (the UUID, not the estimate number).
// Building an estimate on a job opens it. Read from the automation tenant on
// 9 Dec 2026 (estimate #1001).
// - Under the title "Estimate: <name>", label and value pairs: Status (its
//   value has a title, such as "Sold"), Follow up on, Sold by, Opportunity
//   ("#1001 · Won"), Estimate #; then links to the job ("Job #1035").
// - Header buttons: Sold / Convert while the estimate is open; Unsell, View
//   opportunity, Print, Apply for Financing, Email this estimate, Duplicate
//   and Actions once it is sold. Tests never use Email, Print or Financing.
// - Below, cards (<section>) with a level-2 heading: "General information",
//   "Created jobs", "Estimate items", "Documents", "Costing", "Details", "Sale".
// - Estimate items offers Service, Equipment, Material and Item Group while
//   the estimate is open. Once it is sold the lines can't be edited; each
//   gets a checkbox ("Select <name>"), and Book New Job books the ticked
//   lines into a new job.
// - A disabled button says why in its title.
class EstimatePage extends BasePage {
  constructor(page, id) {
    super(page);
    this.id = id;
  }

  get path() {
    return `/estimates/${this.id}`;
  }

  /**
   * Loads the page and returns its GET /api/v1/estimates/<id> response: the
   * estimate as saved, with its items, totals in cents, opportunity and
   * created jobs.
   */
  async open() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${API.estimates}/${this.id}`,
        { timeout: TIMEOUTS.navigation },
      ),
      super.open(),
    ]);
    await expect(this.heading).toBeVisible();
    return response;
  }

  /** "Estimate: <name>". */
  get heading() {
    return this.page.getByRole('main').getByRole('heading', { level: 1 });
  }

  /**
   * A value under the title, by its label: "Status", "Follow up on", "Sold by",
   * "Opportunity", "Estimate #". Each pair is two spans side by side.
   */
  headerValue(label) {
    return this.page.getByRole('main').getByText(label, { exact: true }).locator('xpath=following-sibling::span[1]');
  }

  /** Links under the title, such as "Job #1035". */
  link(name) {
    return this.page.getByRole('main').getByRole('link', { name, exact: true });
  }

  /** A card by its heading (a string matches exactly). */
  section(heading) {
    return this.page
      .getByRole('main')
      .locator('section')
      .filter({ has: this.page.getByRole('heading', { name: heading, exact: true }) });
  }

  /** A value in a card's list (dl), by its label. */
  definition(section, label) {
    return section
      .locator('dl > div')
      .filter({ has: this.page.getByRole('term').filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) }) })
      .getByRole('definition');
  }

  /** A toast message. Toasts have the role status. */
  toast(text) {
    return this.page.getByRole('status').getByText(text, { exact: true });
  }

  get soldConvertButton() {
    return this.page.getByRole('main').getByRole('button', { name: 'Sold / Convert', exact: true });
  }

  /** Never clicked by the tests. Its title says what it would do, or why it is disabled. */
  get unsellButton() {
    return this.page.getByRole('main').getByRole('button', { name: 'Unsell', exact: true });
  }

  get itemsSection() {
    return this.section('Estimate items');
  }

  /** "+ Service" in the Estimate items card (the + is an icon). */
  get addServiceButton() {
    return this.itemsSection.getByRole('button', { name: 'Service', exact: true });
  }

  get bookNewJobButton() {
    return this.itemsSection.getByRole('button', { name: 'Book New Job', exact: true });
  }

  /** A line of the Estimate items card, by the item's code (shown under its name). */
  line(code) {
    return this.itemsSection.getByRole('row').filter({ hasText: code });
  }

  /** A sold line's checkbox, by the item's name. */
  lineCheckbox(name) {
    return this.itemsSection.getByRole('checkbox', { name: `Select ${name}`, exact: true });
  }

  /** On a booked line: "Booked · Job #1036" (shown in capitals). */
  bookedLink(jobNumber) {
    return this.itemsSection.getByRole('link', { name: new RegExp(`^Booked · Job #${jobNumber}$`, 'i') });
  }

  /** The Costing card's "Price total" figure, such as "$95.00". */
  get priceTotal() {
    return this.section('Costing').getByText('Price total', { exact: true }).locator('xpath=../following-sibling::p[1]');
  }

  /** The badge next to "Price total": "Unsold" or "Sold". */
  costingStatus(name) {
    return this.section('Costing').getByTitle(name, { exact: true });
  }

  /** A figure in the Costing card: "Sub-total", "Taxes", "Net amount" … */
  costing(label) {
    return this.definition(this.section('Costing'), label);
  }

  /** A value in the Sale card: "Sold by", "Sold on", "When the work happens". */
  sale(label) {
    return this.definition(this.section('Sale'), label);
  }

  /** A row of the Created jobs card, by the job number (a link). */
  createdJob(number) {
    return this.section('Created jobs')
      .getByRole('row')
      .filter({ has: this.page.getByRole('link', { name: String(number), exact: true }) });
  }

  /** Estimate items > Service: the Add a Service panel. */
  async openAddService() {
    await this.addServiceButton.click();
    const panel = new EstimateServicePanel(this.page, this.id);
    await expect(panel.root).toBeVisible();
    return panel;
  }

  /** Sold / Convert: the "Who sold this estimate?" dialog. */
  async openSell() {
    await this.soldConvertButton.click();
    const dialog = new SellEstimateDialog(this.page, this.id);
    await expect(dialog.root).toBeVisible();
    return dialog;
  }
}

// "Build Estimate(s)", the dialog that a job's Invoice Actions > "Add an
// estimate" opens. Read from the automation tenant on 9 Dec 2026.
// - It starts with the job's business unit chosen and offers templates;
//   "+ Build Estimate" shows a blank estimate's fields: Name *, Summary and
//   Follow Up On (both optional).
// - Save sends POST /api/v1/estimates with the job, its location, the business
//   unit and the name, then opens the new estimate's page (toast "Estimate
//   built").
class BuildEstimateDialog {
  constructor(page) {
    this.page = page;
    this.root = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Build Estimate(s)', exact: true }) });
  }

  get businessUnitSelect() {
    return this.root.locator('#build-unit');
  }

  get buildEstimateButton() {
    return this.root.getByRole('button', { name: /^\+?\s*Build Estimate$/ });
  }

  /** Found by the id its label ("Name *") points to. */
  get nameInput() {
    return this.root.locator('#build-name');
  }

  get saveButton() {
    return this.root.getByRole('button', { name: 'Save', exact: true });
  }

  /** "+ Build Estimate", then the name. */
  async fillBlankEstimate(name) {
    await this.buildEstimateButton.click();
    await expect(this.nameInput).toBeVisible();
    await this.nameInput.fill(name);
  }

  /**
   * Clicks Save and returns the POST /api/v1/estimates response. The wait
   * starts before the click.
   */
  async save() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response => response.request().method() === 'POST' && new URL(response.url()).pathname === API.estimates,
        { timeout: TIMEOUTS.action },
      ),
      this.saveButton.click(),
    ]);
    return response;
  }
}

module.exports = { EstimatePage, BuildEstimateDialog };
