// Scenario 6: Billing > Bill and collect for a booked job. The test creates its
// own customer (Scenario 1's flow) and books a job for it (Scenario 2's flow:
// no technician, no booking confirmation). Then it bills the job and collects
// cash for it:
// - a typed $150.00 service line on the job's invoice;
// - Complete Job (after its Confirmation) with the pre-filled values;
// - a cash payment for the balance.
// Explored by hand on 3 Dec 2026 on the automation tenant (customer #1053,
// job and invoice #1010, payment #1000).
//
// Every run keeps a completed job, its paid invoice and a cash payment in the
// tenant, noted as "created-customer", "created-job" and "created-payment".
// The test never uses the payment's Unapply or Delete Payment, refunds, Save &
// Add to Batch, or any payment type but Cash.
//
// Nothing is sent: the tenant's Customer and Technician Notifications are all
// off (README > Environments), no technician is assigned, and nothing is
// emailed, texted or printed.
//
// Not checked:
// - the invoice's review and export status after payment (they stayed Needs
//   review and Pending), and the customer's Lifetime Revenue (it stayed $0.00);
// - tax (the tenant has no tax zone), discounts, partial payments and
//   overpayments.
const { test, expect } = require('../../fixtures');
const { CallBookingPage } = require('../../pages/CallBookingPage');
const { JobPage } = require('../../pages/JobPage');
const { AccountingInvoicesPage } = require('../../pages/AccountingInvoicesPage');
const { CustomerPaymentsPage } = require('../../pages/CustomerPaymentsPage');
const { residentialCustomer } = require('../../data/customers');
const { serviceCall } = require('../../data/jobs');
const { typedServiceLine, cashPayment, moneyLabel } = require('../../data/billing');

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test.describe('Billing', { tag: '@billing' }, () => {
  test('Bill and collect: a booked job is invoiced, completed and paid in cash', async ({ page, monitor, testData }, testInfo) => {
    // The longest flow so far, across Call Booking, the job and Accounting.
    test.slow();

    const callBooking = new CallBookingPage(page);
    await callBooking.open();
    await monitor.waitForApiToSettle();

    const customerData = residentialCustomer(testData, {
      phone: await test.step('Find a phone number no location has', () => callBooking.findUnusedPhone(() => testData.phone())),
    });
    const { customer } = await test.step('Create the customer with New Customer', async () => {
      const panel = await callBooking.openNewCustomer();
      await panel.fillSameAsTenant(customerData);
      const response = await panel.create();
      expect(response.status(), 'POST /api/v1/customers').toBe(201);
      return (await response.json()).data;
    });
    testInfo.annotations.push({ type: 'created-customer', description: `#${customer.number} (${customer.id}) "${customerData.name}", kept in QA` });
    await expect(callBooking.locationResult(customerData.name, customerData.address)).toHaveAttribute('aria-pressed', 'true');

    const job = serviceCall(testData);
    const booked = await test.step('Book a job with no technician and no booking confirmation', async () => {
      const form = callBooking.jobDetails;
      await form.choose(form.jobTypeSelect, job.jobType);
      await form.choose(form.businessUnitSelect, job.businessUnit);
      await form.startDateInput.fill(job.date);
      await form.fillDetails(job);
      const response = await form.book();
      expect(response.status(), 'POST /api/v1/calls/book').toBe(201);
      expect(response.request().postDataJSON()).toMatchObject({ technicianIds: [], sendConfirmation: false });
      await expect(callBooking.jobBookedToast).toBeVisible();
      return (await response.json()).data;
    });
    testInfo.annotations.push({ type: 'created-job', description: `#${booked.number} (${booked.id}) for "${customerData.name}", kept in QA` });

    const jobPage = new JobPage(page, booked.id);
    await test.step('Booking opens the new job', async () => {
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(jobPage.path)}$`));
      await expect(jobPage.heading).toHaveText(new RegExp(`^#${booked.number}: `));
      // Let the page finish loading before the reload, so none of its calls is cut off.
      await monitor.waitForApiToSettle();
    });

    const invoice = await test.step('Open the job: it has an invoice, not dated yet', async () => {
      const [response] = await Promise.all([jobPage.waitForInvoice(), jobPage.open()]);
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/jobs/<id>/invoice').toBe(200);
      const data = (await response.json()).data;
      expect(data).toMatchObject({ jobId: booked.id, displayNumber: String(booked.number), invoiceDate: null });
      return data;
    });

    const line = typedServiceLine(testData);
    const amount = line.unitPriceCents;
    // The invoice's totals in cents once the line is on it, before any payment.
    const unpaidTotals = { services: amount, subtotal: amount, tax: 0, total: amount, paid: 0, balance: amount };

    const lineResponse = await test.step('Add a typed $150.00 service line on the Invoice tab', async () => {
      await jobPage.tab('Invoice').click();
      const panel = await jobPage.openAddService(invoice.id);
      await panel.fillTypedService(line);
      const response = await panel.save();
      expect(response.status(), 'POST /api/v1/invoices/<id>/items').toBe(201);
      await expect(panel.root).toBeHidden();
      return response;
    });

    await test.step('The request sends the typed line, its price in cents', () => {
      expect(lineResponse.request().postDataJSON()).toMatchObject({
        kind: 'service',
        name: line.name,
        quantity: line.quantity,
        unitPrice: amount,
        taxable: false,
        addOn: false,
        incomeGlAccountId: expect.any(String),
        businessUnitId: expect.any(String),
      });
    });

    await test.step('The response holds the line and the new totals', async () => {
      const data = (await lineResponse.json()).data;
      expect(data.id, 'invoice id').toBe(invoice.id);
      const item = data.items.find(found => found.name === line.name);
      expect(item, 'the typed line').toMatchObject({ kind: 'service', unitPrice: amount, taxable: false, pricebookItemId: null });
      expect(Number(item.quantity), 'quantity').toBe(1);
      expect(data.totals).toMatchObject(unpaidTotals);
    });

    await test.step('The Invoice tab shows the line and the totals', async () => {
      await expect(jobPage.serviceLine(line.name)).toContainText('Typed line');
      await expect(jobPage.serviceLine(line.name)).toContainText(moneyLabel(amount));
      await expect(jobPage.invoiceTotal('Total')).toHaveText(moneyLabel(amount));
      await expect(jobPage.invoiceTotal('Paid')).toHaveText(moneyLabel(0));
      await expect(jobPage.invoiceTotal('Balance')).toHaveText(moneyLabel(amount));
      await monitor.waitForApiToSettle();
    });

    await test.step('After a reload, the invoice totals are saved', async () => {
      const [response] = await Promise.all([jobPage.waitForInvoice(), jobPage.open()]);
      await monitor.waitForApiToSettle();
      expect(response.status(), 'GET /api/v1/jobs/<id>/invoice').toBe(200);
      expect((await response.json()).data.totals).toMatchObject(unpaidTotals);
    });

    const completion = await test.step('Complete the job, keeping the pre-filled values', async () => {
      // The visit isn't Done, so the app asks first and says what will happen to it.
      const confirmation = await jobPage.openCompleteJob();
      await expect(confirmation.root).toContainText('There is 1 appointment that is not yet Done. 1 appointment will be marked as Unused.');
      await expect(confirmation.unassignTechniciansCheckbox).not.toBeChecked();
      const panel = await confirmation.continueToPanel();
      await expect(panel.invoiceNumberInput).toHaveValue(String(booked.number));
      await expect(panel.dateCompletedInput).not.toHaveValue('');
      await expect(panel.timeCompletedInput).not.toHaveValue('');
      const invoiceDate = await panel.invoiceDateInput.inputValue();
      expect(invoiceDate, 'Invoice Date').toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const response = await panel.complete();
      expect(response.status(), 'POST /api/v1/jobs/<id>/complete').toBe(201);
      await expect(jobPage.jobCompletedToast).toBeVisible();
      await expect(panel.root).toBeHidden();
      await monitor.waitForApiToSettle();
      return { response, invoiceDate };
    });

    await test.step('The request sends the pre-filled invoice values', () => {
      expect(completion.response.request().postDataJSON()).toMatchObject({
        invoice: {
          displayNumber: String(booked.number),
          invoiceDate: completion.invoiceDate,
          completedAt: expect.any(String),
          taxZoneId: null,
          customerPo: job.customerPo,
          excludeFromPayroll: false,
        },
      });
    });

    await test.step('The response holds the completed job', async () => {
      expect((await completion.response.json()).data).toMatchObject({
        id: booked.id,
        number: booked.number,
        status: 'completed',
        completedAt: expect.any(String),
      });
    });

    await test.step('After a reload, the job is Completed, its visit Unused and its invoice dated', async () => {
      const [invoiceResponse, jobResponse] = await Promise.all([jobPage.waitForInvoice(), jobPage.open()]);
      await monitor.waitForApiToSettle();
      const saved = (await jobResponse.json()).data;
      expect(saved.status, 'job status').toBe('completed');
      // The visit was never worked, so completing the job marked it Unused, as the Confirmation said.
      expect(saved.appointments.map(visit => visit.status), 'visit statuses').toEqual(['unused']);
      expect((await invoiceResponse.json()).data).toMatchObject({ invoiceDate: completion.invoiceDate, totals: unpaidTotals });

      await expect(jobPage.status('Completed')).toBeVisible();
      await jobPage.tab('Appointments').click();
      await expect(jobPage.visit(`#${booked.number}-1`).getByText('Unused', { exact: true })).toBeVisible();
      await monitor.waitForApiToSettle();
    });

    const invoices = new AccountingInvoicesPage(page);
    await test.step('Accounting > Invoices lists the invoice, unpaid', async () => {
      await invoices.open();
      const response = await invoices.search(invoice.displayNumber);
      expect(response.status(), 'GET /api/v1/accounting/invoice-register').toBe(200);
      expect((await response.json()).data.find(found => found.id === invoice.id), 'the invoice in the list').toMatchObject({
        displayNumber: invoice.displayNumber,
        jobId: booked.id,
        jobStatus: 'completed',
        invoiceDate: completion.invoiceDate,
        total: amount,
        balance: amount,
        paidStatus: 'unpaid',
      });
      await expect(await invoices.cell(invoice.displayNumber, 'Invoice Total')).toHaveText(moneyLabel(amount));
      await expect(await invoices.cell(invoice.displayNumber, 'Invoice Balance')).toHaveText(moneyLabel(amount));
      await expect(await invoices.cell(invoice.displayNumber, 'Paid Status')).toHaveText('Unpaid');
      await monitor.waitForApiToSettle();
    });

    const payment = cashPayment(testData, amount);
    const { paymentResponse, cashType } = await test.step('Record a cash payment for the balance', async () => {
      await jobPage.open();
      await monitor.waitForApiToSettle();
      await jobPage.tab('Invoice').click();
      const { dialog, options } = await jobPage.openAddPayment();
      expect(options.status(), 'GET /api/v1/accounting/payment-options').toBe(200);
      const cash = (await options.json()).data.paymentTypes.find(type => type.label === payment.type);
      expect(cash, 'the Cash payment type').toBeDefined();
      // The dialog starts at the balance owed.
      await expect(dialog.amountInput).toHaveValue(payment.amount);
      await dialog.chooseType(payment.type);
      await dialog.amountInput.fill(payment.amount);
      await dialog.paidOnInput.fill(payment.paidOn);
      await dialog.memoInput.fill(payment.memo);
      await expect(dialog.paysInFullMessage).toBeVisible();
      const response = await dialog.savePayment();
      expect(response.status(), 'POST /api/v1/accounting/payments').toBe(201);
      await expect(jobPage.paymentRecordedToast).toBeVisible();
      await expect(dialog.root).toBeHidden();
      return { paymentResponse: response, cashType: cash };
    });

    await test.step('The request records cash for the whole balance against this invoice', () => {
      const sent = paymentResponse.request().postDataJSON();
      expect(sent).toMatchObject({ paymentTypeId: cashType.id, amount, paidOn: payment.paidOn, authorizationCode: null, memo: payment.memo });
      expect(sent.applications, 'applications').toEqual([{ invoiceId: invoice.id, amount }]);
    });

    const recorded = await test.step('The response: the whole amount applied, no credit left', async () => {
      const data = (await paymentResponse.json()).data;
      expect(data).toMatchObject({ amount, amountApplied: amount, creditRemaining: 0 });
      expect(data.id, 'payment id').toEqual(expect.any(String));
      expect(data.number, 'payment number').toEqual(expect.any(Number));
      return data;
    });
    testInfo.annotations.push({
      type: 'created-payment',
      description: `#${recorded.number} (${recorded.id}) ${moneyLabel(amount)} cash on invoice #${invoice.displayNumber}, kept in QA`,
    });

    await test.step('After a reload, the invoice is paid in full', async () => {
      await monitor.waitForApiToSettle();
      const [response] = await Promise.all([jobPage.waitForInvoice(), jobPage.open()]);
      await monitor.waitForApiToSettle();
      expect((await response.json()).data.totals).toMatchObject({ ...unpaidTotals, paid: amount, balance: 0 });
      await jobPage.tab('Invoice').click();
      await expect(jobPage.invoiceTotal('Paid')).toHaveText(moneyLabel(amount));
      await expect(jobPage.invoiceTotal('Balance')).toHaveText(moneyLabel(0));
    });

    await test.step('Accounting > Invoices shows the invoice as Paid', async () => {
      await invoices.open();
      const response = await invoices.search(invoice.displayNumber);
      expect((await response.json()).data.find(found => found.id === invoice.id), 'the invoice in the list').toMatchObject({
        total: amount,
        balance: 0,
        paidStatus: 'paid',
      });
      await expect(await invoices.cell(invoice.displayNumber, 'Invoice Balance')).toHaveText(moneyLabel(0));
      await expect(await invoices.cell(invoice.displayNumber, 'Paid Status')).toHaveText('Paid');
      await monitor.waitForApiToSettle();
    });

    await test.step('Accounting > Customer Payments lists the payment', async () => {
      const payments = new CustomerPaymentsPage(page);
      await payments.open();
      const response = await payments.search(recorded.number);
      expect(response.status(), 'GET /api/v1/accounting/payment-register').toBe(200);
      expect((await response.json()).data.find(found => found.id === recorded.id), 'the payment in the list').toMatchObject({
        number: recorded.number,
        paidOn: payment.paidOn,
        amount,
        amountApplied: amount,
        creditRemaining: 0,
        paymentType: payment.type,
        memo: payment.memo,
        customerName: customerData.name,
      });
      await expect(await payments.cell(recorded.number, 'Payment Amount')).toHaveText(moneyLabel(amount));
      await expect(await payments.cell(recorded.number, 'Amount Applied')).toHaveText(moneyLabel(amount));
      await expect(await payments.cell(recorded.number, 'Payment Type')).toHaveText(payment.type);
      await expect(await payments.cell(recorded.number, 'Memo')).toHaveText(payment.memo);
      await monitor.waitForApiToSettle();
    });

    // No failed API call or page error anywhere in the test.
    monitor.expectHealthy();
  });
});
