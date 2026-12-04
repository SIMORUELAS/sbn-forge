'use strict';

const crypto = require('node:crypto');
const { reviewCompositeC5Approval } = require('./composite-pg-c5-approval-review');

// Reservation descriptors only. No filesystem writes or locks are acquired.
function createCompositeC5ReservationPlan(input, options) {
  const approval = reviewCompositeC5Approval(input, options);
  const report = {
    kind: 'studio.composite.pg.c5-reservation-plan', version: 1,
    approvalReviewHash: approval.reviewHash,
    authorizationId: approval.authorizationId,
    operation: approval.operation,
    expiresAt: approval.expiresAt,
    ledgerDirectory: 'C:\\SBN_FORGE_TEST\\security\\ledger',
    authorizationFile: 'c5-' + approval.authorizationId + '.json',
    resourceLockFile: 'c5-cluster-55439.lock',
    exclusiveCreateRequired: true,
    durableWriteRequired: true,
    permanentAuthorizationConsumptionRequired: true,
    automaticStaleLockRemovalAllowed: false,
    independentAclVerificationRequired: true,
    blockers: Object.freeze([...approval.blockers, 'PROTECTED_LEDGER_REQUIRED', 'EXCLUSIVE_RESOURCE_RESERVATION_REQUIRED']),
    reservationAcquired: false, authorizationConsumed: false,
    replayProtectionVerified: false, independentTrustAnchorVerified: false,
    executable: false, clusterInitializationAuthorized: false, startupAuthorized: false,
    provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reservationPlanHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { createCompositeC5ReservationPlan };
