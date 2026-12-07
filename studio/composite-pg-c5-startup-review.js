'use strict';

const crypto = require('node:crypto');
const { createCompositeC5OperationPlan } = require('./composite-pg-c5-operation-plan');
const { validateSystemIdentifier } = require('./composite-pg-instance-identity');
const { validateWindowsDirectory } = require('./composite-pg-local-environment-review');

// Separate post-init review. Declared evidence is not physical certification.
function reviewCompositeC5Startup(initialInput, initialization, observation) {
  const plan = createCompositeC5OperationPlan(initialInput);
  if (plan.blockers.some(value => ['EXISTING_DATA_DIRECTORY', 'DEDICATED_PORT_OCCUPIED',
    'ADMINISTRATIVE_RESOURCES_NOT_READY'].includes(value))) {
    throw new Error('COMPOSITE_C5_INITIAL_STATE_BLOCKED');
  }
  if (!initialization || initialization.planHash !== plan.planHash ||
      initialization.exitCode !== 0 || initialization.dataDirectoryCreated !== true ||
      !observation || observation.dataExists !== true || observation.reparsePoint !== false ||
      observation.portInUse !== false || observation.postmasterPresent !== false ||
      observation.pgVersion !== '15' || observation.clusterState !== 'shut down' ||
      validateWindowsDirectory(observation.dataDirectory).toLowerCase() !== 'c:\\sbn_forge_test\\data' ||
      validateSystemIdentifier(initialization.systemIdentifier) !== validateSystemIdentifier(observation.systemIdentifier)) {
    throw new Error('COMPOSITE_C5_STARTUP_STATE_INVALID');
  }
  const report = {
    kind: 'studio.composite.pg.c5-startup-review', version: 1,
    initializationPlanHash: plan.planHash,
    identifierHash: crypto.createHash('sha256').update(observation.systemIdentifier).digest('hex'),
    startup: plan.startup,
    declaredStateMatched: true, independentEvidenceVerified: false,
    freshInitializationVerified: false,
    blockers: Object.freeze([...plan.blockers, 'INDEPENDENT_INITIALIZATION_EVIDENCE_REQUIRED',
      'PROTECTED_LEDGER_REQUIRED', 'EXPLICIT_STARTUP_APPROVAL_REQUIRED']),
    executable: false, clusterInitializationAuthorized: false, startupAuthorized: false,
    provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { reviewCompositeC5Startup };
