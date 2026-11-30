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

/** "100 AUTO Test Street, Spring TX 77373" (with a unit: "… Street Unit 4, Spring TX 77373"). */
function addressLine({ street, unit, city, state, zip }) {
  return `${street}${unit ? ` ${unit}` : ''}, ${city} ${state} ${zip}`;
}

/** "(202) 555-0142" → "2025550142" */
function phoneDigits(phone) {
  return phone.replace(/\D/g, '');
}

module.exports = { residentialCustomer, addressLine, phoneDigits };
