'use strict';

const crypto = require('node:crypto');
const { validateSystemIdentifier } = require('./composite-pg-instance-identity');
const { createCompositeDisposableEnvironmentPlan } = require('./composite-pg-disposable-environment-plan');

function createCompositeInitializationContract() {
  const environment = createCompositeDisposableEnvironmentPlan();
  const contract = {
    kind: 'studio.composite.pg.initialization-contract',
    version: 1,
    environmentPlanHash: environment.environmentPlanHash,
    initialization: {
      executable: 'initdb.exe',
      authentication: 'scram-sha-256',
      passwordInput: 'interactive',
      freshDirectoryRequired: true,
      explicitApprovalRequired: true
    },
    startup: {
      executable: 'pg_ctl.exe',
      bindAddress: '127.0.0.1',
      dedicatedPortRequired: true,
      serviceRegistrationAllowed: false
    },
    identityChecks: [
      'Read physical system identifier using pg_controldata',
      'Read live system identifier using independent administrative SQL connection',
      'Verify live data directory against freshly initialized directory',
      'Verify operating system process ownership and listening port',
      'Verify fresh initialization provenance and protected administrative trust'
    ],
    executable: false,
    clusterInitializationAuthorized: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false,
    installationAuthorized: false,
    publicationAuthorized: false
  };
  return Object.freeze({ ...contract,
    contractHash: crypto.createHash('sha256').update(JSON.stringify(contract)).digest('hex') });
}

function correlateCompositeClusterIdentifiers({ physicalIdentifier, liveIdentifier } = {}) {
  const physical = validateSystemIdentifier(physicalIdentifier);
  const live = validateSystemIdentifier(liveIdentifier);
  if (physical !== live) {
    throw new Error('COMPOSITE_PHYSICAL_LIVE_IDENTITY_MISMATCH');
  }
  return Object.freeze({
    kind: 'studio.composite.pg.cluster-identity-correlation',
    version: 1,
    identifierHash: crypto.createHash('sha256').update(physical).digest('hex'),
    identifiersMatched: true,
    independentEvidenceVerified: false,
    freshInitializationVerified: false,
    disposableInstanceVerified: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false,
    installationAuthorized: false,
    publicationAuthorized: false
  });
}

module.exports = { createCompositeInitializationContract, correlateCompositeClusterIdentifiers };
