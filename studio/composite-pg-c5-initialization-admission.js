'use strict';
const crypto = require('node:crypto');
const { createCompositeC5OperationPlan } = require('./composite-pg-c5-operation-plan');
const { reviewCompositeC5ScopedApproval } = require('./composite-pg-c5-scoped-approval');
const { validateSystemIdentifier } = require('./composite-pg-instance-identity');
const { validateWindowsDirectory } = require('./composite-pg-local-environment-review');
const { persistReservation } = require('./composite-pg-c5-persistent-ledger');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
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
    admittedAt: now, expiresAt: approval.expiresAt, declaredTransitionMatched: true,
    independentEvidenceVerified: false, protectedLedgerVerified: false,
    blockers: Object.freeze([...plan.blockers, 'INDEPENDENT_TRANSITION_EVIDENCE_REQUIRED',
      'PROTECTED_RESERVATION_REQUIRED', 'PHYSICAL_EXECUTOR_DISABLED']), ...disabled };
  return Object.freeze({ ...report, admissionHash: digest(report) });
}

function reviewCompositeC5InitializationOutcome(input, options, transition, outcome, now = Date.now()) {
  if (!outcome || !Number.isSafeInteger(outcome.admittedAt) ||
      !Number.isSafeInteger(now) || outcome.admittedAt > now) {
    throw new Error('COMPOSITE_C5_INITIALIZATION_OUTCOME_INVALID');
  }
  // Historical reconstruction is for reconciliation only, never execution.
  const admission = reviewCompositeC5Initialization(input, options, transition, outcome.admittedAt);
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
    historicalReview: true, outcomeHash: digest(outcome),
    status: success ? 'DECLARED_SUCCESS' : 'RECONCILIATION_REQUIRED', identifierHash,
    lockReleaseAllowed: false, automaticRetryAllowed: false, independentEvidenceVerified: false,
    freshInitializationVerified: false, ...disabled };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}

async function executeCompositeC5Initialization(input, options, transition) {
  reviewCompositeC5Initialization(input, options, transition);
  throw new Error('COMPOSITE_C5_PHYSICAL_EXECUTOR_DISABLED');
}
// Private temporary ledger only; no physical execution or caller-selected path.
async function rehearseCompositeC5Initialization(input, options, transition, outcome) {
  const now = Date.now();
  const admission = reviewCompositeC5Initialization(input, options, transition, now);
  const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'forge-c5d-')));
  try {
    const receipt = await persistReservation(directory, { authorizationId: admission.authorizationId,
      operation: 'initialize', reservationPlanHash: admission.admissionHash, expiresAt: admission.expiresAt });
    const review = reviewCompositeC5InitializationOutcome(input, options, transition,
      { ...outcome, admissionHash: admission.admissionHash, admittedAt: now }, Date.now());
    return Object.freeze({ synthetic: true, admissionHash: admission.admissionHash,
      receiptHash: receipt.recordHash, outcomeReviewHash: review.reviewHash,
      status: review.status, lockRetained: receipt.lockRetained, ...disabled });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}
// Closed synthetic adapter: no callbacks, subprocesses, credentials or arbitrary commands.
async function simulateCompositeC5Initialization(input, options, transition, scenario) {
  const outcomes = {
    success: { exitCode: 0, interrupted: false, pgVersion: '15', clusterState: 'shut down',
      dataDirectoryCreated: true, postmasterPresent: false, systemIdentifier: '123456789' },
    failure: { exitCode: 1, interrupted: false },
    interruption: { exitCode: 1, interrupted: true }
  };
  if (typeof scenario !== 'string' || !Object.hasOwn(outcomes, scenario)) {
    throw new Error('COMPOSITE_C5_SIMULATION_SCENARIO_INVALID');
  }
  return rehearseCompositeC5Initialization(input, options, transition, outcomes[scenario]);
}
module.exports = { simulateCompositeC5Initialization, rehearseCompositeC5Initialization, reviewCompositeC5Initialization, reviewCompositeC5InitializationOutcome, executeCompositeC5Initialization };
