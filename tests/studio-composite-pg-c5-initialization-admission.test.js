'use strict';
const crypto = require('node:crypto');
const { createCompositeC5OperationScope, reviewCompositeC5ScopedApproval } = require('../studio/composite-pg-c5-scoped-approval');
const { reviewCompositeC5Initialization, reviewCompositeC5InitializationOutcome, executeCompositeC5Initialization, rehearseCompositeC5Initialization, simulateCompositeC5Initialization } = require('../studio/composite-pg-c5-initialization-admission');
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
  return { input, options: { approval, signer, now,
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
test('declared transition binds fixed descriptor without granting execution', () => {
  const { input, options, transition } = setup();
  const report = reviewCompositeC5Initialization(input, options, transition, options.now);
  expect(report.descriptor.args).toContain('--pwprompt');
  expect(report.descriptor.shell).toBe(false);
  expect(report.clusterInitializationAuthorized).toBe(false);
});
test.each([['empty', false], ['reparsePoint', true], ['portInUse', true],
  ['accountEnabled', false], ['runnerRootMutationObserved', true], ['runnerLedgerMutationObserved', true],
  ['runnerDataWriteObserved', false], ['authorizationId', 'wrong'], ['observedAt', 0]])('rejects unsafe transition %s', (field, value) => {
  const { input, options, transition } = setup();
  transition[field] = value;
  expect(() => reviewCompositeC5Initialization(input, options, transition, options.now)).toThrow('COMPOSITE_C5_INITIALIZATION_TRANSITION_INVALID');
});
test.each([true, false])('outcome interruption=%s never releases lock', interrupted => {
  const { input, options, transition } = setup();
  const admission = reviewCompositeC5Initialization(input, options, transition, options.now);
  const outcome = { admittedAt: options.now, admissionHash: admission.admissionHash, exitCode: 0, interrupted,
    pgVersion: '15', clusterState: 'shut down', dataDirectoryCreated: true, postmasterPresent: false,
    systemIdentifier: '123456789' };
  const report = reviewCompositeC5InitializationOutcome(input, options, transition, outcome, options.now);
  expect(report.status).toBe(interrupted ? 'RECONCILIATION_REQUIRED' : 'DECLARED_SUCCESS');
  expect(report.lockReleaseAllowed).toBe(false);
  expect(report.startupAuthorized).toBe(false);
});
test('physical entry rejects expired synthetic approval', async () => {
  const { input, options, transition } = setup();
  await expect(executeCompositeC5Initialization(input, options, transition)).rejects.toThrow('COMPOSITE_C5_SCOPED_APPROVAL_INVALID');
});

test('historical outcome can be reconciled after expiry without authorization', () => {
  const { input, options, transition } = setup();
  const admission = reviewCompositeC5Initialization(input, options, transition, options.now);
  const result = reviewCompositeC5InitializationOutcome(input, options, transition,
    { admittedAt: options.now, admissionHash: admission.admissionHash, exitCode: 1, interrupted: true },
    options.approval.expiresAt + 1000);
  expect(result.status).toBe('RECONCILIATION_REQUIRED');
  expect(result.lockReleaseAllowed).toBe(false);
});
test('rejects changed historical admission timestamp', () => {
  const { input, options, transition } = setup();
  const admission = reviewCompositeC5Initialization(input, options, transition, options.now);
  expect(() => reviewCompositeC5InitializationOutcome(input, options, transition,
    { admittedAt: options.now + 1, admissionHash: admission.admissionHash, exitCode: 1, interrupted: true },
    options.now + 2)).toThrow('COMPOSITE_C5_INITIALIZATION_OUTCOME_INVALID');
});
test('valid current physical request remains disabled', async () => {
  const { input, options, transition } = setup(Date.now());
  await expect(executeCompositeC5Initialization(input, options, transition)).rejects.toThrow('COMPOSITE_C5_PHYSICAL_EXECUTOR_DISABLED');
});
test('synthetic reservation and outcome retain lock and deny execution', async () => {
  const { input, options, transition } = setup(Date.now());
  const result = await rehearseCompositeC5Initialization(input, options, transition, { exitCode: 1, interrupted: true });
  expect(result.synthetic).toBe(true);
  expect(result.lockRetained).toBe(true);
  expect(result.status).toBe('RECONCILIATION_REQUIRED');
  expect(result.clusterInitializationAuthorized).toBe(false);
});

test.each([['success', 'DECLARED_SUCCESS'], ['failure', 'RECONCILIATION_REQUIRED'],
  ['interruption', 'RECONCILIATION_REQUIRED']])('closed simulation %s', async (scenario, status) => {
  const { input, options, transition } = setup(Date.now());
  const report = await simulateCompositeC5Initialization(input, options, transition, scenario);
  expect(report.status).toBe(status);
  expect(report.lockRetained).toBe(true);
  expect(report.executable).toBe(false);
  expect(report.startupAuthorized).toBe(false);
  expect(report.receiptHash).toMatch(/^[a-f0-9]{64}$/);
});
test.each(['constructor', 'unknown', { command: 'initdb.exe' }])('rejects unsupported scenario %p', async scenario => {
  const { input, options, transition } = setup(Date.now());
  await expect(simulateCompositeC5Initialization(input, options, transition, scenario)).rejects.toThrow('COMPOSITE_C5_SIMULATION_SCENARIO_INVALID');
});
