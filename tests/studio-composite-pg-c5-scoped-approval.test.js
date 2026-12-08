'use strict';
const crypto = require('node:crypto');
const { createCompositeC5OperationScope, reviewCompositeC5ScopedApproval } = require('../studio/composite-pg-c5-scoped-approval');
function fixture(operation = 'prepare', suppliedInput) {
  const input = suppliedInput || { administrativeInventory: { rootDirectory: 'C:\\SBN_FORGE_TEST',
    accountExists: false, accountEnabled: null, dataExists: false, evidenceExists: false,
    directories: ['', 'logs', 'security', 'security\\trust', 'security\\ledger', 'evidence',
      'evidence\\environment', 'evidence\\identity', 'evidence\\provisioning', 'evidence\\certification']
      .map(name => ({ name, exists: false, reparsePoint: false, isDirectory: false })) } };
  const scope = createCompositeC5OperationScope(operation, input);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const now = 100000;
  const signer = { id: 'admin', purpose: scope.purpose, enabled: true, revoked: false,
    validFrom: now - 1000, validUntil: now + 100000,
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }) };
  const approval = { version: 2, purpose: scope.purpose, authorizationId: crypto.randomUUID(),
    operation: scope.operation, stateHash: scope.stateHash, signerId: signer.id, issuedAt: now, expiresAt: now + 60000 };
  return { input, options: { approval, signer, now,
    pinnedFingerprint: crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex'),
    signature: crypto.sign(null, Buffer.from(JSON.stringify(approval)), privateKey).toString('base64') } };
}
test('valid scoped approval does not authorize execution', () => {
  const { input, options } = fixture();
  const report = reviewCompositeC5ScopedApproval('prepare', input, options);
  expect(report.signatureVerified).toBe(true);
  expect(report.resourceCreationAuthorized).toBe(false);
  expect(report.independentTrustAnchorVerified).toBe(false);
});
test.each(['operation', 'stateHash', 'purpose'])('rejects altered scope %s', field => {
  const { input, options } = fixture();
  options.approval[field] = 'changed';
  expect(() => reviewCompositeC5ScopedApproval('prepare', input, options)).toThrow('COMPOSITE_C5_SCOPED_APPROVAL_INVALID');
});
test('rejects changed administrative state', () => {
  const { input, options } = fixture();
  input.administrativeInventory.dataExists = true;
  expect(() => reviewCompositeC5ScopedApproval('prepare', input, options)).toThrow('COMPOSITE_C5_SCOPE_BLOCKED');
});
test('rejects expired approval', () => {
  const { input, options } = fixture();
  options.now = options.approval.expiresAt;
  expect(() => reviewCompositeC5ScopedApproval('prepare', input, options)).toThrow('COMPOSITE_C5_SCOPED_APPROVAL_INVALID');
});
test('rejects substituted pin', () => {
  const { input, options } = fixture();
  options.pinnedFingerprint = 'a'.repeat(64);
  expect(() => reviewCompositeC5ScopedApproval('prepare', input, options)).toThrow('COMPOSITE_C5_SCOPED_SIGNATURE_INVALID');
});
test('rejects unsupported operation', () => {
  expect(() => createCompositeC5OperationScope('provision', {})).toThrow('COMPOSITE_C5_SCOPE_UNSUPPORTED');
});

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
function startup() {
  const initialInput = ready();
  const scope = createCompositeC5OperationScope('initialize', initialInput);
  return { initialInput, initialization: { planHash: scope.stateHash, exitCode: 0,
    dataDirectoryCreated: true, systemIdentifier: '123456789' },
  observation: { dataExists: true, reparsePoint: false, portInUse: false, postmasterPresent: false,
    pgVersion: '15', clusterState: 'shut down', dataDirectory: 'C:\\SBN_FORGE_TEST\\data', systemIdentifier: '123456789' } };
}
test.each(['initialize', 'startup'])('valid %s scope remains disabled', operation => {
  const { input, options } = fixture(operation, operation === 'initialize' ? ready() : startup());
  const report = reviewCompositeC5ScopedApproval(operation, input, options);
  expect(report.signatureVerified).toBe(true);
  expect(report.startupAuthorized).toBe(false);
  expect(report.clusterInitializationAuthorized).toBe(false);
});
test('initialization rejects occupied port', () => {
  const input = ready();
  input.portObservation.inUse = true;
  expect(() => createCompositeC5OperationScope('initialize', input)).toThrow('COMPOSITE_C5_SCOPE_BLOCKED');
});
test('startup rejects changed cluster identity', () => {
  const { input, options } = fixture('startup', startup());
  input.initialization.systemIdentifier = '123456790';
  input.observation.systemIdentifier = '123456790';
  expect(() => reviewCompositeC5ScopedApproval('startup', input, options)).toThrow('COMPOSITE_C5_SCOPED_APPROVAL_INVALID');
});
test('physical ledger rejects even valid scoped approval', async () => {
  const { reserveCompositeC5Physical } = require('../studio/composite-pg-c5-persistent-ledger');
  const { input, options } = fixture('initialize', ready());
  await expect(reserveCompositeC5Physical('initialize', input, options)).rejects.toThrow('COMPOSITE_C5_PHYSICAL_LEDGER_DISABLED');
});
