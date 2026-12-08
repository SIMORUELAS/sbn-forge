'use strict';
const crypto = require('node:crypto');
const { createCompositeC5OperationPlan } = require('./composite-pg-c5-operation-plan');
const { reviewCompositeC5ScopedApproval } = require('./composite-pg-c5-scoped-approval');
const { validateSystemIdentifier } = require('./composite-pg-instance-identity');
const { validateWindowsDirectory } = require('./composite-pg-local-environment-review');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const disabled = Object.freeze({ executable: false, clusterInitializationAuthorized: false,
  startupAuthorized: false, provisioningAuthorized: false, fixtureExecutionAuthorized: false,
  installationAuthorized: false, publicationAuthorized: false, certified: false });

function reviewCompositeC5Initialization(input, options, transition, now = Date.now()) {
  const plan = createCompositeC5OperationPlan(input);
  const approval = reviewCompositeC5ScopedApproval('initialize', input, { ...options, now });
  if (!transition || transition.authorizationId !== approval.authorizationId ||
      transition.approvalReviewHash !== approval.reviewHash ||
      transition.planHash !== plan.planHash ||
      !Number.isSafeInteger(transition.observedAt) || transition.observedAt < approval.issuedAt ||
      transition.observedAt > now || now - transition.observedAt > 60000 ||
      validateWindowsDirectory(transition.dataDirectory).toLowerCase() !== 'c:\\sbn_forge_test\\data' ||
      transition.createdByAdministrator !== true || transition.empty !== true ||
      transition.reparsePoint !== false || transition.portInUse !== false ||
      transition.windowsAccount !== plan.requiredWindowsAccount || transition.accountEnabled !== true ||
      transition.runnerRootMutationObserved !== false || transition.runnerLedgerMutationObserved !== false ||
      transition.runnerDataWriteObserved !== true) {
    throw new Error('COMPOSITE_C5_INITIALIZATION_TRANSITION_INVALID');
  }
  const report = { kind: 'studio.composite.pg.c5.initialization-admission', version: 1,
    planHash: plan.planHash, approvalReviewHash: approval.reviewHash,
    authorizationId: approval.authorizationId, transitionHash: digest(transition),
    descriptor: plan.initialization, identityDescriptor: plan.physicalIdentity,
    expiresAt: approval.expiresAt, declaredTransitionMatched: true,
    independentEvidenceVerified: false, protectedLedgerVerified: false,
    blockers: Object.freeze([...plan.blockers, 'INDEPENDENT_TRANSITION_EVIDENCE_REQUIRED',
      'PROTECTED_RESERVATION_REQUIRED', 'PHYSICAL_EXECUTOR_DISABLED']), ...disabled };
  return Object.freeze({ ...report, admissionHash: digest(report) });
}

function reviewCompositeC5InitializationOutcome(input, options, transition, outcome, now = Date.now()) {
  const admission = reviewCompositeC5Initialization(input, options, transition, now);
  if (!outcome || outcome.admissionHash !== admission.admissionHash ||
      !Number.isSafeInteger(outcome.exitCode) || typeof outcome.interrupted !== 'boolean') {
    throw new Error('COMPOSITE_C5_INITIALIZATION_OUTCOME_INVALID');
  }
  const success = outcome.exitCode === 0 && !outcome.interrupted &&
    outcome.pgVersion === '15' && outcome.clusterState === 'shut down' &&
    outcome.dataDirectoryCreated === true && outcome.postmasterPresent === false;
  const identifierHash = success ? crypto.createHash('sha256').update(validateSystemIdentifier(outcome.systemIdentifier)).digest('hex') : null;
  const report = { kind: 'studio.composite.pg.c5.initialization-outcome', version: 1,
    admissionHash: admission.admissionHash, planHash: admission.planHash,
    status: success ? 'DECLARED_SUCCESS' : 'RECONCILIATION_REQUIRED', identifierHash,
    lockReleaseAllowed: false, automaticRetryAllowed: false, independentEvidenceVerified: false,
    freshInitializationVerified: false, ...disabled };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}

async function executeCompositeC5Initialization(input, options, transition) {
  reviewCompositeC5Initialization(input, options, transition);
  throw new Error('COMPOSITE_C5_PHYSICAL_EXECUTOR_DISABLED');
}
module.exports = { reviewCompositeC5Initialization, reviewCompositeC5InitializationOutcome, executeCompositeC5Initialization };
