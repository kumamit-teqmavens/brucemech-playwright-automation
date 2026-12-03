// Scenario 5: Customers > Edit contact methods updates a contact method. The
// test creates its own customer with Call Booking's New Customer (Scenario
// 1's flow) and adds an office phone to it (Scenario 4's flow), so the only
// contact method it edits is one it made. Explored by hand on 2 Dec 2026 on
// the automation tenant (exploration customer #1024).
//
// The phone is added as the primary phone with Job Notifications off, as in
// Scenario 4. The edit changes only its number and memo: it stays the primary
// phone and Job Notifications stay off, so the number is never texted about
// jobs. The dialog sends only what changed, so the customer's mobile and
// email must come back exactly as they were.
//
// Not covered, because the expected behaviour isn't confirmed:
// - emptying an existing value: Save closes the dialog without a message and
//   sends nothing, so the change is silently lost (seen 2 Dec 2026);
// - changing Primary: whether a customer's only phone may be non-primary
//   (unticking it was accepted on 2 Dec 2026), and what Primary does to
//   another contact method of the same kind.
// The customer is kept in QA, noted as "created-customer".
const { test, expect } = require('../../fixtures');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { CustomerPage } = require('../../pages/CustomerPage');
const { API } = require('../../config/constants');
const { residentialCustomer, officePhoneContact, officePhoneEdits } = require('../../data/customers');

