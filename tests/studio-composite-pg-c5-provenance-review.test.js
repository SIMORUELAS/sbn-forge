'use strict';

const crypto = require('node:crypto');
const { reviewCompositeBinaryReference } = require('../studio/composite-pg-binary-reference-review');
const { reviewCompositeC5Provenance } = require('../studio/composite-pg-c5-provenance-review');

function fixture() {
  const binaries = ['postgres.exe', 'initdb.exe', 'pg_ctl.exe', 'pg_controldata.exe', 'psql.exe', 'pg_isready.exe']
    .map(name => ({ name, bytes: 100, sha256: 'a'.repeat(64) }));
  const binDirectory = 'C:\\PostgreSQL\\15\\bin';
  return {
    inventory: { binDirectory, binaries },
    reference: { binDirectory, binaries: binaries.map(entry => ({ ...entry })), release: '15.1', packageSha256: 'b'.repeat(64) },
    administrativeInventory: {
      rootDirectory: 'C:\\SBN_FORGE_TEST', accountExists: true, accountEnabled: false,
      dataExists: false, evidenceExists: true,
      directories: ['', 'logs', 'security', 'security\\trust', 'security\\ledger', 'evidence',
        'evidence\\environment', 'evidence\\identity', 'evidence\\provisioning', 'evidence\\certification']
        .map(name => ({ name, exists: true, reparsePoint: false, isDirectory: true }))
    },
    portObservation: { address: '127.0.0.1', port: 55439, inUse: false }
  };
}

function signed() {
  const { inventory, reference } = fixture();
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const now = 100000;
  const packageEvidence = { sha256: reference.packageSha256, bytes: 1000 };
  const manifest = { version: 1, purpose: 'forge-c5-postgresql-reference',
    binaryReviewHash: reviewCompositeBinaryReference({ inventory, reference }).reviewHash,
    packageSha256: packageEvidence.sha256, packageBytes: packageEvidence.bytes, release: reference.release,
    securityReviewHash: 'c'.repeat(64), extractionEvidenceHash: 'd'.repeat(64),
    issuedAt: now - 1000, expiresAt: now + 1000 };
  return { inventory, reference, packageEvidence, manifest, now,
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
    pinnedFingerprint: crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex'),
    signature: crypto.sign(null, Buffer.from(JSON.stringify(manifest)), privateKey).toString('base64') };
}
test('valid signed declaration does not establish independent trust', () => {
  const report = reviewCompositeC5Provenance(signed());
  expect(report.signatureVerified).toBe(true);
  expect(report.packageAuthenticityVerified).toBe(false);
  expect(report.patchLevelVerified).toBe(false);
  expect(report.startupAuthorized).toBe(false);
});
test.each(['packageBytes', 'release', 'binaryReviewHash'])('rejects changed binding %s', field => {
  const input = signed();
  input.manifest[field] = 'changed';
  expect(() => reviewCompositeC5Provenance(input)).toThrow('COMPOSITE_C5_PROVENANCE_INVALID');
});
test('rejects expired manifest', () => {
  const input = signed();
  input.now = input.manifest.expiresAt;
  expect(() => reviewCompositeC5Provenance(input)).toThrow('COMPOSITE_C5_PROVENANCE_INVALID');
});
test('rejects substituted signer fingerprint', () => {
  const input = signed();
  input.pinnedFingerprint = 'e'.repeat(64);
  expect(() => reviewCompositeC5Provenance(input)).toThrow('COMPOSITE_C5_PROVENANCE_SIGNATURE_INVALID');
});
test('rejects altered security review digest', () => {
  const input = signed();
  input.manifest.securityReviewHash = 'e'.repeat(64);
  expect(() => reviewCompositeC5Provenance(input)).toThrow('COMPOSITE_C5_PROVENANCE_SIGNATURE_INVALID');
});
