const { expect } = require('@playwright/test');
const { API, TIMEOUTS } = require('../../config/constants');
const { phoneDigits } = require('../../data/customers');

const TYPE_LABELS = { residential: 'Residential', commercial: 'Commercial' };

// The Create Customer panel (a modal dialog) that Call Booking's "New Customer"
// opens. Read from the QA app on 27 Nov 2026. The form checks everything in the
// browser and sends nothing until it is valid.
class CreateCustomerPanel {
  constructor(page) {
    this.page = page;
    this.root = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Create Customer', exact: true }) });
  }

  get locationNameInput() {
    return this.root.getByRole('textbox', { name: /^Location Name/ });
  }

  /** An address search at first; the street line after "Enter Address Manually". */
  get addressInput() {
    return this.root.getByRole('textbox', { name: /^Address/ });
  }

  /** Shown in the suggestions under the address search. */
  get enterAddressManuallyButton() {
    return this.page.getByRole('button', { name: 'Enter Address Manually' });
  }

  get unitInput() {
    return this.root.getByRole('textbox', { name: 'Apt, Unit, Suite, etc.' });
  }

  get cityInput() {
    return this.root.getByRole('textbox', { name: /^City/ });
  }

  get stateButton() {
    return this.root.getByRole('button', { name: 'State', exact: true });
  }

  /** The state list opens outside the dialog. Options read "TX — Texas". */
  stateOption(code) {
    return this.page.getByRole('option', { name: new RegExp(`^${code} — `) });
  }

  get zipInput() {
    return this.root.getByRole('textbox', { name: /^ZIP/ });
  }

  /** The contact inputs have no label, so their placeholders name them. */
  get mobilePhoneInput() {
    return this.root.getByPlaceholder('(555) 123-4567');
  }

  get emailInput() {
    return this.root.getByRole('textbox', { name: 'Email', exact: true });
  }

  /**
   * The "Job Notifications" box of each contact card (the mobile phone's and
   * the email's), ticked when the panel opens. Unticked, Create Customer saves
   * that contact with doNotContact: true (8 Dec 2026).
   */
  get jobNotificationsCheckboxes() {
    return this.root.getByRole('checkbox', { name: 'Job Notifications', exact: true });
  }

  /** Unticks the Job Notifications box of every contact card. */
  async turnOffJobNotifications() {
    await expect(this.jobNotificationsCheckboxes.first()).toBeVisible();
    for (const box of await this.jobNotificationsCheckboxes.all()) await box.setChecked(false);
  }

  get payerSelect() {
    return this.root.getByRole('button', { name: 'Who will pay for the job?' });
  }

  customerTypeButton(type) {
    return this.root.getByRole('button', { name: TYPE_LABELS[type], exact: true });
  }

  get createButton() {
    return this.root.getByRole('button', { name: 'Create Customer', exact: true });
  }

  /** The summary the form shows when it refuses to save. */
  get problemSummary() {
    return this.root.getByText('This customer cannot be created yet:');
  }

  /**
   * Fills in a customer who is also the service location (the default, "The
   * customer is the same as the tenant"). The address is typed in by hand, so
   * no address-lookup service is involved. Country stays United States.
   */
  async fillSameAsTenant({ name, type, address, phone, email }) {
    await this.locationNameInput.fill(name);
    await this.enterAddressManually(address);
    await this.mobilePhoneInput.fill(phoneDigits(phone));
    // The field formats the digits as it goes: "(202) 555-0142".
    await expect(this.mobilePhoneInput).toHaveValue(phone);
    await this.emailInput.fill(email);
    await expect(this.payerSelect).toContainText('The customer is the same as the tenant');
    await this.customerTypeButton(type).click();
    await expect(this.customerTypeButton(type)).toHaveAttribute('aria-pressed', 'true');
  }

  async enterAddressManually({ street, unit, city, state, zip }) {
    await this.addressInput.click();
    await this.enterAddressManuallyButton.click();
    await expect(this.cityInput).toBeVisible();
    await this.addressInput.fill(street);
    if (unit) await this.unitInput.fill(unit);
    await this.cityInput.fill(city);
    await this.stateButton.click();
    await this.stateOption(state).click();
    await expect(this.stateButton).toContainText(`${state} — `);
    await this.zipInput.fill(zip);
  }

  /**
   * Clicks Create Customer and returns the POST /api/v1/customers response.
   * The wait starts before the click, so a fast response can't be missed. If
   * the form refuses to send, the error quotes the problems it lists.
   */
  async create() {
    const created = this.page.waitForResponse(
      response => response.request().method() === 'POST' && new URL(response.url()).pathname === API.customers,
      { timeout: TIMEOUTS.action },
    );
    try {
      await this.createButton.click();
    } catch (error) {
      // Nothing will wait for the response now. Mark its wait as handled, so
      // its later timeout isn't reported as an unhandled rejection.
      created.catch(() => {});
      throw error;
    }
    try {
      return await created;
    } catch (error) {
      if (await this.problemSummary.isVisible()) {
        const problems = await this.problemSummary.locator('..').innerText();
        throw new Error(`Create Customer sent no request. The form says: ${problems.trim().replace(/\s*\n\s*/g, ' | ')}`);
      }
      throw error;
    }
  }
}

module.exports = { CreateCustomerPanel };
