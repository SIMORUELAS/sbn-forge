'use strict';

const crypto = require('node:crypto');
const { reviewCompositeBinaryReference } = require('./composite-pg-binary-reference-review');
const { reviewCompositeAdministrativeInventory } = require('./composite-pg-administrative-inventory');
const { createCompositeInitializationContract } = require('./composite-pg-initialization-contract');

// This is a review-only boundary. Caller evidence never grants execution rights.
function reviewCompositeC5Preflight({ inventory, reference, administrativeInventory, portObservation } = {}) {
  const binary = reviewCompositeBinaryReference({ inventory, reference });
  const administrative = reviewCompositeAdministrativeInventory(administrativeInventory);
  const contract = createCompositeInitializationContract();
  if (!portObservation || portObservation.address !== '127.0.0.1' ||
      portObservation.port !== 55439 || typeof portObservation.inUse !== 'boolean') {
    throw new Error('COMPOSITE_C5_PORT_OBSERVATION_INVALID');
  }
  const blockers = ['INDEPENDENT_BINARY_TRUST_REQUIRED', 'PATCH_LEVEL_REVIEW_REQUIRED',
    'EFFECTIVE_NTFS_ACCESS_REVIEW_REQUIRED', 'INDEPENDENT_PORT_VERIFICATION_REQUIRED',
    'EXPLICIT_INITIALIZATION_APPROVAL_REQUIRED'];
  if (administrative.state !== 'review-required') {
    blockers.push('ADMINISTRATIVE_RESOURCES_NOT_READY');
  }
  if (administrative.dataExists) {
    blockers.push('EXISTING_DATA_DIRECTORY');
  }
  if (portObservation.inUse) {
    blockers.push('DEDICATED_PORT_OCCUPIED');
  }
  const report = {
    kind: 'studio.composite.pg.c5-preflight', version: 1,
    binaryReviewHash: binary.reviewHash,
    administrativeReviewHash: administrative.reviewHash,
    initializationContractHash: contract.contractHash,
    target: Object.freeze({ address: '127.0.0.1', port: 55439, dataDirectory: 'C:\\SBN_FORGE_TEST\\data' }),
    observedPortInUse: portObservation.inUse,
    blockers: Object.freeze(blockers),
    executable: false, clusterInitializationAuthorized: false,
    startupAuthorized: false, provisioningAuthorized: false,
    fixtureExecutionAuthorized: false, installationAuthorized: false,
    publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { reviewCompositeC5Preflight };
