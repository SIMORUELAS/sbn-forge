'use strict';
const crypto=require('node:crypto');
const {reviewCompositeC10Readiness}=require('./composite-pg-c10-coordinator');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const purpose = 'forge-c10-credential-review-v1';
const disabled = Object.freeze({ executable: false, provisioningAuthorized: false, privilegesModified: false, effectivePrivilegesVerified: false, credentialActivationAuthorized: false,
  certified: false, fixtureExecutionAuthorized: false, installationAuthorized: false, publicationAuthorized: false });

function reviewCompositeC10CredentialApproval(input, authorization, now = Date.now()) {
  const plan = reviewCompositeC10Readiness(input, input?.base?.observedAt);
  const expiresAt = Math.min(input.base.observedAt + 60000, input.authorization.approval.expiresAt);
  if (!Number.isSafeInteger(now) || now < plan.reviewedAt || now >= expiresAt) { throw new Error('COMPOSITE_C10_HISTORY_EXPIRED'); }
  const { approval, signature, trustPolicy, pinnedFingerprint } = authorization || {};
  if (!approval || approval.version !== 1 || approval.purpose !== purpose ||
      approval.planHash !== plan.reviewHash || typeof approval.authorizationId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(approval.authorizationId) ||
      typeof approval.signerId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(approval.signerId) ||
      !Number.isSafeInteger(approval.issuedAt) || !Number.isSafeInteger(approval.expiresAt) ||
      approval.issuedAt < plan.reviewedAt || approval.issuedAt > now ||
      approval.expiresAt <= now || approval.expiresAt > expiresAt ||
      !trustPolicy || trustPolicy.version !== 1 || !Array.isArray(trustPolicy.signers)) {
    throw new Error('COMPOSITE_C10_APPROVAL_INVALID');
  }
  const matches = trustPolicy.signers.filter(s => s?.id === approval.signerId);
  const signer = matches[0];
  if (matches.length !== 1 || signer.purpose !== purpose || signer.enabled !== true || signer.revoked !== false ||
      !Number.isSafeInteger(signer.validFrom) || !Number.isSafeInteger(signer.validUntil) ||
      signer.validFrom > approval.issuedAt || signer.validUntil < approval.expiresAt) {
    throw new Error('COMPOSITE_C10_SIGNER_UNTRUSTED');
  }
  const key = crypto.createPublicKey(signer.publicKey);
  const fingerprint = crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
  const payload = { version: 1, purpose, authorizationId: approval.authorizationId,
    planHash: plan.reviewHash, signerId: approval.signerId, issuedAt: approval.issuedAt, expiresAt: approval.expiresAt };
  if (key.asymmetricKeyType !== 'ed25519' || fingerprint !== pinnedFingerprint || fingerprint !== signer.fingerprint ||
      typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !crypto.verify(null, Buffer.from(JSON.stringify(payload)), key, Buffer.from(signature, 'base64'))) {
    throw new Error('COMPOSITE_C10_SIGNATURE_INVALID');
  }
  const report = { kind: 'studio.composite.pg.c10.credential-approval-review', ...payload,
    signerFingerprint: fingerprint, signatureVerified: true, independentTrustAnchorVerified: false,
    authorizationConsumed: false, ...disabled };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}


function activateCompositeC10Credential(input,authorization,now=Date.now()){
 reviewCompositeC10CredentialApproval(input,authorization,now);
 throw new Error('COMPOSITE_C10_CREDENTIAL_ACTIVATION_DISABLED');
}
module.exports={reviewCompositeC10CredentialApproval,activateCompositeC10Credential};
