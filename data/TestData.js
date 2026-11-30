const crypto = require('crypto');
const env = require('../config/env');

// Long-established US area codes, for phone(). Only (202) was tried by hand, on
// the old shared QA tenant (qa-tqm) on 27 Nov 2026; the list wasn't checked code
// by code on any tenant. Tests confirm the phone field shows the number they typed.
const AREA_CODES = ['202', '205', '206', '212', '213', '214', '303', '305', '312', '404', '415', '512', '602', '617', '702', '713', '801', '919'];

// Names test records so they can't be mistaken for manual QA data or for
// another test's records, and undoes them after the test.
//
// Every name and email carries the run ID and a key for this test attempt:
//   AUTO 261125-1430-k3f t4f1a2 Customer 1
//   bm.auto.261125-1430-k3f.t4f1a2.customer1@yopmail.com
// The key is a short hash of the test's ID, plus r<n> on a retry and x<n> on a
// --repeat-each copy, so two tests (or two attempts of one test) never share a
// name, and a record can be traced back to its test (the report notes each
// test's prefix as "test-data").
//
// Brucemech never hard-deletes, so "undo" means cancel or deactivate. Only
// records whose name or email carries this test's key can be registered for
// cleanup, so cleanup never reaches manual QA data or another test's records.
class TestData {
  constructor({ runId = env.runId, testInfo } = {}) {
    this.runId = runId;
    this.testKey = keyFor(testInfo);
    this.counters = {};
    this.cleanups = [];
  }

  /** "AUTO 261125-1430-k3f t4f1a2": every name this test makes starts with it. */
  get prefix() {
    return `AUTO ${this.runId} ${this.testKey}`;
  }

  /** "AUTO 261125-1430-k3f t4f1a2 Customer 1". The number counts per label. */
  name(label) {
    return `${this.prefix} ${label} ${this.next(`name:${label}`)}`;
  }

  /** "bm.auto.261125-1430-k3f.t4f1a2.customer1@yopmail.com" */
  email(label = 'user') {
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'user';
    return `bm.auto.${this.runId}.${this.testKey}.${slug}${this.next(`email:${slug}`)}@${env.testEmailDomain}`;
  }

  /**
   * A fictional US number such as "(202) 555-0142", in the format the app
   * saves. 555-0100 to 555-0199 are reserved for fiction in every area code,
   * so it can't reach a real person. It is random and other testers use the
   * same range, so check that no record has it before relying on that
   * (CallBookingPage.findUnusedPhone).
   */
  phone() {
    const areaCode = AREA_CODES[crypto.randomInt(AREA_CODES.length)];
    const line = String(100 + crypto.randomInt(100)).padStart(4, '0');
    return `(${areaCode}) 555-${line}`;
  }

  /** True if the value (a record's name or email) was made by this test attempt. The key must match exactly: "t4f1a2" doesn't own "t4f1a2r1". */
  owns(value) {
    if (typeof value !== 'string') return false;
    return value.startsWith(`${this.prefix} `) || value.includes(`bm.auto.${this.runId}.${this.testKey}.`);
  }

  /** Throws unless this test attempt made the value. Call it in an undo step, after loading the record again. */
  assertOwned(value) {
    if (!this.owns(value)) throw new Error(`Refusing to change "${value}": it was not created by this test (${this.prefix}).`);
  }

  /**
   * Registers how to undo a record this test created. Undo steps run after the
   * test, last-in, first-out. `record.name` (or `record.email`) must carry this
   * test's key. The undo step should load the record again and call
   * assertOwned() before changing it.
   */
  track(record, undo) {
    const label = record?.name ?? record?.email;
    if (!this.owns(label)) {
      throw new Error(`Cleanup refused for "${label}": only records named by this test (${this.prefix} …) can be tracked.`);
    }
    this.cleanups.push({ description: `${record.type ?? 'record'} "${label}"`, undo });
  }

  /** Runs every registered undo and returns the ones that failed. */
  async cleanup() {
    const failures = [];
    for (const { description, undo } of this.cleanups.reverse()) {
      try {
        await undo();
      } catch (error) {
        failures.push(`${description}: ${error.message}`);
      }
    }
    this.cleanups = [];
    return failures;
  }

  next(key) {
    this.counters[key] = (this.counters[key] ?? 0) + 1;
    return this.counters[key];
  }
}

/** "t4f1a2", "t4f1a2r1" (first retry), "t4f1a2x2" (third --repeat-each copy). */
function keyFor(testInfo) {
  if (!testInfo) return `t${crypto.randomBytes(3).toString('hex')}`;
  const hash = crypto.createHash('sha1').update(testInfo.testId).digest('hex').slice(0, 6);
  const retry = testInfo.retry ? `r${testInfo.retry}` : '';
  const repeat = testInfo.repeatEachIndex ? `x${testInfo.repeatEachIndex}` : '';
  return `t${hash}${retry}${repeat}`;
}

module.exports = { TestData };
