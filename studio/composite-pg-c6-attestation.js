'use strict';
const crypto = require('node:crypto');
const { reviewCompositeC6Identity } = require('./composite-pg-c6-identity-review');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const purpose = 'forge-c6-identity-v1';

function createCompositeC6SqlContract() {
  return Object.freeze({ text: `SELECT system_identifier::text AS system_identifier,
    current_setting('data_directory') AS data_directory,
    inet_server_addr()::text AS address, inet_server_port() AS port,
    current_setting('server_version_num')::integer AS server_version_num,
    session_user::text AS session_user, current_user::text AS current_user,
    pg_catalog.pg_is_in_recovery() AS in_recovery,
    pg_catalog.pg_postmaster_start_time() AS postmaster_start_time,
    pg_catalog.pg_backend_pid() AS backend_pid
    FROM pg_catalog.pg_control_system()`, values: Object.freeze([]),
    readOnly: true, executable: false });
}

function reviewCompositeC6Attestation(context, { evidence, signature, trustPolicy, pinnedFingerprint, now = Date.now() } = {}) {
  const identity = reviewCompositeC6Identity(context.input, context.options, context.history,
    context.outcome, context.observation, now);
  if (!evidence || evidence.version !== 1 || evidence.purpose !== purpose ||
      evidence.identityReviewHash !== identity.reviewHash ||
      typeof evidence.signerId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(evidence.signerId) ||
      !Number.isSafeInteger(evidence.issuedAt) || !Number.isSafeInteger(evidence.expiresAt) ||
      evidence.issuedAt < identity.observedAt || evidence.issuedAt > now ||
      evidence.expiresAt <= now || evidence.expiresAt > identity.expiresAt ||
      !trustPolicy || trustPolicy.version !== 1 || !Array.isArray(trustPolicy.signers)) {
    throw new Error('COMPOSITE_C6_ATTESTATION_INVALID');
  }
  const matches = trustPolicy.signers.filter(s => s?.id === evidence.signerId);
  const signer = matches[0];
  if (matches.length !== 1 || signer.purpose !== purpose || signer.enabled !== true || signer.revoked !== false ||
      !Number.isSafeInteger(signer.validFrom) || !Number.isSafeInteger(signer.validUntil) ||
      signer.validFrom > evidence.issuedAt || signer.validUntil < evidence.expiresAt ||
      typeof pinnedFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(pinnedFingerprint)) {
    throw new Error('COMPOSITE_C6_SIGNER_UNTRUSTED');
  }
  const key = crypto.createPublicKey(signer.publicKey);
  const fingerprint = crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
  const payload = { version: 1, purpose, identityReviewHash: identity.reviewHash,
    signerId: evidence.signerId, issuedAt: evidence.issuedAt, expiresAt: evidence.expiresAt };
  if (key.asymmetricKeyType !== 'ed25519' || fingerprint !== pinnedFingerprint ||
      fingerprint !== signer.fingerprint || typeof signature !== 'string' ||
      !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !crypto.verify(null, Buffer.from(JSON.stringify(payload)), key, Buffer.from(signature, 'base64'))) {
    throw new Error('COMPOSITE_C6_SIGNATURE_INVALID');
  }
  const report = { kind: 'studio.composite.pg.c6.attestation', version: 1,
    identityReviewHash: identity.reviewHash, evidenceHash: digest(payload), signerFingerprint: fingerprint,
    expiresAt: evidence.expiresAt, signatureVerified: true, independentTrustAnchorVerified: false,
    independentEvidenceVerified: false, disposableInstanceVerified: false, certified: false,
    executable: false, provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}

async function admitCompositeC6Provisioning(context, options) {
  reviewCompositeC6Attestation(context, options);
  throw new Error('COMPOSITE_C6_PHYSICAL_PROVISIONING_DISABLED');
}
module.exports = { createCompositeC6SqlContract, reviewCompositeC6Attestation, admitCompositeC6Provisioning };
