'use strict';
const crypto = require('node:crypto');
const { createCompositeC5OperationScope, reviewCompositeC5ScopedApproval } = require('../studio/composite-pg-c5-scoped-approval');
const { reviewCompositeC5Initialization, reviewCompositeC5InitializationOutcome } = require('../studio/composite-pg-c5-initialization-admission');
const { reviewCompositeC5StartupAdmission, reviewCompositeC5StartupOutcome, executeCompositeC5Startup, simulateCompositeC5Startup } = require('../studio/composite-pg-c5-startup-admission');
function fixture(operation = 'prepare', suppliedInput, now = 100000) {
  const input = suppliedInput || { administrativeInventory: { rootDirectory: 'C:\\SBN_FORGE_TEST',
    accountExists: false, accountEnabled: null, dataExists: false, evidenceExists: false,
    directories: ['', 'logs', 'security', 'security\\trust', 'security\\ledger', 'evidence',
      'evidence\\environment', 'evidence\\identity', 'evidence\\provisioning', 'evidence\\certification']
      .map(name => ({ name, exists: false, reparsePoint: false, isDirectory: false })) } };
  const scope = createCompositeC5OperationScope(operation, input);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const signer = { id: 'admin', purpose: scope.purpose, enabled: true, revoked: false,
    validFrom: now - 1000, validUntil: now + 100000,
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }) };
  const approval = { version: 2, purpose: scope.purpose, authorizationId: crypto.randomUUID(),
    operation: scope.operation, stateHash: scope.stateHash, signerId: signer.id, issuedAt: now, expiresAt: now + 60000 };
  return { input, privateKey, options: { approval, signer, now,
    pinnedFingerprint: crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex'),
    signature: crypto.sign(null, Buffer.from(JSON.stringify(approval)), privateKey).toString('base64') } };
}
function ready() {
  const input = fixture().input;
  const binaries = ['postgres.exe', 'initdb.exe', 'pg_ctl.exe', 'pg_controldata.exe', 'psql.exe', 'pg_isready.exe']
    .map(name => ({ name, bytes: 100, sha256: 'a'.repeat(64) }));
  const binDirectory = 'C:\\PostgreSQL\\15\\bin';
  input.inventory = { binDirectory, binaries };
  input.reference = { binDirectory, binaries, release: '15.1', packageSha256: 'b'.repeat(64) };
  input.portObservation = { address: '127.0.0.1', port: 55439, inUse: false };
  Object.assign(input.administrativeInventory, { accountExists: true, accountEnabled: false, evidenceExists: true });
  input.administrativeInventory.directories.forEach(entry => { entry.exists = true; entry.isDirectory = true; });
  return input;
}

function setup(now = 100000) {
  const { input, options } = fixture('initialize', ready(), now);
  const approval = reviewCompositeC5ScopedApproval('initialize', input, options);
  const transition = { authorizationId: approval.authorizationId, approvalReviewHash: approval.reviewHash,
    planHash: approval.stateHash, observedAt: options.now, dataDirectory: 'C:\\SBN_FORGE_TEST\\data',
    createdByAdministrator: true, empty: true, reparsePoint: false, portInUse: false,
    windowsAccount: 'SBNForgePgTest', accountEnabled: true, runnerRootMutationObserved: false,
    runnerLedgerMutationObserved: false, runnerDataWriteObserved: true };
  return { input, options, transition };
}

function startupSetup(now = 100000) {
  const initial = setup(now);
  const admission = reviewCompositeC5Initialization(initial.input, initial.options, initial.transition, now);
  const initialization = { planHash: admission.planHash, exitCode: 0, dataDirectoryCreated: true, systemIdentifier: '123456789' };
  const history = { options: initial.options, transition: initial.transition,
    outcome: { ...initialization, admittedAt: now, admissionHash: admission.admissionHash,
      interrupted: false, pgVersion: '15', clusterState: 'shut down', postmasterPresent: false } };
  const input = { initialInput: initial.input, initialization,
    observation: { dataExists: true, reparsePoint: false, portInUse: false, postmasterPresent: false,
      pgVersion: '15', clusterState: 'shut down', dataDirectory: 'C:\\SBN_FORGE_TEST\\data', systemIdentifier: '123456789' } };
  const result = fixture('startup', input, now);
  const approval = reviewCompositeC5ScopedApproval('startup', input, result.options);
  const prior = reviewCompositeC5InitializationOutcome(initial.input, history.options, history.transition, history.outcome, now);
  const payload = { purpose: 'forge-c5-startup-history-v1', authorizationId: approval.authorizationId,
    approvalReviewHash: approval.reviewHash, initializationReviewHash: prior.reviewHash };
  result.options.historySignature = crypto.sign(null, Buffer.from(JSON.stringify(payload)), result.privateKey).toString('base64');
  return { input, options: result.options, history };
}
test('startup admission links historical initialization without granting execution', () => {
  const { input, options, history } = startupSetup();
  const report = reviewCompositeC5StartupAdmission(input, options, history, options.now);
  expect(report.descriptor.shell).toBe(false);
  expect(report.startupAuthorized).toBe(false);
});
test('rejects failed initialization history', () => {
  const { input, options, history } = startupSetup();
  history.outcome.exitCode = 1;
  expect(() => reviewCompositeC5StartupAdmission(input, options, history, options.now)).toThrow('COMPOSITE_C5_STARTUP_HISTORY_MISMATCH');
});
test('rejects unrelated cluster history', () => {
  const { input, options, history } = startupSetup();
  history.outcome.systemIdentifier = '123456790';
  expect(() => reviewCompositeC5StartupAdmission(input, options, history, options.now)).toThrow('COMPOSITE_C5_STARTUP_HISTORY_MISMATCH');
});
test.each([true, false])('startup interruption=%s retains reconciliation requirement', interrupted => {
  const { input, options, history } = startupSetup();
  const admission = reviewCompositeC5StartupAdmission(input, options, history, options.now);
  const result = reviewCompositeC5StartupOutcome(input, options, history,
    { admissionHash: admission.admissionHash, admittedAt: options.now, exitCode: 1, interrupted },
    options.approval.expiresAt + 1);
  expect(result.status).toBe('RECONCILIATION_REQUIRED');
  expect(result.lockReleaseAllowed).toBe(false);
});
test('physical startup remains disabled', async () => {
  const { input, options, history } = startupSetup(Date.now());
  await expect(executeCompositeC5Startup(input, options, history)).rejects.toThrow('COMPOSITE_C5_PHYSICAL_STARTUP_DISABLED');
});

