'use strict';
const crypto = require('node:crypto');
const { createCompositeC5OperationScope, reviewCompositeC5ScopedApproval } = require('../studio/composite-pg-c5-scoped-approval');
const { reviewCompositeC5Initialization, reviewCompositeC5InitializationOutcome } = require('../studio/composite-pg-c5-initialization-admission');
const { reviewCompositeC5StartupAdmission } = require('../studio/composite-pg-c5-startup-admission');
const { reviewCompositeC6Identity } = require('../studio/composite-pg-c6-identity-review');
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

function context() {
  const { input, options, history } = startupSetup();
  const outcome = successfulOutcome(input, options, history);
  const observation = { observedAt: options.now, systemIdentifier: '123456789',
    dataDirectory: outcome.identity.liveDataDirectory, address: '127.0.0.1', port: 55439,
    postmasterPid: 123, processStartedAt: options.now, windowsAccount: 'SBNForgePgTest',
    executableSha256: 'a'.repeat(64), serverVersionNum: 150001,
    sessionUser: 'sbn_forge_admin', currentUser: 'sbn_forge_admin', inRecovery: false };
  return { input, options, history, outcome, observation };
}
test('matching historical and current declared identity never authorizes provisioning', () => {
  const c = context();
  const report = reviewCompositeC6Identity(c.input, c.options, c.history, c.outcome, c.observation, c.options.now);
  expect(report.declaredIdentityMatched).toBe(true);
  expect(report.provisioningAuthorized).toBe(false);
  expect(report.certified).toBe(false);
});
test.each([['systemIdentifier','123456790'], ['port',5432], ['address','0.0.0.0'],
  ['postmasterPid',124], ['processStartedAt',99999], ['windowsAccount','Other'],
  ['executableSha256','b'.repeat(64)], ['serverVersionNum',160000],
  ['sessionUser','postgres'], ['currentUser','postgres'], ['inRecovery',true],
  ['dataDirectory','C:\\Other'], ['observedAt',100001]])('rejects substituted identity %s', (field,value) => {
  const c = context();
  c.observation[field] = value;
  expect(() => reviewCompositeC6Identity(c.input, c.options, c.history, c.outcome, c.observation, c.options.now)).toThrow('COMPOSITE_C6_IDENTITY_MISMATCH');
});
test('rejects stale current observation', () => {
  const c = context();
  expect(() => reviewCompositeC6Identity(c.input, c.options, c.history, c.outcome, c.observation, c.options.now + 60001)).toThrow('COMPOSITE_C6_IDENTITY_MISMATCH');
});

const { createCompositeC6SqlContract, reviewCompositeC6Attestation, admitCompositeC6Provisioning } = require('../studio/composite-pg-c6-attestation');
function attestation() {
  const c = context();
  const now = c.options.now;
  const identity = reviewCompositeC6Identity(c.input, c.options, c.history, c.outcome, c.observation, now);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const fingerprint = crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex');
  const evidence = { version: 1, purpose: 'forge-c6-identity-v1', identityReviewHash: identity.reviewHash,
    signerId: 'admin', issuedAt: now, expiresAt: now + 30000 };
  const signer = { id: 'admin', purpose: evidence.purpose, enabled: true, revoked: false,
    validFrom: now - 1000, validUntil: now + 60000, fingerprint,
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }) };
  return { c, options: { evidence, signature: crypto.sign(null, Buffer.from(JSON.stringify(evidence)), privateKey).toString('base64'),
    trustPolicy: { version: 1, signers: [signer] }, pinnedFingerprint: fingerprint, now } };
}
test('SQL contract is fixed and non executable', () => {
  const contract = createCompositeC6SqlContract();
  expect(contract.text).toContain('pg_catalog.pg_control_system()');
  expect(contract.values).toEqual([]);
  expect(contract.executable).toBe(false);
});
test('valid attestation remains non authorizing', () => {
  const { c, options } = attestation();
  const report = reviewCompositeC6Attestation(c, options);
  expect(report.signatureVerified).toBe(true);
  expect(report.certified).toBe(false);
});
test.each(['revoked','disabled','duplicate'])('rejects signer policy %s', mode => {
  const { c, options } = attestation();
  const signer = options.trustPolicy.signers[0];
  if (mode === 'revoked') { signer.revoked = true; }
  if (mode === 'disabled') { signer.enabled = false; }
  if (mode === 'duplicate') { options.trustPolicy.signers.push(signer); }
  expect(() => reviewCompositeC6Attestation(c, options)).toThrow('COMPOSITE_C6_SIGNER_UNTRUSTED');
});
test('rejects expired attestation', () => {
  const { c, options } = attestation();
  options.now = options.evidence.expiresAt;
  expect(() => reviewCompositeC6Attestation(c, options)).toThrow('COMPOSITE_C6_ATTESTATION_INVALID');
});
test('rejects substituted fingerprint', () => {
  const { c, options } = attestation();
  options.pinnedFingerprint = 'a'.repeat(64);
  expect(() => reviewCompositeC6Attestation(c, options)).toThrow('COMPOSITE_C6_SIGNATURE_INVALID');
});
test('rejects changed signed expiry', () => {
  const { c, options } = attestation();
  options.evidence.expiresAt += 1;
  expect(() => reviewCompositeC6Attestation(c, options)).toThrow('COMPOSITE_C6_SIGNATURE_INVALID');
});
test('rejects substituted observation', () => {
  const { c, options } = attestation();
  c.observation.extra = 'changed';
  expect(() => reviewCompositeC6Attestation(c, options)).toThrow('COMPOSITE_C6_ATTESTATION_INVALID');
});
test('physical provisioning remains blocked', async () => {
  const { c, options } = attestation();
  await expect(admitCompositeC6Provisioning(c, options)).rejects.toThrow('COMPOSITE_C6_PHYSICAL_PROVISIONING_DISABLED');
});

const { reviewCompositeC6NativeEvidence } = require('../studio/composite-pg-c6-native-review');
function nativeFixture(c) {
  return { kind: 'studio.composite.pg.c6.native-observation', version: 1,
    observedAt: c.observation.observedAt, processStartedAt: c.observation.processStartedAt,
    postmasterPid: 123, windowsAccount: 'SBNForgePgTest', accountSid: 'S-1-5-21-1-2-3-1001',
    executablePath: c.outcome.identity.executablePath, executableSha256: 'a'.repeat(64),
    executableBytes: 100, address: '127.0.0.1', port: 55439, directServiceAssociationObserved: false };
}
test('matching native declaration does not establish independent trust', () => {
  const { c, options } = attestation();
  const report = reviewCompositeC6NativeEvidence(c, options, nativeFixture(c));
  expect(report.declaredNativeMatched).toBe(true);
  expect(report.nativeEvidenceSigned).toBe(false);
  expect(report.provisioningAuthorized).toBe(false);
});
test.each([['postmasterPid',124], ['accountSid','S-1-5-18'], ['executableBytes',101],
  ['directServiceAssociationObserved',true], ['observedAt',99999], ['port',5432]])('rejects native mismatch %s', (field,value) => {
  const { c, options } = attestation();
  const native = nativeFixture(c);
  native[field] = value;
  expect(() => reviewCompositeC6NativeEvidence(c, options, native)).toThrow('COMPOSITE_C6_NATIVE_EVIDENCE_MISMATCH');
});