test.describe('Customers', { tag: '@customers' }, () => {
  test('Edit contact methods updates a phone the test added', async ({ page, monitor, testData }, testInfo) => {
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

    // The primary phone, with Job Notifications off (Scenario 4's data).
    const contact = officePhoneContact(testData, { otherThan: customerData.phone });
    const edits = officePhoneEdits(testData, { otherThan: [customerData.phone, contact.value] });
    const customerPage = new CustomerPage(page, created.id);

    const added = await test.step('Add an office phone with Edit contact methods', async () => {
      await customerPage.open();
      await monitor.waitForApiToSettle();
      const panel = await customerPage.openContactMethods();
      await panel.addContactMethod(contact.kind);
      await panel.fillPhone(contact.kind, contact.value);
      await panel.memoInput(contact.kind).fill(contact.memo);
      await panel.setNotifications(contact.kind, { jobNotifications: contact.jobNotifications, primary: contact.primary });
      const response = await panel.saveNew();
      expect(response.status(), 'POST /api/v1/customers/<id>/contacts').toBe(201);
      await expect(customerPage.contactMethodAddedToast).toBeVisible();
      await expect(panel.root).toBeHidden();
      await monitor.waitForApiToSettle();
      return (await response.json()).data;
    });
    const asAdded = {
      kind: contact.apiKind,
      value: contact.value,
      memo: contact.memo,
      isPrimary: contact.primary,
      notifyJob: contact.jobNotifications,
      notifyInvoice: false,
    };
    expect(added, 'the added phone').toMatchObject(asAdded);

    // The dialog is opened on a freshly loaded page, with the saved contact methods.
    const before = await test.step('Reload the customer page', async () => {
      const [contacts] = await Promise.all([customerPage.waitForContacts(), customerPage.open()]);
      expect(contacts.status(), 'GET /api/v1/customers/<id>/contacts').toBe(200);
      await monitor.waitForApiToSettle();
      return (await contacts.json()).data;
    });
    // The mobile and email entered at creation, and the phone as added.
    expect(before, 'contact methods before the edit').toHaveLength(3);
    expect(before.map(({ kind, value }) => ({ kind, value }))).toEqual(
      expect.arrayContaining([
        { kind: 'mobile', value: customerData.phone },
        { kind: 'email', value: customerData.email },
      ]),
    );
    const phoneBefore = before.find(found => found.id === added.id);
    expect(phoneBefore, 'the added phone, as saved').toMatchObject(asAdded);

    // Every request that writes contact methods, to show what Save sends.
    const writes = [];
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      const isContactPath = path.startsWith(`${API.customers}/${created.id}/contacts`) || path.startsWith(`${API.contacts}/`);
      if (request.method() !== 'GET' && isContactPath) writes.push(`${request.method()} ${path}`);
    });

    const panel = await customerPage.openContactMethods();
    await test.step('The dialog shows the saved contact methods', async () => {
      await expect(panel.valueInput('Mobile Phone')).toHaveValue(customerData.phone);
      await expect(panel.valueInput('Email')).toHaveValue(customerData.email);
      await expect(panel.valueInput(contact.kind)).toHaveValue(contact.value);
      await expect(panel.memoInput(contact.kind)).toHaveValue(contact.memo);
      await expect(panel.notificationsButton(contact.kind)).toHaveText(/— off$/);
      await panel.openNotifications(contact.kind);
      await expect(panel.jobNotificationsCheckbox(contact.kind)).not.toBeChecked();
      await expect(panel.primaryCheckbox(contact.kind)).toBeChecked();
    });

    await test.step('A phone number that is too short is refused and nothing is sent', async () => {
      await panel.valueInput(contact.kind).fill('123');
      await panel.saveButton.click();
      await expect(panel.problemSummary).toBeVisible();
      await expect(panel.card(contact.kind).getByText('Enter a 10-digit US phone number, for example (205) 555-0134.')).toBeVisible();
      await expect(panel.valueInput(contact.kind)).toHaveAttribute('aria-invalid', 'true');
      await expect(panel.root).toBeVisible();
      expect(writes, 'contact requests sent').toEqual([]);
    });

    await test.step('Enter the new number and memo, and leave Primary and Job Notifications as they are', async () => {
      await panel.fillPhone(contact.kind, edits.value);
      await panel.memoInput(contact.kind).fill(edits.memo);
      await expect(panel.primaryCheckbox(contact.kind)).toBeChecked();
      await expect(panel.jobNotificationsCheckbox(contact.kind)).not.toBeChecked();
    });

    const response = await test.step('Save', () => panel.saveEdit(added.id));
    expect(response.status(), 'PATCH /api/v1/contacts/<id>').toBe(200);
    expect(writes, 'contact requests sent').toEqual([`PATCH ${API.contacts}/${added.id}`]);

    // The phone after the edit: the new number and memo, and everything else
    // as it was (still the primary phone, Job Notifications still off).
    const expected = {
      ...phoneBefore,
      value: edits.value,
      memo: edits.memo,
      isPrimary: contact.primary,
      notifyJob: contact.jobNotifications,
      updatedAt: expect.any(String),
    };

    await test.step('The request sends the edited phone', () => {
      expect(response.request().postDataJSON()).toMatchObject({
        kind: contact.apiKind,
        value: edits.value,
        memo: edits.memo,
        isPrimary: contact.primary,
        notifyJob: contact.jobNotifications,
        notifyInvoice: false,
      });
    });

    const saved = await test.step('The response holds the edited phone', async () => {
      const { data } = await response.json();
      expect(data).toMatchObject(expected);
      expect(Date.parse(data.updatedAt), 'updatedAt').toBeGreaterThan(Date.parse(phoneBefore.updatedAt));
      return data;
    });

    await test.step('The side panel shows the edited phone', async () => {
      await expect(customerPage.contactMethodUpdatedToast).toBeVisible();
      await expect(panel.root).toBeHidden();
      await expect(customerPage.contactMethodLine(edits.value)).toHaveText(`${edits.value} · ${edits.memo}`);
      await expect(customerPage.contactMethodNotifications(edits.value)).toHaveAccessibleName(`Notifications off for ${edits.value}`);
      await expect(customerPage.contactMethodLine(contact.value)).toHaveCount(0);
      await monitor.waitForApiToSettle();
    });

    await test.step('After a reload, the edit is saved and the other contact methods are unchanged', async () => {
      const [contacts] = await Promise.all([customerPage.waitForContacts(), customerPage.open()]);
      await monitor.waitForApiToSettle();
      expect(contacts.status(), 'GET /api/v1/customers/<id>/contacts').toBe(200);
      const after = (await contacts.json()).data;
      expect(after, 'contact methods after').toHaveLength(before.length);
      expect(after.find(found => found.id === added.id), 'the edited phone').toEqual({ ...expected, updatedAt: saved.updatedAt });
      for (const original of before.filter(found => found.id !== added.id)) {
        expect(after.find(found => found.id === original.id), `${original.kind} ${original.value}`).toEqual(original);
      }

      await expect(customerPage.contactMethodLine(edits.value)).toHaveText(`${edits.value} · ${edits.memo}`);
      await expect(customerPage.contactMethodNotifications(edits.value)).toHaveAccessibleName(`Notifications off for ${edits.value}`);
      await expect(customerPage.contactMethodLine(contact.value)).toHaveCount(0);
      await expect(customerPage.contactMethod(customerData.phone)).toBeVisible();
      await expect(customerPage.contactMethod(customerData.email)).toBeVisible();
    });

    await test.step('Edit contact methods shows the edited phone, still the primary phone', async () => {
      const reopened = await customerPage.openContactMethods();
      await expect(reopened.valueInput(contact.kind)).toHaveValue(edits.value);
      await expect(reopened.memoInput(contact.kind)).toHaveValue(edits.memo);
      await reopened.openNotifications(contact.kind);
      await expect(reopened.jobNotificationsCheckbox(contact.kind)).not.toBeChecked();
      await expect(reopened.primaryCheckbox(contact.kind)).toBeChecked();
      await reopened.cancelButton.click();
      await expect(reopened.root).toBeHidden();
      expect(writes, 'contact requests sent').toEqual([`PATCH ${API.contacts}/${added.id}`]);
    });

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
