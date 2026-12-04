'use strict';

const crypto = require('node:crypto');
const { createCompositeC5OperationPlan } = require('./composite-pg-c5-operation-plan');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_LIFETIME = 15 * 60 * 1000;

// Separate purpose from the existing transactional fixture authorization.
// A supplied public key is not an independently established trust anchor.
function reviewCompositeC5Approval(input, { approval, signature, signer, now = Date.now() } = {}) {
  const plan = createCompositeC5OperationPlan(input);
  if (!approval || approval.version !== 1 ||
      !UUID.test(approval.authorizationId || '') ||
      approval.planHash !== plan.planHash ||
      !['initialize', 'startup'].includes(approval.operation) ||
      !Number.isSafeInteger(now) || !Number.isSafeInteger(approval.issuedAt) ||
      !Number.isSafeInteger(approval.expiresAt) || approval.issuedAt > now ||
      approval.expiresAt <= now || approval.expiresAt - approval.issuedAt > MAX_LIFETIME ||
      !signer || signer.purpose !== 'composite-pg-c5' || signer.enabled !== true ||
      signer.revoked !== false || typeof signer.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(signer.id) || approval.signerId !== signer.id ||
      !Number.isSafeInteger(signer.validFrom) || !Number.isSafeInteger(signer.validUntil) ||
      approval.issuedAt < signer.validFrom || approval.expiresAt > signer.validUntil) {
    throw new Error('COMPOSITE_C5_APPROVAL_INVALID');
  }
  const key = crypto.createPublicKey(signer.publicKey);
  const fingerprint = crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
  if (key.asymmetricKeyType !== 'ed25519' || fingerprint !== signer.fingerprint ||
      typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) {
    throw new Error('COMPOSITE_C5_SIGNER_INVALID');
  }
  const payload = {
    version: 1, authorizationId: approval.authorizationId, planHash: approval.planHash,
    operation: approval.operation, signerId: approval.signerId,
    issuedAt: approval.issuedAt, expiresAt: approval.expiresAt
  };
  const bytes = Buffer.from(JSON.stringify(payload), 'utf8');
  if (!crypto.verify(null, bytes, key, Buffer.from(signature, 'base64'))) {
    throw new Error('COMPOSITE_C5_SIGNATURE_INVALID');
  }
  const report = {
    kind: 'studio.composite.pg.c5-approval-review', version: 1,
    ...payload, signerFingerprint: fingerprint,
    signatureVerified: true, independentTrustAnchorVerified: false,
    authorizationConsumed: false, replayProtectionVerified: false,
    blockers: plan.blockers, executable: false, clusterInitializationAuthorized: false,
    startupAuthorized: false, provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { reviewCompositeC5Approval };
