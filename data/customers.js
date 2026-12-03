// Customer test data, and the way the app writes addresses on screen.

/** A fixed address: the name, email and phone make each customer unique. */
const TEST_ADDRESS = {
  street: '100 AUTO Test Street',
  unit: null,
  city: 'Spring',
  state: 'TX',
  zip: '77373',
  country: 'US',
};

/**
 * A residential customer who is also the service location, Call Booking's
 * default ("The customer is the same as the tenant"). Name and email come from
 * the test's TestData, so they carry the run ID and the test's key.
 */
function residentialCustomer(testData, { phone = testData.phone() } = {}) {
  return {
    type: 'residential',
    name: testData.name('Customer'),
    address: { ...TEST_ADDRESS },
    phone,
    email: testData.email('customer'),
  };
}

/**
 * What the edit test changes on a residential customer from
 * residentialCustomer(): the type, a new name (with the test's prefix), the
 * billing street, unit, city and ZIP (state and country stay), and one
 * Additional Info box, named as on the form and in the API.
 */
function customerEdits(testData) {
  return {
    type: 'commercial',
    name: testData.name('Customer'),
    address: { street: '200 AUTO Edited Avenue', unit: 'Suite 5', city: 'Houston', state: 'TX', zip: '77002', country: 'US' },
    additionalInfo: { label: 'Exclude from Bulk Printing', key: 'excludeFromBulkPrinting' },
  };
}

/**
 * The contact method the contacts test adds: an office phone (a fictional
 * number, not `otherThan`) with a memo carrying the test's prefix. Job
 * Notifications off, so the number is never texted about jobs, and marked as
 * the primary phone. `kind` is the dialog's label, `apiKind` the API's.
 */
function officePhoneContact(testData, { otherThan } = {}) {
  let phone;
  do phone = testData.phone();
  while (phone === otherThan);
  return { kind: 'Phone', apiKind: 'phone', value: phone, memo: testData.name('Office line'), jobNotifications: false, primary: true };
}

/**
 * What the contact-edit test changes on the office phone it added: a new
 * fictional number (none of `otherThan`) and a new memo with the test's
 * prefix. Primary and Job Notifications are left as they are.
 */
function officePhoneEdits(testData, { otherThan = [] } = {}) {
  let phone;
  do phone = testData.phone();
  while (otherThan.includes(phone));
  return { value: phone, memo: testData.name('Office line') };
}

/** "100 AUTO Test Street, Spring TX 77373" (with a unit: "… Street Unit 4, Spring TX 77373"). */
function addressLine({ street, unit, city, state, zip }) {
  return `${street}${unit ? ` ${unit}` : ''}, ${city} ${state} ${zip}`;
}

/** "(202) 555-0142" → "2025550142" */
function phoneDigits(phone) {
  return phone.replace(/\D/g, '');
}

module.exports = { residentialCustomer, customerEdits, officePhoneContact, officePhoneEdits, addressLine, phoneDigits };
