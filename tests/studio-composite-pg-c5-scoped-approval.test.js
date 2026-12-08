'use strict';
const crypto = require('node:crypto');
const { createCompositeC5OperationScope, reviewCompositeC5ScopedApproval } = require('../studio/composite-pg-c5-scoped-approval');
function fixture() {
  const input = { administrativeInventory: { rootDirectory: 'C:\\SBN_FORGE_TEST',
    accountExists: false, accountEnabled: null, dataExists: false, evidenceExists: false,
    directories: ['', 'logs', 'security', 'security\\trust', 'security\\ledger', 'evidence',
      'evidence\\environment', 'evidence\\identity', 'evidence\\provisioning', 'evidence\\certification']
      .map(name => ({ name, exists: false, reparsePoint: false, isDirectory: false })) } };
  const scope = createCompositeC5OperationScope('prepare', input);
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
