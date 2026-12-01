'use strict';

const crypto = require('node:crypto');
const { createCompositeAdministrativeResourcePlan } = require('./composite-pg-administrative-resource-plan');
const { correlateCompositeClusterIdentifiers } = require('./composite-pg-initialization-contract');
const { preflightCompositePg } = require('./composite-pg-preflight');

async function reviewCompositeProvisioning({ physicalIdentifier, liveIdentifier, connection } = {}) {
  const plan = createCompositeAdministrativeResourcePlan();
  const identity = correlateCompositeClusterIdentifiers({ physicalIdentifier, liveIdentifier });
  const session = await preflightCompositePg({ ...connection, expectedIdentifier: physicalIdentifier });
  if (session.database !== plan.target.database || session.role !== plan.target.role ||
      session.sessionVerified !== true || session.privilegesVerified !== true ||
      session.emptySchemaVerified !== true || session.readOnly !== true ||
      session.databaseModified !== false || session.sessionIdentifierHash !== identity.identifierHash) {
    throw new Error('COMPOSITE_PROVISIONING_PREFLIGHT_INVALID');
  }
  const report = {
    kind: 'studio.composite.pg.provisioning-review', version: 1,
    administrativePlanHash: plan.administrativePlanHash,
    provisioningPlanHash: plan.provisioningPlanHash,
    suppliedIdentifierHash: identity.identifierHash,
    suppliedIdentifiersMatched: true,
    runnerSessionIdentifierMatched: true,
    target: plan.target,
    sessionVerified: true,
    privilegesVerified: true,
    emptySchemaVerified: true,
    independentInstanceIdentityVerified: false,
    trustStorageVerified: false,
    disposableInstanceVerified: false,
    readOnly: true,
    databaseModified: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false,
    certified: false,
    installationAuthorized: false,
    publicationAuthorized: false
  };
  return Object.freeze({ ...report,
    evidenceHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { reviewCompositeProvisioning };
