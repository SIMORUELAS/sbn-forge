'use strict';
const crypto = require('node:crypto');
const { reviewCompositeBinaryReference } = require('./composite-pg-binary-reference-review');
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function reviewCompositeC5Provenance({ inventory, reference, packageEvidence, manifest, signature, publicKey, pinnedFingerprint, now = Date.now() } = {}) {
  const binary = reviewCompositeBinaryReference({ inventory, reference });
  if (!packageEvidence || packageEvidence.sha256 !== binary.packageSha256 ||
      !Number.isSafeInteger(packageEvidence.bytes) || packageEvidence.bytes <= 0 ||
      !manifest || manifest.version !== 1 || manifest.purpose !== 'forge-c5-postgresql-reference' ||
      manifest.binaryReviewHash !== binary.reviewHash || manifest.packageSha256 !== packageEvidence.sha256 ||
      manifest.packageBytes !== packageEvidence.bytes || manifest.release !== binary.release ||
      !digest(manifest.securityReviewHash) || !digest(manifest.extractionEvidenceHash) ||
      !Number.isSafeInteger(now) || !Number.isSafeInteger(manifest.issuedAt) ||
      !Number.isSafeInteger(manifest.expiresAt) || manifest.issuedAt > now ||
      manifest.expiresAt <= now || manifest.expiresAt - manifest.issuedAt > 86400000 ||
      !digest(pinnedFingerprint)) {
    throw new Error('COMPOSITE_C5_PROVENANCE_INVALID');
  }
  const key = crypto.createPublicKey(publicKey);
  const fingerprint = crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
  const payload = { version: 1, purpose: manifest.purpose, binaryReviewHash: manifest.binaryReviewHash,
    packageSha256: manifest.packageSha256, packageBytes: manifest.packageBytes, release: manifest.release,
    securityReviewHash: manifest.securityReviewHash, extractionEvidenceHash: manifest.extractionEvidenceHash,
    issuedAt: manifest.issuedAt, expiresAt: manifest.expiresAt };
  if (key.asymmetricKeyType !== 'ed25519' || fingerprint !== pinnedFingerprint ||
      typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !crypto.verify(null, Buffer.from(JSON.stringify(payload)), key, Buffer.from(signature, 'base64'))) {
    throw new Error('COMPOSITE_C5_PROVENANCE_SIGNATURE_INVALID');
  }
  const report = {
    kind: 'studio.composite.pg.c5.provenance-review', version: 1,
    manifestHash: crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
    signerFingerprint: fingerprint, signatureVerified: true, declaredReferenceMatched: true,
    independentTrustAnchorVerified: false, packageAuthenticityVerified: false,
    binaryAuthenticityVerified: false, patchLevelVerified: false,
    executable: false, clusterInitializationAuthorized: false, startupAuthorized: false,
    provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}
module.exports = { reviewCompositeC5Provenance };
