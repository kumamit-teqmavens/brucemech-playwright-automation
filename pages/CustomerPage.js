const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { EditCustomerPanel } = require('./components/EditCustomerPanel');
const { API, TIMEOUTS } = require('../config/constants');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A customer record, /customers/<id> (the UUID, not the Customer ID number).
// Read from the QA app on 27 Nov 2026. The sections load after the header:
// contact methods and locations show "No …" until their calls finish, so wait
// for the page's API calls (monitor.waitForApiToSettle) before checking them.
class CustomerPage extends BasePage {
  constructor(page, id) {
    super(page);
    this.id = id;
  }

  get path() {
    return `/customers/${this.id}`;
  }

  /**
   * Loads the page and returns its GET /api/v1/customers/<id> response: the
   * customer as saved.
   */
  async open() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${API.customers}/${this.id}`,
        { timeout: TIMEOUTS.navigation },
      ),
      super.open(),
    ]);
    await expect(this.heading).toBeVisible();
    return response;
  }

  /** The customer's name. */
  get heading() {
    return this.page.getByRole('main').getByRole('heading', { level: 1 });
  }

  /** The type badge next to the name: "Residential" or "Commercial". */
  typeBadge(label) {
    return this.page.getByRole('main').getByTitle(label, { exact: true });
  }

  /** The pencil next to the name. */
  get editButton() {
    return this.page.getByRole('button', { name: 'Edit customer', exact: true });
  }

  get customerUpdatedToast() {
    return this.page.getByText('Customer updated', { exact: true });
  }

  /** Opens Edit Customer. Open it on a freshly loaded page: it brings back changes that were cancelled (bug, 18 Nov 2026). */
  async openEditCustomer() {
    await this.editButton.click();
    const panel = new EditCustomerPanel(this.page, this.id);
    await expect(panel.root).toBeVisible();
    return panel;
  }

  /** A value in the header by its label: "Customer ID", "Billing address", "Membership", "Customer since". */
  detail(label) {
    return this.page
      .getByRole('main')
      .locator('dl > div')
      .filter({ has: this.page.getByRole('term').filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) }) })
      .getByRole('definition');
  }

  /** The "Customer Details" side panel: tags, contact methods, additional info. */
  get detailsPanel() {
    return this.page.getByRole('complementary').filter({ has: this.page.getByRole('heading', { name: 'Customer Details' }) });
  }

  /** A phone number or email listed under Contact Methods. */
  contactMethod(value) {
    return this.detailsPanel.getByText(value, { exact: true });
  }

  /** A line under Additional Info, such as "Allow AR". A ticked one reads "✓Allow AR". */
  additionalInfo(label) {
    return this.detailsPanel.getByText(label, { exact: true }).locator('..');
  }
}

module.exports = { CustomerPage };
