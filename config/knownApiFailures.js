// API failures that are known and accepted for now, for example from a feature
// the devs haven't finished. The smoke test gives a module's entries to the
// page monitor (utils/pageMonitor.js):
// - A call that matches the method, path AND status is noted on the test as
//   "expected-api-failure" instead of failing it.
// - Anything else still fails, including another status on the same path and
//   calls that get no response at all.
// - An entry that didn't happen in a passing test is noted as
//   "expected-api-failure-not-seen", so fixed issues get removed from the list.
//
// Keep each entry narrow (exact path where possible), say why, and link the bug:
//
// { module: 'Reports', method: 'GET', path: '/api/v1/reports/catalog', status: 501,
//   reason: 'Reports are planned for a later phase', bug: 'BM-XXX' },
//
// Empty on 25 Nov 2026: no module page had a failing API call.
module.exports = [];
