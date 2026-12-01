'use strict';

const crypto = require('node:crypto');
const { inspectCompositeInstanceIdentity } = require('./composite-pg-instance-identity');
const { reviewCompositeTrustedAdmin } = require('./composite-pg-admin-trust');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function reviewCompositeAuthorization(client, options = {}) {
  const { evidence, signature, signerId, trustPolicy, expectedIdentifier, executionId } = options;
  if (!evidence || !UUID.test(evidence.authorizationId || '') ||
      typeof executionId !== 'string' || !UUID.test(executionId) ||
      evidence.executionId !== executionId ||
      evidence.operation !== 'transactional-fixture-rehearsal') {
    throw new Error('COMPOSITE_AUTHORIZATION_BINDING_INVALID');
  }
  // Snapshot signed input before asynchronous inspection.
  const signedEvidence = JSON.parse(JSON.stringify(evidence));
  const admin = reviewCompositeTrustedAdmin({
    evidence: signedEvidence, signature, signerId, trustPolicy, expectedIdentifier
  });
  const identity = await inspectCompositeInstanceIdentity(client, expectedIdentifier);
  if (signedEvidence.expiresAt <= Date.now()) {
    throw new Error('COMPOSITE_AUTHORIZATION_EXPIRED');
  }
  const report = {
    kind: 'studio.composite.pg.authorization-review',
    version: 1,
    authorizationId: signedEvidence.authorizationId,
    executionId,
    operation: signedEvidence.operation,
    planHash: signedEvidence.planHash,
    administratorEvidenceHash: admin.evidenceHash,
    signerFingerprint: admin.signerFingerprint,
    clusterIdentifierHash: identity.identifierHash,
    expiresAt: signedEvidence.expiresAt,
    signatureVerified: true,
    identifierMatched: true,
    independentTrustAnchorVerified: false,
    disposableInstanceVerified: false,
    authorizationConsumed: false,
    replayProtectionVerified: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false,
    installationAuthorized: false,
    publicationAuthorized: false
  };
  return Object.freeze({
    ...report,
    reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex')
  });
}

module.exports = { reviewCompositeAuthorization };
