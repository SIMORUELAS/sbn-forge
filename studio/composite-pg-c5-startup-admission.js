'use strict';
const crypto = require('node:crypto');
const { reviewCompositeC5Startup } = require('./composite-pg-c5-startup-review');
const { reviewCompositeC5ScopedApproval } = require('./composite-pg-c5-scoped-approval');
const { reviewCompositeC5Identity } = require('./composite-pg-c5-identity-review');
const { reviewCompositeC5InitializationOutcome } = require('./composite-pg-c5-initialization-admission');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { persistReservation } = require('./composite-pg-c5-persistent-ledger');
const { validateWindowsDirectory } = require('./composite-pg-local-environment-review');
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
  const payload = { purpose: 'forge-c5-startup-history-v1', authorizationId: approval.authorizationId,
    approvalReviewHash: approval.reviewHash, initializationReviewHash: prior.reviewHash };
  const key = crypto.createPublicKey(options.signer.publicKey);
  if (typeof options.historySignature !== 'string' ||
      !/^[A-Za-z0-9+/]{86}==$/.test(options.historySignature) ||
      !crypto.verify(null, Buffer.from(JSON.stringify(payload)), key, Buffer.from(options.historySignature, 'base64'))) {
    throw new Error('COMPOSITE_C5_STARTUP_HISTORY_SIGNATURE_INVALID');
  }
  const report = { kind: 'studio.composite.pg.c5.startup-admission', version: 1,
    stateHash: state.reviewHash, initializationReviewHash: prior.reviewHash,
    approvalReviewHash: approval.reviewHash, authorizationId: approval.authorizationId,
    identifierHash: state.identifierHash, descriptor: state.startup, admittedAt: now,
    expiresAt: approval.expiresAt, independentEvidenceVerified: false,
    historyBoundByStartupSignature: true, protectedLedgerVerified: false, ...disabled };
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
    const observed = outcome.identity;
    const expected = input.initialInput.inventory.binaries.find(entry => entry.name === 'postgres.exe');
    const executable = path.win32.join(validateWindowsDirectory(input.initialInput.inventory.binDirectory), 'postgres.exe');
    if (typeof observed.executablePath !== 'string' ||
        observed.executablePath.toLowerCase() !== executable.toLowerCase() ||
        observed.executableSha256 !== expected.sha256 ||
        observed.executableBytes !== expected.bytes ||
        observed.serviceRegistered !== false ||
        !Number.isSafeInteger(observed.processStartedAt) || observed.processStartedAt < admission.admittedAt ||
        !Number.isSafeInteger(observed.observedAt) || observed.observedAt < observed.processStartedAt ||
        observed.observedAt > now || now - observed.observedAt > 60000 ||
        !Array.isArray(observed.listeners) || observed.listeners.length !== 1 ||
        observed.listeners[0].address !== '127.0.0.1' || observed.listeners[0].port !== 55439 ||
        observed.listeners[0].pid !== observed.postmasterPid) {
      throw new Error('COMPOSITE_C5_STARTUP_PROCESS_MISMATCH');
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
async function simulateCompositeC5Startup(input, options, history, scenario) {
  if (!['success', 'failure', 'interruption', 'timeout'].includes(scenario)) {
    throw new Error('COMPOSITE_C5_STARTUP_SCENARIO_INVALID');
  }
  const now = Date.now();
  const admission = reviewCompositeC5StartupAdmission(input, options, history, now);
  const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'forge-c5e-')));
  try {
    const receipt = await persistReservation(directory, { authorizationId: admission.authorizationId,
      operation: 'startup', reservationPlanHash: admission.admissionHash, expiresAt: admission.expiresAt });
    const outcome = { admissionHash: admission.admissionHash, admittedAt: now,
      exitCode: scenario === 'success' ? 0 : 1,
      interrupted: scenario === 'interruption' || scenario === 'timeout' };
    if (scenario === 'success') {
      const id = input.initialization.systemIdentifier;
      outcome.identity = { physicalIdentifier: id, liveIdentifier: id,
        liveDataDirectory: 'C:\\SBN_FORGE_TEST\\data', address: '127.0.0.1', port: 55439,
        windowsAccount: 'SBNForgePgTest', postmasterPid: 123, listenerPid: 123,
        executablePath: path.win32.join(input.initialInput.inventory.binDirectory, 'postgres.exe'),
        executableSha256: input.initialInput.inventory.binaries.find(entry => entry.name === 'postgres.exe').sha256,
        executableBytes: input.initialInput.inventory.binaries.find(entry => entry.name === 'postgres.exe').bytes,
        serviceRegistered: false, processStartedAt: now, observedAt: Date.now(),
        listeners: [{ address: '127.0.0.1', port: 55439, pid: 123 }] };
    }
    const review = reviewCompositeC5StartupOutcome(input, options, history, outcome);
    return Object.freeze({ synthetic: true, scenario, status: review.status,
      admissionHash: admission.admissionHash, receiptHash: receipt.recordHash,
      outcomeReviewHash: review.reviewHash, lockRetained: receipt.lockRetained,
      lockReleaseAllowed: false, automaticRetryAllowed: false, ...disabled });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}
module.exports = { simulateCompositeC5Startup, reviewCompositeC5StartupAdmission, reviewCompositeC5StartupOutcome, executeCompositeC5Startup };
