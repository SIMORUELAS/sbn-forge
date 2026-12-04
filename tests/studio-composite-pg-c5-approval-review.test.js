'use strict';

const crypto = require('node:crypto');
const { createCompositeC5OperationPlan } = require('../studio/composite-pg-c5-operation-plan');
const { reviewCompositeC5Approval } = require('../studio/composite-pg-c5-approval-review');

function fixture() {
  const binaries = ['postgres.exe', 'initdb.exe', 'pg_ctl.exe', 'pg_controldata.exe', 'psql.exe', 'pg_isready.exe']
    .map(name => ({ name, bytes: 100, sha256: 'a'.repeat(64) }));
  const binDirectory = 'C:\\PostgreSQL\\15\\bin';
  const input = {
    inventory: { binDirectory, binaries },
    reference: { binDirectory, binaries, release: '15.1', packageSha256: 'b'.repeat(64) },
    administrativeInventory: {
      rootDirectory: 'C:\\SBN_FORGE_TEST', accountExists: false, accountEnabled: null,
      dataExists: false, evidenceExists: false,
      directories: ['', 'logs', 'security', 'security\\trust', 'security\\ledger', 'evidence',
        'evidence\\environment', 'evidence\\identity', 'evidence\\provisioning', 'evidence\\certification']
        .map(name => ({ name, exists: false, reparsePoint: false, isDirectory: false }))
    },
    portObservation: { address: '127.0.0.1', port: 55439, inUse: false }
  };
  const now = 1000000;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const signer = {
    id: 'admin', purpose: 'composite-pg-c5', enabled: true, revoked: false,
    validFrom: now - 1000, validUntil: now + 1000000,
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
    fingerprint: crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex')
  };
  const approval = {
    version: 1, authorizationId: crypto.randomUUID(), planHash: createCompositeC5OperationPlan(input).planHash,
    operation: 'initialize', signerId: signer.id, issuedAt: now, expiresAt: now + 60000
  };
  const signature = crypto.sign(null, Buffer.from(JSON.stringify(approval)), privateKey).toString('base64');
  return { input, options: { approval, signature, signer, now } };
}

test('valid signature does not establish independent trust or execution rights', () => {
  const { input, options } = fixture();
  const result = reviewCompositeC5Approval(input, options);
  expect(result.signatureVerified).toBe(true);
  expect(result.independentTrustAnchorVerified).toBe(false);
  expect(result.clusterInitializationAuthorized).toBe(false);
  expect(result.startupAuthorized).toBe(false);
  expect(result.replayProtectionVerified).toBe(false);
});

test('rejects operation substitution', () => {
  const { input, options } = fixture();
  options.approval.operation = 'startup';
  expect(() => reviewCompositeC5Approval(input, options)).toThrow('COMPOSITE_C5_SIGNATURE_INVALID');
});

test('rejects expired approval', () => {
  const { input, options } = fixture();
  options.now = options.approval.expiresAt;
  expect(() => reviewCompositeC5Approval(input, options)).toThrow('COMPOSITE_C5_APPROVAL_INVALID');
});

test('rejects revoked signer', () => {
  const { input, options } = fixture();
  options.signer.revoked = true;
  expect(() => reviewCompositeC5Approval(input, options)).toThrow('COMPOSITE_C5_APPROVAL_INVALID');
});

test('rejects changed plan', () => {
  const { input, options } = fixture();
  input.portObservation.inUse = true;
  expect(() => reviewCompositeC5Approval(input, options)).toThrow('COMPOSITE_C5_APPROVAL_INVALID');
});
