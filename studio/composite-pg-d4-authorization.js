'use strict';
const crypto = require('node:crypto');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const operations = Object.freeze(['prepare','initialize','startup','create-database','create-role','grant-privileges','activate-credential','rehearse']);
function reviewCompositeD4Authorization({policy, pinnedPolicyHash, approval, signature, expectedOperation, expectedStateHash, now = Date.now()} = {}) {
  if (!policy || policy.version !== 1 || policy.purpose !== 'forge-d4-trust-v1' ||
      !hash(pinnedPolicyHash) || digest(policy) !== pinnedPolicyHash ||
      !Number.isSafeInteger(now) || !Number.isSafeInteger(policy.validFrom) ||
      !Number.isSafeInteger(policy.validUntil) || policy.validFrom > now || policy.validUntil <= now ||
      !Array.isArray(policy.signers) || !policy.signers.length) {
    throw new Error('COMPOSITE_D4_POLICY_INVALID');
  }
  const ids = new Set(), fingerprints = new Set(), keys = new Map();
  for (const signer of policy.signers) {
    if (!signer || typeof signer.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(signer.id) ||
        ids.has(signer.id) || !hash(signer.fingerprint) || fingerprints.has(signer.fingerprint) ||
        typeof signer.enabled !== 'boolean' || typeof signer.revoked !== 'boolean' ||
        !Number.isSafeInteger(signer.validFrom) || !Number.isSafeInteger(signer.validUntil) ||
        signer.validFrom < policy.validFrom || signer.validUntil > policy.validUntil || signer.validUntil <= signer.validFrom ||
        !Array.isArray(signer.operations) || !signer.operations.length ||
        new Set(signer.operations).size !== signer.operations.length || signer.operations.some(op => !operations.includes(op))) {
      throw new Error('COMPOSITE_D4_SIGNER_INVALID');
    }
    let key;
    try { key = crypto.createPublicKey(signer.publicKey); } catch { throw new Error('COMPOSITE_D4_SIGNER_INVALID'); }
    if (key.asymmetricKeyType !== 'ed25519' ||
        crypto.createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex') !== signer.fingerprint) {
      throw new Error('COMPOSITE_D4_SIGNER_INVALID');
    }
    ids.add(signer.id); fingerprints.add(signer.fingerprint); keys.set(signer.id,key);
  }
  const a = approval;
  if (!a || a.version !== 1 || a.purpose !== 'forge-d4-operation-v1' ||
      a.policyHash !== pinnedPolicyHash || a.resource !== 'forge-cluster-55439' ||
      !operations.includes(expectedOperation) || a.operation !== expectedOperation ||
      !hash(expectedStateHash) || a.stateHash !== expectedStateHash ||
      typeof a.authorizationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(a.authorizationId) ||
      !Number.isSafeInteger(a.issuedAt) || !Number.isSafeInteger(a.expiresAt) ||
      a.issuedAt > now || a.expiresAt <= now || a.expiresAt-a.issuedAt > 900000) {
    throw new Error('COMPOSITE_D4_APPROVAL_INVALID');
  }
  const signer = policy.signers.find(s => s.id === a.signerId);
  if (!signer || !signer.enabled || signer.revoked || !signer.operations.includes(a.operation) ||
      a.issuedAt < signer.validFrom || a.expiresAt > signer.validUntil) {
    throw new Error('COMPOSITE_D4_SIGNER_UNAUTHORIZED');
  }
  if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !crypto.verify(null,Buffer.from(JSON.stringify(a)),keys.get(signer.id),Buffer.from(signature,'base64'))) {
    throw new Error('COMPOSITE_D4_SIGNATURE_INVALID');
  }
  const report = {kind:'studio.composite.pg.d4.authorization-review',version:1,policyHash:pinnedPolicyHash,
    approvalHash:digest(a),authorizationId:a.authorizationId,operation:a.operation,stateHash:a.stateHash,
    expiresAt:a.expiresAt,signerFingerprint:signer.fingerprint,signatureVerified:true,
    independentTrustAnchorVerified:false,currentPolicyVerified:false,authorizationConsumed:false,
    replayProtectionVerified:false,executable:false,physicalOperationAuthorized:false,certified:false};
  return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports = {reviewCompositeD4Authorization, operations};