test('rejects substituted history with unchanged cluster identity', () => {
  const { input, options, history } = startupSetup();
  history.outcome.extra = 'changed';
  expect(() => reviewCompositeC5StartupAdmission(input, options, history, options.now)).toThrow('COMPOSITE_C5_STARTUP_HISTORY_SIGNATURE_INVALID');
});
test('rejects missing history signature', () => {
  const { input, options, history } = startupSetup();
  delete options.historySignature;
  expect(() => reviewCompositeC5StartupAdmission(input, options, history, options.now)).toThrow('COMPOSITE_C5_STARTUP_HISTORY_SIGNATURE_INVALID');
});
test.each(['success', 'failure', 'interruption', 'timeout'])('synthetic startup %s retains reservation', async scenario => {
  const { input, options, history } = startupSetup(Date.now());
  const result = await simulateCompositeC5Startup(input, options, history, scenario);
  expect(result.status).toBe(scenario === 'success' ? 'DECLARED_SUCCESS' : 'RECONCILIATION_REQUIRED');
  expect(result.lockRetained).toBe(true);
  expect(result.startupAuthorized).toBe(false);
  expect(result.automaticRetryAllowed).toBe(false);
});
test('rejects arbitrary startup scenario', async () => {
  const { input, options, history } = startupSetup(Date.now());
  await expect(simulateCompositeC5Startup(input, options, history, 'restart')).rejects.toThrow('COMPOSITE_C5_STARTUP_SCENARIO_INVALID');
});

function successfulOutcome(input, options, history) {
  const admission = reviewCompositeC5StartupAdmission(input, options, history, options.now);
  return { admissionHash: admission.admissionHash, admittedAt: options.now, exitCode: 0, interrupted: false,
    identity: { physicalIdentifier: '123456789', liveIdentifier: '123456789',
      liveDataDirectory: 'C:\\SBN_FORGE_TEST\\data', address: '127.0.0.1', port: 55439,
      windowsAccount: 'SBNForgePgTest', postmasterPid: 123, listenerPid: 123,
      executablePath: 'C:\\PostgreSQL\\15\\bin\\postgres.exe', executableSha256: 'a'.repeat(64),
      executableBytes: 100, serviceRegistered: false, processStartedAt: options.now, observedAt: options.now,
      listeners: [{ address: '127.0.0.1', port: 55439, pid: 123 }] } };
}
test('matching process evidence remains declarative', () => {
  const { input, options, history } = startupSetup();
  const report = reviewCompositeC5StartupOutcome(input, options, history, successfulOutcome(input, options, history), options.now);
  expect(report.status).toBe('DECLARED_SUCCESS');
  expect(report.independentEvidenceVerified).toBe(false);
});
test.each([['executablePath', 'C:\\Other\\postgres.exe'], ['executableSha256', 'b'.repeat(64)],
  ['executableBytes', 101], ['serviceRegistered', true], ['processStartedAt', 1],
  ['observedAt', 99999], ['listeners', [{ address: '0.0.0.0', port: 55439, pid: 123 }]],
  ['listeners', [{ address: '127.0.0.1', port: 55439, pid: 124 }]],
  ['listeners', []]])('rejects process mismatch %s', (field, value) => {
  const { input, options, history } = startupSetup();
  const outcome = successfulOutcome(input, options, history);
  outcome.identity[field] = value;
  expect(() => reviewCompositeC5StartupOutcome(input, options, history, outcome, options.now)).toThrow('COMPOSITE_C5_STARTUP_PROCESS_MISMATCH');
});
test('rejects different physical and live cluster from approved history', () => {
  const { input, options, history } = startupSetup();
  const outcome = successfulOutcome(input, options, history);
  outcome.identity.physicalIdentifier = '123456790';
  outcome.identity.liveIdentifier = '123456790';
  expect(() => reviewCompositeC5StartupOutcome(input, options, history, outcome, options.now)).toThrow('COMPOSITE_C5_STARTUP_IDENTITY_MISMATCH');
});
