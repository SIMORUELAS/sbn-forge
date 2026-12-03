'use strict';

const crypto = require('node:crypto');
const { reviewCompositeAdministrativeInventory } = require('./composite-pg-administrative-inventory');
const { createCompositeInitializationContract } = require('./composite-pg-initialization-contract');

function reviewCompositeAdministrativeEvidence({ inventory, evidence, expectedEvidenceHash } = {}) {
  const observed = reviewCompositeAdministrativeInventory(inventory);
  if (observed.state !== 'review-required') {
    throw new Error('COMPOSITE_ADMIN_RESOURCES_NOT_READY');
  }
  if (typeof evidence !== 'string' || Buffer.byteLength(evidence) > 256 * 1024 ||
      typeof expectedEvidenceHash !== 'string' || !/^[a-f0-9]{64}$/i.test(expectedEvidenceHash)) {
    throw new Error('COMPOSITE_ADMIN_EVIDENCE_INVALID');
  }
  const evidenceHash = crypto.createHash('sha256').update(evidence).digest('hex');
  if (evidenceHash !== expectedEvidenceHash.toLowerCase()) {
    throw new Error('COMPOSITE_ADMIN_EVIDENCE_HASH_MISMATCH');
  }
  const document = JSON.parse(evidence);
  if (!document || document.kind !== 'studio.composite.pg.windows-administrative-preparation' ||
      document.version !== 1 || document.rootDirectory !== observed.rootDirectory ||
      document.proposedDataDirectory !== observed.rootDirectory + '\\data' ||
      document.runnerAccount !== 'SBNForgePgTest' || document.runnerEnabled !== false ||
      document.proposedPort !== 55439 || document.bindAddress !== '127.0.0.1' ||
      document.administratorElevated !== true || document.explicitAclPolicyVerified !== true ||
      document.dataDirectoryCreated !== false || document.clusterInitialized !== false ||
      ['clusterInitializationAuthorized', 'provisioningAuthorized', 'fixtureExecutionAuthorized',
        'installationAuthorized', 'publicationAuthorized', 'certified'].some(key => document[key] !== false)) {
    throw new Error('COMPOSITE_ADMIN_EVIDENCE_SCOPE_MISMATCH');
  }
  const report = {
    kind: 'studio.composite.pg.administrative-evidence-review', version: 1,
    inventoryHash: observed.reviewHash, evidenceHash,
    administrativePlanHash: observed.administrativePlanHash,
    initializationContractHash: createCompositeInitializationContract().contractHash,
    evidenceHashMatched: true, declaredScopeMatched: true,
    independentEvidenceVerified: false, effectiveAccessVerified: false,
    independentTrustAnchorVerified: false, binaryAuthenticityVerified: false,
    clusterInitializationAuthorized: false, provisioningAuthorized: false,
    fixtureExecutionAuthorized: false, installationAuthorized: false,
    publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { reviewCompositeAdministrativeEvidence };
