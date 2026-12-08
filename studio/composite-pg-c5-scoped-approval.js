'use strict';
const crypto = require('node:crypto');
const { planCompositeC5AdministrativePreparation } = require('./composite-pg-c5-administrative-preparation');
const { createCompositeC5OperationPlan } = require('./composite-pg-c5-operation-plan');
const { reviewCompositeC5Startup } = require('./composite-pg-c5-startup-review');

function createCompositeC5OperationScope(operation, input) {
  let stateHash;
  if (operation === 'prepare') {
    const plan = planCompositeC5AdministrativePreparation(input.administrativeInventory);
    if (plan.state !== 'absent') { throw new Error('COMPOSITE_C5_SCOPE_BLOCKED'); }
    stateHash = plan.planHash;
  } else if (operation === 'initialize') {
    const plan = createCompositeC5OperationPlan(input);
    if (plan.blockers.some(value => ['EXISTING_DATA_DIRECTORY', 'DEDICATED_PORT_OCCUPIED',
      'ADMINISTRATIVE_RESOURCES_NOT_READY'].includes(value))) {
      throw new Error('COMPOSITE_C5_SCOPE_BLOCKED');
    }
    stateHash = plan.planHash;
  } else if (operation === 'startup') {
    stateHash = reviewCompositeC5Startup(input.initialInput, input.initialization, input.observation).reviewHash;
  } else {
    throw new Error('COMPOSITE_C5_SCOPE_UNSUPPORTED');
  }
  return Object.freeze({ purpose: 'forge-c5-operation-v2', operation, stateHash });
}

function reviewCompositeC5ScopedApproval(operation, input, { approval, signer, signature, pinnedFingerprint, now = Date.now() } = {}) {
  const scope = createCompositeC5OperationScope(operation, input);
  if (!approval || approval.version !== 2 || approval.purpose !== scope.purpose ||
      approval.operation !== operation || approval.stateHash !== scope.stateHash ||
      typeof approval.authorizationId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(approval.authorizationId) ||
      ![now, approval.issuedAt, approval.expiresAt].every(Number.isSafeInteger) ||
      approval.issuedAt > now || approval.expiresAt <= now || approval.expiresAt - approval.issuedAt > 900000 ||
      !signer || signer.purpose !== scope.purpose || signer.enabled !== true || signer.revoked !== false ||
      typeof signer.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(signer.id) ||
      approval.signerId !== signer.id || ![signer.validFrom, signer.validUntil].every(Number.isSafeInteger) ||
      signer.validFrom > approval.issuedAt || signer.validUntil < approval.expiresAt) {
    throw new Error('COMPOSITE_C5_SCOPED_APPROVAL_INVALID');
  }
  const key = crypto.createPublicKey(signer.publicKey);
  const fingerprint = crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
  const payload = { version: 2, purpose: scope.purpose, authorizationId: approval.authorizationId,
    operation, stateHash: scope.stateHash, signerId: signer.id, issuedAt: approval.issuedAt, expiresAt: approval.expiresAt };
  if (key.asymmetricKeyType !== 'ed25519' || fingerprint !== pinnedFingerprint ||
      typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !crypto.verify(null, Buffer.from(JSON.stringify(payload)), key, Buffer.from(signature, 'base64'))) {
    throw new Error('COMPOSITE_C5_SCOPED_SIGNATURE_INVALID');
  }
  const report = { kind: 'studio.composite.pg.c5.scoped-approval-review', ...payload,
    signerFingerprint: fingerprint, signatureVerified: true, independentTrustAnchorVerified: false,
    authorizationConsumed: false, executable: false, resourceCreationAuthorized: false,
    clusterInitializationAuthorized: false, startupAuthorized: false, provisioningAuthorized: false,
    fixtureExecutionAuthorized: false, installationAuthorized: false, publicationAuthorized: false, certified: false };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}
module.exports = { createCompositeC5OperationScope, reviewCompositeC5ScopedApproval };
