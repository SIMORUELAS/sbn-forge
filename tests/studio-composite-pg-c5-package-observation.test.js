'use strict';

const crypto = require('node:crypto');
const { reviewCompositeBinaryReference } = require('../studio/composite-pg-binary-reference-review');
const { reviewCompositeC5PackageObservation } = require('../studio/composite-pg-c5-package-observation');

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
function observed() {
  const options = signed();
  options.expectedPublisherThumbprint = 'a'.repeat(40);
  const observation = { kind: 'studio.composite.pg.c5.package-observation', version: 1,
    observedAtUtc: new Date(options.now).toISOString(), packageEvidence: { ...options.packageEvidence },
    signatureStatus: 'Valid', signerThumbprint: 'A'.repeat(40) };
  return { options, observation };
}
test('matching observation remains non-authorizing', () => {
  const { options, observation } = observed();
  const report = reviewCompositeC5PackageObservation(observation, options);
  expect(report.declaredPublisherMatched).toBe(true);
  expect(report.packageAuthenticityVerified).toBe(false);
  expect(report.startupAuthorized).toBe(false);
});
test.each([{ signatureStatus: 'NotSigned' }, { signerThumbprint: 'b'.repeat(40) },
  { observedAtUtc: new Date(100001).toISOString() }, { observedAtUtc: 'invalid' }])('rejects invalid observation %j', change => {
  const { options, observation } = observed();
  expect(() => reviewCompositeC5PackageObservation({ ...observation, ...change }, options))
    .toThrow('COMPOSITE_C5_PACKAGE_OBSERVATION_INVALID');
});
test('rejects substituted package digest', () => {
  const { options, observation } = observed();
  observation.packageEvidence.sha256 = 'e'.repeat(64);
  expect(() => reviewCompositeC5PackageObservation(observation, options))
    .toThrow('COMPOSITE_C5_PROVENANCE_INVALID');
});
test('rejects stale observation', () => {
  const { options, observation } = observed();
  options.now += 300001;
  expect(() => reviewCompositeC5PackageObservation(observation, options))
    .toThrow('COMPOSITE_C5_PACKAGE_OBSERVATION_INVALID');
});
