const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const { CreateCustomerPanel } = require('./components/CreateCustomerPanel');
const { JobDetailsForm } = require('./components/JobDetailsForm');
const { API, MODULES } = require('../config/constants');
const { phoneDigits } = require('../data/customers');

const MODULE = MODULES.find(module => module.name === 'Call Booking');
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Call Booking (/calls). The page opens with one blank "Manual Call" card; the
// call card's search finds service locations, and "New Customer" creates one.
// Read from the QA app on 27 Nov 2026.
class CallBookingPage extends BasePage {
  get path() {
    return MODULE.path;
  }

  async open() {
    await super.open();
    await expect(this.readyMarker(MODULE.ready)).toBeVisible();
  }

  // "Search for service location". The header's global search is also named
  // "Search customers, jobs, phone numbers…", so these names are exact.
  get phoneSearchInput() {
    return this.page.getByRole('textbox', { name: 'Phone', exact: true });
  }

  get searchButton() {
    return this.page.getByRole('button', { name: 'Search', exact: true });
  }

  get clearSearchButton() {
    return this.page.getByRole('button', { name: 'Clear search' });
  }

  get noMatchMessage() {
    return this.page.getByText('No service location matches those details.');
  }

  /** Also repeated inside the no-match message, so clear the search first. */
  get newCustomerButton() {
    return this.page.getByRole('button', { name: 'New Customer', exact: true });
  }

  get customerCreatedToast() {
    return this.page.getByText('Customer created', { exact: true });
  }

  /** Shown on the job page that Book job opens. */
  get jobBookedToast() {
    return this.page.getByText('Job booked', { exact: true });
  }

  /** The call card's Job Details: what to book, when, and Book job. */
  get jobDetails() {
    return new JobDetailsForm(this.page);
  }

  /** A call card in the list on the left: "Manual Call", plus the customer once a location is chosen. */
  callCard(customerName) {
    return this.page.getByRole('button', { name: new RegExp(`^Manual Call ${escapeRegExp(customerName)}(\\s|$)`) });
  }

  /**
   * A location in the search results, "<name> · <address>"; aria-pressed is
   * true for the call's location. The app writes the address two ways (27 Nov
   * 2026): "Spring TX 77373" in search results, "Spring, TX 77373" right after
   * New Customer. So the comma before the state is optional here.
   */
  locationResult(locationName, { street, unit, city, state, zip }) {
    const start = escapeRegExp(`${locationName} · ${street}${unit ? ` ${unit}` : ''}, ${city}`);
    return this.page.getByRole('button', { name: new RegExp(`^${start},? ${escapeRegExp(`${state} ${zip}`)}$`) });
  }

  /**
   * The line above the job details once Book New Job comes from a project
   * (15 Dec 2026): "This job will be attached to project #1002. Its service
   * location is fixed to the project's." Its "project #1002" links to the
   * project.
   */
  projectBanner(projectNumber) {
    return this.page.getByRole('main').getByText(`This job will be attached to project #${projectNumber}.`);
  }

  /** Searches service locations by phone and returns how many match, from the search response. */
  async countLocationsWithPhone(phone) {
    const digits = phoneDigits(phone);
    const searched = this.page.waitForResponse(response => {
      const url = new URL(response.url());
      return response.request().method() === 'GET' && url.pathname === API.locations && url.searchParams.get('phone') === digits;
    });
    await this.phoneSearchInput.fill(digits);
    await this.searchButton.click();
    const response = await searched;
    expect(response.status(), `GET ${API.locations}?phone=`).toBe(200);
    const { meta } = await response.json();
    if (meta.total === 0) await expect(this.noMatchMessage).toBeVisible();
    return meta.total;
  }

  /**
   * Returns a number from `generate()` that no service location has yet, the
   * way a call taker searches before creating a customer. The QA app's rule on
   * duplicate phones isn't confirmed, and other testers use the same fictional
   * numbers. Tries a few, then clears the search.
   */
  async findUnusedPhone(generate, { attempts = 5 } = {}) {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const phone = generate();
      if ((await this.countLocationsWithPhone(phone)) === 0) {
        await this.clearSearch();
        return phone;
      }
    }
    throw new Error(`Every phone number tried (${attempts}) is already on a service location.`);
  }

  async clearSearch() {
    await this.clearSearchButton.click();
    await expect(this.phoneSearchInput).toHaveValue('');
    await expect(this.noMatchMessage).toBeHidden();
  }

  async openNewCustomer() {
    await this.newCustomerButton.click();
    const panel = new CreateCustomerPanel(this.page);
    await expect(panel.root).toBeVisible();
    return panel;
  }
}

module.exports = { CallBookingPage };
