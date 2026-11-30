// Scenario 1: Call Booking > New Customer creates a residential customer who is
// also the service location. Explored by hand on 27 Nov 2026 on the old shared
// QA tenant (qa-tqm), where that exploration created customer #1018. The test
// now runs on the automation tenant (brucemech-qa-auto; see README > Environments).
//
// The customer is kept in QA: cleanup (deactivation) waits until that flow has
// been checked. The test notes the customer it created as "created-customer".
const { test, expect } = require('../../fixtures');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { CustomerPage } = require('../../pages/CustomerPage');
const { residentialCustomer, addressLine } = require('../../data/customers');

/** Contacts as { kind, value } pairs, ignoring ids and flags. */
const contactsOf = record => record.contacts.map(({ kind, value }) => ({ kind, value }));

test.describe('Call Booking', { tag: '@call-booking' }, () => {
  test('New Customer creates a residential customer', async ({ page, monitor, testData }, testInfo) => {
    const callBooking = new CallBookingPage(page);
    await callBooking.open();
    await monitor.waitForApiToSettle();

    const phone = await test.step('Find a phone number no location has', () => callBooking.findUnusedPhone(() => testData.phone()));
    const data = residentialCustomer(testData, { phone });
    const { country, ...billingAddress } = data.address;
    const expectedContacts = [
      { kind: 'mobile', value: data.phone },
      { kind: 'email', value: data.email },
    ];

    const panel = await callBooking.openNewCustomer();
    await test.step('Fill in the customer, with the address typed in by hand', () => panel.fillSameAsTenant(data));
    const response = await test.step('Create the customer', () => panel.create());

    expect(response.status(), 'POST /api/v1/customers').toBe(201);
    await expect(callBooking.customerCreatedToast).toBeVisible();
    const { customer, location } = (await response.json()).data;
    testInfo.annotations.push({ type: 'created-customer', description: `#${customer.number} (${customer.id}) "${data.name}", kept in QA` });

    await test.step('The response holds what was entered', () => {
      expect(customer).toMatchObject({ name: data.name, type: data.type, billingAddress, country, active: true });
      expect(customer.number, 'Customer ID').toEqual(expect.any(Number));
      expect(contactsOf(customer)).toHaveLength(expectedContacts.length);
      expect(contactsOf(customer)).toEqual(expect.arrayContaining(expectedContacts));

      expect(location).toMatchObject({ customerId: customer.id, name: data.name, address: data.address, active: true });
      expect(contactsOf(location)).toHaveLength(expectedContacts.length);
      expect(contactsOf(location)).toEqual(expect.arrayContaining(expectedContacts));
    });

    await test.step('The call card has the new location selected', async () => {
      await expect(panel.root).toBeHidden();
      await expect(callBooking.callCard(data.name)).toBeVisible();
      await expect(callBooking.locationResult(data.name, data.address)).toHaveAttribute('aria-pressed', 'true');
      // Let the card load the new location's details before leaving the page,
      // so a failure there is caught by expectHealthy() rather than cut off.
      await monitor.waitForApiToSettle();
    });

    await test.step('The customer page shows the saved customer', async () => {
      const customerPage = new CustomerPage(page, customer.id);
      await customerPage.open();
      await monitor.waitForApiToSettle();
      await expect(customerPage.heading).toHaveText(data.name);
      await expect(customerPage.detail('Customer ID')).toHaveText(String(customer.number));
      await expect(customerPage.detail('Billing address')).toHaveText(addressLine(data.address));
      await expect(customerPage.contactMethod(data.phone)).toBeVisible();
      await expect(customerPage.contactMethod(data.email)).toBeVisible();
    });

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
