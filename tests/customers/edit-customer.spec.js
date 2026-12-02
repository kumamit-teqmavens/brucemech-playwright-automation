// Scenario 3: Customers > Edit customer saves new details. The test first
// creates its own customer with Call Booking's New Customer (Scenario 1's
// flow), so it never edits a customer it didn't make. Explored by hand on
// 1 Dec 2026 on the automation tenant, on exploration customer #1010.
//
// Edit customer sends the whole form, so the test also checks that what it
// didn't touch keeps its value: contacts, payment term, statement delivery
// (it used to switch to Email at the first save, bug of 18 Nov 2026) and the
// other Additional Info boxes. Cancelled changes still come back when the
// dialog is reopened (bug of 18 Nov 2026), so the dialog is opened once, on a
// freshly loaded page.
//
// Not checked: the service location keeps its own address when the billing
// address changes (seen every time, but the rule isn't confirmed).
// The customer is kept in QA, noted as "created-customer".
const { test, expect } = require('../../fixtures');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { CustomerPage } = require('../../pages/CustomerPage');
const { API } = require('../../config/constants');
const { residentialCustomer, customerEdits, addressLine } = require('../../data/customers');

test.describe('Customers', { tag: '@customers' }, () => {
  test('Edit customer saves new details', async ({ page, monitor, testData }, testInfo) => {
    const callBooking = new CallBookingPage(page);
    await callBooking.open();
    await monitor.waitForApiToSettle();

    const original = residentialCustomer(testData, {
      phone: await test.step('Find a phone number no location has', () => callBooking.findUnusedPhone(() => testData.phone())),
    });
    const created = await test.step('Create the customer with Call Booking > New Customer', async () => {
      const panel = await callBooking.openNewCustomer();
      await panel.fillSameAsTenant(original);
      const response = await panel.create();
      expect(response.status(), 'POST /api/v1/customers').toBe(201);
      await expect(callBooking.customerCreatedToast).toBeVisible();
      return (await response.json()).data.customer;
    });
    testInfo.annotations.push({ type: 'created-customer', description: `#${created.number} (${created.id}) "${original.name}", renamed by the test, kept in QA` });
    // Let the call card finish loading before leaving the page.
    await monitor.waitForApiToSettle();

    const edits = customerEdits(testData);
    const customerPage = new CustomerPage(page, created.id);
    const before = await test.step('Open the customer', async () => {
      const loaded = await customerPage.open();
      expect(loaded.status(), 'GET /api/v1/customers/<id>').toBe(200);
      await monitor.waitForApiToSettle();
      return (await loaded.json()).data;
    });
    // The changes must be real changes.
    expect(before).toMatchObject({ name: original.name, type: 'residential', additionalInfo: { [edits.additionalInfo.key]: false } });

    // Every update request for this customer, to show that a refused save sends nothing.
    const updates = [];
    page.on('request', request => {
      if (request.method() === 'PATCH' && new URL(request.url()).pathname === `${API.customers}/${created.id}`) updates.push(request);
    });

    const panel = await customerPage.openEditCustomer();
    await test.step('An empty name is refused and nothing is sent', async () => {
      await expect(panel.nameInput).toHaveValue(original.name);
      await panel.nameInput.clear();
      await panel.saveButton.click();
      await expect(panel.nameRequiredMessage).toBeVisible();
      await expect(panel.nameInput).toHaveAttribute('aria-invalid', 'true');
      expect(updates, 'PATCH requests sent').toHaveLength(0);
    });

    await test.step('Change the type, name, billing address and an Additional Info box', () => panel.fill(edits));
    const response = await test.step('Save', () => panel.save());
    expect(response.status(), 'PATCH /api/v1/customers/<id>').toBe(200);
    expect(updates, 'PATCH requests sent').toHaveLength(1);

    const { country, ...billingAddress } = edits.address;
    // The saved customer: the new values, and everything else as it was.
    const expected = {
      id: before.id,
      number: before.number,
      active: before.active,
      name: edits.name,
      type: edits.type,
      billingAddress,
      country,
      contacts: before.contacts,
      tags: before.tags,
      accountManager: before.accountManager,
      paymentTerm: before.paymentTerm,
      emailPreference: before.emailPreference,
      delivery: before.delivery,
      doNotService: before.doNotService,
      additionalInfo: { ...before.additionalInfo, [edits.additionalInfo.key]: true },
    };

    await test.step('The request sends the new values and keeps the rest', () => {
      expect(response.request().postDataJSON()).toMatchObject({
        name: edits.name,
        type: edits.type,
        billingAddress: edits.address,
        paymentTermId: before.paymentTerm.id,
        delivery: before.delivery,
        additionalInfo: expected.additionalInfo,
      });
    });

    await test.step('The response holds the saved customer', async () => {
      const saved = (await response.json()).data;
      expect(saved).toMatchObject(expected);
      expect(Date.parse(saved.updatedAt), 'updatedAt').toBeGreaterThan(Date.parse(before.updatedAt));
    });

    await test.step('The page shows the new details', async () => {
      await expect(customerPage.customerUpdatedToast).toBeVisible();
      await expect(panel.root).toBeHidden();
      await expect(customerPage.heading).toHaveText(edits.name);
      await monitor.waitForApiToSettle();
    });

    await test.step('After a reload, the changes are saved', async () => {
      const loaded = await customerPage.open();
      await monitor.waitForApiToSettle();
      expect(loaded.status(), 'GET /api/v1/customers/<id>').toBe(200);
      expect((await loaded.json()).data).toMatchObject(expected);

      await expect(customerPage.heading).toHaveText(edits.name);
      await expect(customerPage.typeBadge('Commercial')).toBeVisible();
      await expect(customerPage.detail('Customer ID')).toHaveText(String(before.number));
      await expect(customerPage.detail('Billing address')).toHaveText(addressLine(edits.address));
      await expect(customerPage.additionalInfo(edits.additionalInfo.label)).toHaveText(`✓${edits.additionalInfo.label}`);
      await expect(customerPage.contactMethod(original.phone)).toBeVisible();
      await expect(customerPage.contactMethod(original.email)).toBeVisible();
    });

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
