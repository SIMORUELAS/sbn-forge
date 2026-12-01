'use strict';

const crypto = require('node:crypto');
const { validateSystemIdentifier } = require('./composite-pg-instance-identity');
const { createCompositePgProvisioningPlan } = require('./composite-pg-provisioning-plan');

function verifyCompositeAdminEvidence({ evidence, signature, trustedPublicKey, expectedIdentifier, now = Date.now() } = {}) {
  const plan = createCompositePgProvisioningPlan();
  const identifier = validateSystemIdentifier(expectedIdentifier);
  if (!evidence || evidence.kind !== 'studio.composite.pg.admin-evidence' ||
      evidence.version !== 1 || evidence.systemIdentifier !== identifier ||
      evidence.planHash !== plan.planHash || evidence.database !== plan.target.database ||
      evidence.role !== plan.target.role || evidence.schema !== plan.target.schema ||
      evidence.purpose !== 'composite-api-integration' ||
      evidence.disposableInstanceAttested !== true ||
      !Number.isSafeInteger(evidence.issuedAt) || !Number.isSafeInteger(evidence.expiresAt) ||
      !Number.isSafeInteger(now) || evidence.issuedAt > now || evidence.expiresAt <= now ||
      evidence.expiresAt <= evidence.issuedAt ||
      evidence.expiresAt - evidence.issuedAt > 3600000) {
    throw new Error('COMPOSITE_ADMIN_EVIDENCE_DENIED');
  }
  const key = crypto.createPublicKey(trustedPublicKey);
  if (key.asymmetricKeyType !== 'ed25519' || typeof signature !== 'string' ||
      !/^[A-Za-z0-9+/]{86}==$/.test(signature)) {
    throw new Error('COMPOSITE_ADMIN_SIGNATURE_INVALID');
  }
  const payload = Buffer.from(JSON.stringify(evidence), 'utf8');
  if (!crypto.verify(null, payload, key, Buffer.from(signature, 'base64'))) {
    throw new Error('COMPOSITE_ADMIN_SIGNATURE_INVALID');
  }
  return Object.freeze({
    kind: 'studio.composite.pg.admin-evidence-review',
    version: 1,
    evidenceHash: crypto.createHash('sha256').update(payload).digest('hex'),
    signerFingerprint: crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex'),
    signatureVerified: true,
    disposableInstanceAttested: true,
    independentTrustAnchorVerified: false,
    disposableInstanceVerified: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false,
    installationAuthorized: false,
    publicationAuthorized: false
  });
}

module.exports = { verifyCompositeAdminEvidence };
