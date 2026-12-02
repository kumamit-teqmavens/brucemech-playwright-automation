const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');

const TYPE_LABELS = { residential: 'Residential', commercial: 'Commercial' };

// The Edit Customer dialog, opened by the pencil next to a customer's name.
// Read from the automation tenant on 1 Dec 2026.
// - Save sends the whole form with PATCH /api/v1/customers/<id>, not only the
//   fields that changed.
// - Labels end with a character counter ("Name * 30/255"), so they are
//   matched from the start. A commercial customer's name is "Company Name".
// - The address is the billing address. State and country are left as they are.
// - A required field left empty is refused in the browser ("Enter the
//   customer's name.") and nothing is sent.
class EditCustomerPanel {
  constructor(page, customerId) {
    this.page = page;
    this.customerId = customerId;
    this.root = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /^Edit Customer — / }) });
  }

  get nameInput() {
    return this.root.getByRole('textbox', { name: /^(Company )?Name\b/ });
  }

  customerTypeButton(type) {
    return this.root.getByRole('button', { name: TYPE_LABELS[type], exact: true });
  }

  get streetInput() {
    return this.root.getByRole('textbox', { name: /^Address\b/ });
  }

  get unitInput() {
    return this.root.getByRole('textbox', { name: /^Apt, Unit, Suite/ });
  }

  get cityInput() {
    return this.root.getByRole('textbox', { name: /^City\b/ });
  }

  get zipInput() {
    return this.root.getByRole('textbox', { name: /^ZIP\b/ });
  }

  /** The Mail and Email delivery boxes, and the Additional Info boxes ("Allow AR" …). */
  checkbox(label) {
    return this.root.getByRole('checkbox', { name: label, exact: true });
  }

  /** "Enter the customer’s name." The app may write a curly apostrophe. */
  get nameRequiredMessage() {
    return this.root.getByText(/^Enter the customer['’]s name\.$/);
  }

  get saveButton() {
    return this.root.getByRole('button', { name: 'Save', exact: true });
  }

  /**
   * Changes the type, then the name (its label changes with the type), the
   * billing street, unit, city and ZIP, and ticks one Additional Info box.
   */
  async fill({ type, name, address: { street, unit, city, zip }, additionalInfo }) {
    await this.customerTypeButton(type).click();
    await expect(this.customerTypeButton(type)).toHaveAttribute('aria-pressed', 'true');
    await this.nameInput.fill(name);
    await this.streetInput.fill(street);
    await this.unitInput.fill(unit ?? '');
    await this.cityInput.fill(city);
    await this.zipInput.fill(zip);
    await this.checkbox(additionalInfo.label).check();
  }

  /**
   * Clicks Save and returns the PATCH /api/v1/customers/<id> response. The
   * wait starts before the click, so a fast response can't be missed.
   */
  async save() {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        response =>
          response.request().method() === 'PATCH' && new URL(response.url()).pathname === `${API.customers}/${this.customerId}`,
        { timeout: TIMEOUTS.action },
      ),
      this.saveButton.click(),
    ]);
    return response;
  }
}

module.exports = { EditCustomerPanel };
