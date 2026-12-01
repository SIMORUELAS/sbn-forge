'use strict';

const crypto = require('node:crypto');
const { verifyCompositeAdminEvidence } = require('./composite-pg-admin-evidence');

function reviewCompositeTrustedAdmin({ evidence, signature, signerId, trustPolicy, expectedIdentifier, now = Date.now() } = {}) {
  if (!trustPolicy || trustPolicy.version !== 1 || !Array.isArray(trustPolicy.signers) ||
      typeof signerId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(signerId)) {
    throw new Error('COMPOSITE_ADMIN_TRUST_POLICY_INVALID');
  }
  const matches = trustPolicy.signers.filter(signer => signer?.id === signerId);
  if (matches.length !== 1) {
    throw new Error('COMPOSITE_ADMIN_SIGNER_UNTRUSTED');
  }
  const signer = matches[0];
  if (signer.enabled !== true || signer.revoked !== false ||
      signer.purpose !== 'composite-api-integration' ||
      !Number.isSafeInteger(signer.validFrom) || !Number.isSafeInteger(signer.validUntil) ||
      !Number.isSafeInteger(now) || signer.validFrom > now || signer.validUntil <= now ||
      typeof signer.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(signer.fingerprint)) {
    throw new Error('COMPOSITE_ADMIN_SIGNER_UNTRUSTED');
  }
  const key = crypto.createPublicKey(signer.publicKey);
  const fingerprint = crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
  if (key.asymmetricKeyType !== 'ed25519' || fingerprint !== signer.fingerprint ||
      evidence?.signerId !== signerId || evidence?.issuedAt < signer.validFrom ||
      evidence?.expiresAt > signer.validUntil) {
    throw new Error('COMPOSITE_ADMIN_SIGNER_BINDING_INVALID');
  }
  const review = verifyCompositeAdminEvidence({
    evidence, signature, trustedPublicKey: signer.publicKey, expectedIdentifier, now
  });
  return Object.freeze({
    ...review,
    signerId,
    signerPolicyMatched: true,
    independentTrustAnchorVerified: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false
  });
}

module.exports = { reviewCompositeTrustedAdmin };
