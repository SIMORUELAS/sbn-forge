'use strict';

const crypto = require('node:crypto');
const { correlateCompositeClusterIdentifiers } = require('./composite-pg-initialization-contract');
const { createCompositeC5OperationPlan } = require('./composite-pg-c5-operation-plan');
const { validateWindowsDirectory } = require('./composite-pg-local-environment-review');

function reviewCompositeC5Identity(input, observation = {}) {
  const plan = createCompositeC5OperationPlan(input);
  const identity = correlateCompositeClusterIdentifiers(observation);
  const data = 'C:\\SBN_FORGE_TEST\\data';
  if (validateWindowsDirectory(observation.liveDataDirectory).toLowerCase() !== data.toLowerCase() ||
      observation.address !== '127.0.0.1' || observation.port !== 55439 ||
      observation.windowsAccount !== plan.requiredWindowsAccount ||
      !Number.isSafeInteger(observation.postmasterPid) || observation.postmasterPid <= 0 ||
      observation.listenerPid !== observation.postmasterPid) {
    throw new Error('COMPOSITE_C5_IDENTITY_OBSERVATION_MISMATCH');
  }
  const report = {
    kind: 'studio.composite.pg.c5-identity-review', version: 1,
    operationPlanHash: plan.planHash, identifierHash: identity.identifierHash,
    dataDirectory: data, address: observation.address, port: observation.port,
    windowsAccount: observation.windowsAccount, postmasterPid: observation.postmasterPid,
    declaredObservationsMatched: true, independentEvidenceVerified: false,
    freshInitializationVerified: false, disposableInstanceVerified: false,
    blockers: plan.blockers, executable: false, clusterInitializationAuthorized: false,
    startupAuthorized: false, provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { reviewCompositeC5Identity };
