'use strict';

// Until independent OS identity, trust and reservation are integrated,
// no caller-supplied approval or review report can enable real execution.
function assertCompositeFixtureExecutionAuthorized() {
  throw new Error('COMPOSITE_FIXTURE_INDEPENDENT_AUTHORIZATION_REQUIRED');
}

module.exports = { assertCompositeFixtureExecutionAuthorized };
