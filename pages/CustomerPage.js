const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');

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

  async open() {
    await super.open();
    await expect(this.heading).toBeVisible();
  }

  /** The customer's name. */
  get heading() {
    return this.page.getByRole('main').getByRole('heading', { level: 1 });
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
}

module.exports = { CustomerPage };
