const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');
const { phoneDigits } = require('../../data/customers');

// The Edit Contact Methods dialog, opened by the pencil next to Contact
// Methods in a customer's side panel. Read from the automation tenant on
// 2 Dec 2026.
// - Each contact method is a card: its value (the box is labelled with the
//   kind: "Phone", "Mobile Phone", "Email", "Fax"), a Memo, a Remove button and
//   a "Notifications" section that opens to show "Job Notifications" and
//   "Primary <kind>" (for example "Primary phone").
// - "Add Contact Method" opens a menu: Phone, Mobile Phone, Email, Fax.
// - Save sends only what changed: POST /api/v1/customers/<id>/contacts for
//   each new one, PATCH /api/v1/contacts/<id> for each edited one. An invalid
//   value is refused in the browser and nothing is sent.
// - A new card left empty is dropped at Save, without a message.
class ContactMethodsPanel {
  constructor(page, customerId) {
    this.page = page;
    this.customerId = customerId;
    this.root = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Edit Contact Methods', exact: true }) });
  }

  get addContactMethodButton() {
    return this.root.getByRole('button', { name: 'Add Contact Method', exact: true });
  }

  /** "Phone", "Mobile Phone", "Email" or "Fax" in the Add Contact Method menu. */
  kindMenuItem(kind) {
    return this.page.getByRole('menuitem', { name: kind, exact: true });
  }

  /** A card's value box, labelled with its kind. */
  valueInput(kind) {
    return this.root.getByRole('textbox', { name: kind, exact: true });
  }

  /**
   * The card whose value box is labelled `kind`: the innermost box holding
   * both that value and a Notifications button. With two cards of one kind,
   * use valueInput(kind).nth() instead. The `has` locators start from the
   * page: Playwright looks for them inside each box.
   */
  card(kind) {
    return this.root
      .locator('div')
      .filter({ has: this.page.getByRole('textbox', { name: kind, exact: true }) })
      .filter({ has: this.page.getByRole('button', { name: /^Notifications/ }) })
      .last();
  }

  /** "Some contact methods are not valid. The problems are marked below." */
  get problemSummary() {
    return this.root.getByText('Some contact methods are not valid. The problems are marked below.', { exact: true });
  }

  get saveButton() {
    return this.root.getByRole('button', { name: 'Save', exact: true });
  }

  /** Adds an empty card of that kind at the end. */
  async addContactMethod(kind) {
    await this.addContactMethodButton.click();
    await this.kindMenuItem(kind).click();
    await expect(this.valueInput(kind)).toBeVisible();
  }

  /** Types a phone number as digits. The box formats it as it goes: "(713) 555-0166". */
  async fillPhone(kind, phone) {
    await this.valueInput(kind).fill(phoneDigits(phone));
    await expect(this.valueInput(kind)).toHaveValue(phone);
  }

  /** Opens a card's Notifications section and sets its two boxes. */
  async setNotifications(kind, { jobNotifications, primary }) {
    const card = this.card(kind);
    const jobBox = card.getByRole('checkbox', { name: 'Job Notifications', exact: true });
    if (!(await jobBox.isVisible())) await card.getByRole('button', { name: /^Notifications/ }).click();
    await jobBox.setChecked(jobNotifications);
    await card.getByRole('checkbox', { name: `Primary ${kind.toLowerCase()}`, exact: true }).setChecked(primary);
  }

  /**
   * Clicks Save and returns the POST /api/v1/customers/<id>/contacts response
   * for the new contact method. The wait starts before the click.
   */
  async saveNew() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === `${API.customers}/${this.customerId}/contacts`,
        { timeout: TIMEOUTS.action },
      ),
      this.saveButton.click(),
    ]);
    return response;
  }
}

module.exports = { ContactMethodsPanel };
