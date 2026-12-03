const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { EditCustomerPanel } = require('./components/EditCustomerPanel');
const { ContactMethodsPanel } = require('./components/ContactMethodsPanel');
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

  /** A whole Contact Methods line. One with a memo reads "(713) 555-0166 · Office line". */
  contactMethodLine(value) {
    return this.detailsPanel.getByRole('listitem').filter({ hasText: value });
  }

  /** The pencil next to Contact Methods in the side panel. */
  get editContactMethodsButton() {
    return this.page.getByRole('button', { name: 'Edit contact methods', exact: true });
  }

  get contactMethodAddedToast() {
    return this.page.getByText('Contact method added', { exact: true });
  }

  get contactMethodUpdatedToast() {
    return this.page.getByText('Contact method updated', { exact: true });
  }

  /**
   * The bell after a contact method in the side panel. Its name says whether
   * the contact method gets job notifications: "Notifications off for
   * (713) 555-0167". It is a button; what clicking it does wasn't explored,
   * so tests only read it.
   */
  contactMethodNotifications(value) {
    return this.detailsPanel.getByRole('button', { name: new RegExp(`^Notifications (on|off) for ${escapeRegExp(value)}$`) });
  }

  async openContactMethods() {
    await this.editContactMethodsButton.click();
    const panel = new ContactMethodsPanel(this.page, this.id);
    await expect(panel.root).toBeVisible();
    return panel;
  }

  /**
   * Waits for the page's GET /api/v1/customers/<id>/contacts response, which
   * has every field of each contact method. Start it with open():
   * `const [contacts] = await Promise.all([customerPage.waitForContacts(), customerPage.open()])`.
   */
  waitForContacts() {
    return this.page.waitForResponse(
      response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${API.customers}/${this.id}/contacts`,
      { timeout: TIMEOUTS.navigation },
    );
  }

  /** A line under Additional Info, such as "Allow AR". A ticked one reads "✓Allow AR". */
  additionalInfo(label) {
    return this.detailsPanel.getByText(label, { exact: true }).locator('..');
  }
}

module.exports = { CustomerPage };
