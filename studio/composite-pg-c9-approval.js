'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {reviewCompositeC8Approval}=require('./composite-pg-c8-approval');
const {reviewCompositeC9ExtendedCatalog}=require('./composite-pg-c9-extended');
function reviewCompositeC9Plan(history,base,extended,now=Date.now()){
  if(!history||!Number.isSafeInteger(history.reviewedAt)||history.reviewedAt>now||
    !Number.isSafeInteger(base?.observedAt)||base.observedAt<history.reviewedAt){
    throw new Error('COMPOSITE_C9_HISTORY_INVALID');
  }
  const prior=reviewCompositeC8Approval(history.history,history.inventory,history.authorization,history.reviewedAt);
  const current=reviewCompositeC9ExtendedCatalog(base,extended,now);
  const identity=base.results.find(r=>r.id==='identity').rows[0];
  if(!current.declaredMatricesMatched||identity.system_identifier!==history.inventory.systemIdentifier){
    throw new Error('COMPOSITE_C9_ADMISSION_BLOCKED');
  }
  const report={kind:'studio.composite.pg.c9.plan-review',version:1,priorApprovalHash:prior.reviewHash,
    extendedReviewHash:current.reviewHash,expiresAt:base.observedAt+60000,
    historicalApprovalVerified:true,physicalC8CompletionVerified:false,
    markerContentVerified:false,independentEvidenceVerified:false,...disabled};
  return Object.freeze({...report,reviewHash:digest(report)});
}
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const purpose = 'forge-c9-privilege-review-v1';
const disabled = Object.freeze({ executable: false, provisioningAuthorized: false, privilegesModified: false, effectivePrivilegesVerified: false, credentialActivationAuthorized: false,
  certified: false, fixtureExecutionAuthorized: false, installationAuthorized: false, publicationAuthorized: false });

function reviewCompositeC9Approval(history, base, extended, authorization, now = Date.now()) {
  const plan = reviewCompositeC9Plan(history, base, extended, now);
  const { approval, signature, trustPolicy, pinnedFingerprint } = authorization || {};
  if (!approval || approval.version !== 1 || approval.purpose !== purpose ||
      approval.planHash !== plan.reviewHash || typeof approval.authorizationId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(approval.authorizationId) ||
      typeof approval.signerId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(approval.signerId) ||
      !Number.isSafeInteger(approval.issuedAt) || !Number.isSafeInteger(approval.expiresAt) ||
      approval.issuedAt < base.observedAt || approval.issuedAt > now ||
      approval.expiresAt <= now || approval.expiresAt > plan.expiresAt ||
      !trustPolicy || trustPolicy.version !== 1 || !Array.isArray(trustPolicy.signers)) {
    throw new Error('COMPOSITE_C9_APPROVAL_INVALID');
  }
  const matches = trustPolicy.signers.filter(s => s?.id === approval.signerId);
  const signer = matches[0];
  if (matches.length !== 1 || signer.purpose !== purpose || signer.enabled !== true || signer.revoked !== false ||
      !Number.isSafeInteger(signer.validFrom) || !Number.isSafeInteger(signer.validUntil) ||
      signer.validFrom > approval.issuedAt || signer.validUntil < approval.expiresAt) {
    throw new Error('COMPOSITE_C9_SIGNER_UNTRUSTED');
  }
  const key = crypto.createPublicKey(signer.publicKey);
  const fingerprint = crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
  const payload = { version: 1, purpose, authorizationId: approval.authorizationId,
    planHash: plan.reviewHash, signerId: approval.signerId, issuedAt: approval.issuedAt, expiresAt: approval.expiresAt };
  if (key.asymmetricKeyType !== 'ed25519' || fingerprint !== pinnedFingerprint || fingerprint !== signer.fingerprint ||
      typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !crypto.verify(null, Buffer.from(JSON.stringify(payload)), key, Buffer.from(signature, 'base64'))) {
    throw new Error('COMPOSITE_C9_SIGNATURE_INVALID');
  }
  const report = { kind: 'studio.composite.pg.c9.approval-review', ...payload,
    signerFingerprint: fingerprint, signatureVerified: true, independentTrustAnchorVerified: false,
    authorizationConsumed: false, ...disabled };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}

// Internal non-authorizing persistence primitive; caller must supply a protected canonical directory.
async function persistCompositeC9Reservation(directory, review) {
  if (!review || typeof review.authorizationId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(review.authorizationId) ||
      typeof review.reviewHash !== 'string' || !/^[a-f0-9]{64}$/.test(review.reviewHash) ||
      !Number.isSafeInteger(review.expiresAt)) {
    throw new Error('COMPOSITE_C9_RESERVATION_INVALID');
  }
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(directory) !== directory) {
    throw new Error('COMPOSITE_C9_LEDGER_PATH_INVALID');
  }
  const record = { version: 1, purpose, authorizationId: review.authorizationId,
    approvalReviewHash: review.reviewHash, recordedAt: Date.now() };
  async function write(name) {
    const handle = await fs.open(path.join(directory, name), 'wx', 0o600);
    try { await handle.writeFile(JSON.stringify(record)); await handle.sync(); }
    finally { await handle.close(); }
  }
  await write('c9-cluster-55439.lock');
  if (Date.now() >= review.expiresAt) { throw new Error('COMPOSITE_C9_RESERVATION_EXPIRED'); }
  await write('c9-' + review.authorizationId + '.json');
  return Object.freeze({ recordHash: digest(record), lockRetained: true, consumptionRecorded: true,
    protectedLedgerVerified: false, replayProtectionVerified: false, ...disabled });
}

async function executeCompositeC9Privileges(history, base, extended, authorization) {
  reviewCompositeC9Approval(history, base, extended, authorization);
  throw new Error('COMPOSITE_C9_PHYSICAL_EXECUTOR_DISABLED');
}
module.exports = { reviewCompositeC9Plan, reviewCompositeC9Approval, persistCompositeC9Reservation, executeCompositeC9Privileges };
