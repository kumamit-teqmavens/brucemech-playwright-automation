// Scenario 4: Customers > Edit contact methods adds a phone to a customer. The
// test first creates its own customer with Call Booking's New Customer
// (Scenario 1's flow), so it only changes contact methods of a customer it
// made. Explored by hand on 2 Dec 2026 on the automation tenant (customer
// #1024).
//
// The test sets the new phone's Job Notifications off (so it is never texted
// about jobs) and "Primary phone" on. The dialog sends only what changed, so
// the customer's mobile and email must come back exactly as they were.
//
// Not covered: editing a contact method (PATCH /api/v1/contacts/<id>, seen
// working), Remove, and what "Primary" does to another contact method of the
// same kind (not confirmed). The customer is kept in QA, noted as
// "created-customer".
const { test, expect } = require('../../fixtures');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { CustomerPage } = require('../../pages/CustomerPage');
const { API } = require('../../config/constants');
const { residentialCustomer, officePhoneContact } = require('../../data/customers');

test.describe('Customers', { tag: '@customers' }, () => {
  test('Edit contact methods adds a phone to the customer', async ({ page, monitor, testData }, testInfo) => {
    const callBooking = new CallBookingPage(page);
    await callBooking.open();
    await monitor.waitForApiToSettle();

    const customerData = residentialCustomer(testData, {
      phone: await test.step('Find a phone number no location has', () => callBooking.findUnusedPhone(() => testData.phone())),
    });
    const created = await test.step('Create the customer with Call Booking > New Customer', async () => {
      const panel = await callBooking.openNewCustomer();
      await panel.fillSameAsTenant(customerData);
      const response = await panel.create();
      expect(response.status(), 'POST /api/v1/customers').toBe(201);
      await expect(callBooking.customerCreatedToast).toBeVisible();
      return (await response.json()).data.customer;
    });
    testInfo.annotations.push({ type: 'created-customer', description: `#${created.number} (${created.id}) "${customerData.name}", kept in QA` });
    // Let the call card finish loading before leaving the page.
    await monitor.waitForApiToSettle();

    const contact = officePhoneContact(testData, { otherThan: customerData.phone });
    const customerPage = new CustomerPage(page, created.id);
    const before = await test.step('Open the customer', async () => {
      const [contacts] = await Promise.all([customerPage.waitForContacts(), customerPage.open()]);
      expect(contacts.status(), 'GET /api/v1/customers/<id>/contacts').toBe(200);
      await monitor.waitForApiToSettle();
      return (await contacts.json()).data;
    });
    // The two contact methods entered at creation.
    expect(before.map(({ kind, value }) => ({ kind, value }))).toEqual(
      expect.arrayContaining([
        { kind: 'mobile', value: customerData.phone },
        { kind: 'email', value: customerData.email },
      ]),
    );
    expect(before, 'contact methods before').toHaveLength(2);

    // Every request that writes contact methods, to show what Save sends.
    const writes = [];
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      const isContactPath = path.startsWith(`${API.customers}/${created.id}/contacts`) || path.startsWith(`${API.contacts}/`);
      if (request.method() !== 'GET' && isContactPath) writes.push(`${request.method()} ${path}`);
    });

    const panel = await customerPage.openContactMethods();
    await test.step('A phone number that is too short is refused and nothing is sent', async () => {
      await panel.addContactMethod(contact.kind);
      await panel.valueInput(contact.kind).fill('123');
      await panel.saveButton.click();
      await expect(panel.problemSummary).toBeVisible();
      await expect(panel.card(contact.kind).getByText('Enter a 10-digit US phone number, for example (205) 555-0134.')).toBeVisible();
      await expect(panel.valueInput(contact.kind)).toHaveAttribute('aria-invalid', 'true');
      expect(writes, 'contact requests sent').toEqual([]);
    });

    await test.step('Enter the phone and memo, and set its notifications', async () => {
      await panel.fillPhone(contact.kind, contact.value);
      await panel.card(contact.kind).getByRole('textbox', { name: /^Memo/ }).fill(contact.memo);
      await panel.setNotifications(contact.kind, { jobNotifications: contact.jobNotifications, primary: contact.primary });
    });

    const response = await test.step('Save', () => panel.saveNew());
    expect(response.status(), 'POST /api/v1/customers/<id>/contacts').toBe(201);
    expect(writes, 'contact requests sent').toEqual([`POST ${API.customers}/${created.id}/contacts`]);

    // The new contact method: on the customer (not a location), as entered.
    // notifyInvoice stays false: the dialog offers invoice notifications only
    // when the customer's statements go by Email, and this one's don't.
    const expected = {
      customerId: created.id,
      locationId: null,
      kind: contact.apiKind,
      value: contact.value,
      memo: contact.memo,
      isPrimary: contact.primary,
      notifyJob: contact.jobNotifications,
      notifyInvoice: false,
    };

    await test.step('The request sends the new phone', () => {
      expect(response.request().postDataJSON()).toMatchObject({
        kind: expected.kind,
        value: expected.value,
        memo: expected.memo,
        isPrimary: expected.isPrimary,
        notifyJob: expected.notifyJob,
        notifyInvoice: expected.notifyInvoice,
      });
    });

    const saved = await test.step('The response holds the new contact method', async () => {
      const { data } = await response.json();
      expect(data).toMatchObject(expected);
      expect(data.id, 'contact method id').toEqual(expect.any(String));
      return data;
    });

    await test.step('The side panel lists it', async () => {
      await expect(customerPage.contactMethodAddedToast).toBeVisible();
      await expect(panel.root).toBeHidden();
      await expect(customerPage.contactMethodLine(contact.value)).toHaveText(`${contact.value} · ${contact.memo}`);
      await monitor.waitForApiToSettle();
    });

    await test.step('After a reload, it is saved and the other contact methods are unchanged', async () => {
      const [contacts] = await Promise.all([customerPage.waitForContacts(), customerPage.open()]);
      await monitor.waitForApiToSettle();
      expect(contacts.status(), 'GET /api/v1/customers/<id>/contacts').toBe(200);
      const after = (await contacts.json()).data;
      expect(after, 'contact methods after').toHaveLength(before.length + 1);
      expect(after.find(found => found.id === saved.id), 'the new contact method').toMatchObject(expected);
      for (const original of before) {
        expect(after.find(found => found.id === original.id), `${original.kind} ${original.value}`).toEqual(original);
      }

      await expect(customerPage.contactMethodLine(contact.value)).toHaveText(`${contact.value} · ${contact.memo}`);
      await expect(customerPage.contactMethod(customerData.phone)).toBeVisible();
      await expect(customerPage.contactMethod(customerData.email)).toBeVisible();
    });

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
