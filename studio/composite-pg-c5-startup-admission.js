'use strict';
const crypto = require('node:crypto');
const { reviewCompositeC5Startup } = require('./composite-pg-c5-startup-review');
const { reviewCompositeC5ScopedApproval } = require('./composite-pg-c5-scoped-approval');
const { reviewCompositeC5Identity } = require('./composite-pg-c5-identity-review');
const { reviewCompositeC5InitializationOutcome } = require('./composite-pg-c5-initialization-admission');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const disabled = Object.freeze({ executable: false, startupAuthorized: false,
  clusterInitializationAuthorized: false, provisioningAuthorized: false, fixtureExecutionAuthorized: false,
  installationAuthorized: false, publicationAuthorized: false, certified: false });

function reviewCompositeC5StartupAdmission(input, options, history, now = Date.now()) {
  const state = reviewCompositeC5Startup(input.initialInput, input.initialization, input.observation);
  const approval = reviewCompositeC5ScopedApproval('startup', input, { ...options, now });
  const prior = reviewCompositeC5InitializationOutcome(input.initialInput, history.options,
    history.transition, history.outcome, now);
  if (prior.status !== 'DECLARED_SUCCESS' || prior.planHash !== state.initializationPlanHash ||
      prior.identifierHash !== state.identifierHash || history.outcome.admittedAt > approval.issuedAt ||
      history.options.approval.authorizationId === approval.authorizationId) {
    throw new Error('COMPOSITE_C5_STARTUP_HISTORY_MISMATCH');
  }
  const report = { kind: 'studio.composite.pg.c5.startup-admission', version: 1,
    stateHash: state.reviewHash, initializationReviewHash: prior.reviewHash,
    approvalReviewHash: approval.reviewHash, authorizationId: approval.authorizationId,
    identifierHash: state.identifierHash, descriptor: state.startup, admittedAt: now,
    expiresAt: approval.expiresAt, independentEvidenceVerified: false,
    historyBoundByStartupSignature: false, protectedLedgerVerified: false, ...disabled };
  return Object.freeze({ ...report, admissionHash: digest(report) });
}

function reviewCompositeC5StartupOutcome(input, options, history, outcome, now = Date.now()) {
  if (!outcome || !Number.isSafeInteger(outcome.admittedAt) || !Number.isSafeInteger(now) ||
      outcome.admittedAt > now || !Number.isSafeInteger(outcome.exitCode) ||
      typeof outcome.interrupted !== 'boolean') {
    throw new Error('COMPOSITE_C5_STARTUP_OUTCOME_INVALID');
  }
  const admission = reviewCompositeC5StartupAdmission(input, options, history, outcome.admittedAt);
  if (outcome.admissionHash !== admission.admissionHash) {
    throw new Error('COMPOSITE_C5_STARTUP_OUTCOME_INVALID');
  }
  let identityReviewHash = null;
  if (outcome.exitCode === 0 && !outcome.interrupted) {
    const identity = reviewCompositeC5Identity(input.initialInput, outcome.identity);
    if (identity.identifierHash !== admission.identifierHash) {
      throw new Error('COMPOSITE_C5_STARTUP_IDENTITY_MISMATCH');
    }
    identityReviewHash = identity.reviewHash;
  }
  const report = { kind: 'studio.composite.pg.c5.startup-outcome', version: 1,
    admissionHash: admission.admissionHash, outcomeHash: digest(outcome), identityReviewHash,
    status: identityReviewHash ? 'DECLARED_SUCCESS' : 'RECONCILIATION_REQUIRED',
    lockReleaseAllowed: false, automaticRetryAllowed: false, independentEvidenceVerified: false,
    ...disabled };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}

async function executeCompositeC5Startup(input, options, history) {
  reviewCompositeC5StartupAdmission(input, options, history);
  throw new Error('COMPOSITE_C5_PHYSICAL_STARTUP_DISABLED');
}
module.exports = { reviewCompositeC5StartupAdmission, reviewCompositeC5StartupOutcome, executeCompositeC5Startup };
