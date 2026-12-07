'use strict';

const crypto = require('node:crypto');
const { reviewCompositeC5Preflight } = require('./composite-pg-c5-preflight');

function reviewCompositeC5PhysicalInventory(evidence, reference, now = Date.now()) {
  if (!evidence || evidence.kind !== 'studio.composite.pg.c5.physical-inventory' ||
      evidence.version !== 1 || !Number.isSafeInteger(now) ||
      typeof evidence.observedAtUtc !== 'string' || !Array.isArray(evidence.aclEvidence)) {
    throw new Error('COMPOSITE_C5_PHYSICAL_EVIDENCE_INVALID');
  }
  const observed = Date.parse(evidence.observedAtUtc);
  if (!Number.isFinite(observed) || observed > now || now - observed > 300000) {
    throw new Error('COMPOSITE_C5_PHYSICAL_EVIDENCE_STALE');
  }
  const preflight = reviewCompositeC5Preflight({
    inventory: evidence.inventory, reference,
    administrativeInventory: evidence.administrativeInventory,
    portObservation: evidence.portObservation
  });
  const expected = evidence.administrativeInventory.directories.filter(entry => entry.exists);
  const acls = evidence.aclEvidence;
  if (acls.length !== expected.length || expected.some(entry =>
    acls.filter(acl => acl && acl.name === entry.name &&
      typeof acl.owner === 'string' && acl.owner.trim().length > 0 &&
      typeof acl.sddl === 'string' && acl.sddl.trim().length > 0 &&
      typeof acl.inheritanceProtected === 'boolean').length !== 1)) {
    throw new Error('COMPOSITE_C5_ACL_EVIDENCE_INCOMPLETE');
  }
  const binaries = evidence.inventory.binaries;
  if (binaries.some(binary => typeof binary.signatureStatus !== 'string' ||
      !binary.signatureStatus.trim() ||
      !(binary.signerThumbprint === null || (typeof binary.signerThumbprint === 'string' &&
        /^[a-fA-F0-9]{40}$/.test(binary.signerThumbprint))))) {
    throw new Error('COMPOSITE_C5_SIGNATURE_EVIDENCE_INVALID');
  }
  const blockers = [...preflight.blockers, 'PHYSICAL_EVIDENCE_PROVENANCE_REQUIRED'];
  if (binaries.some(binary => binary.signatureStatus !== 'Valid' || !binary.signerThumbprint)) {
    blockers.push('BINARY_SIGNATURE_REVIEW_REQUIRED');
  }
  if (acls.some(acl => ['security', 'security\\trust', 'security\\ledger'].includes(acl.name) &&
      !acl.inheritanceProtected)) {
    blockers.push('PROTECTED_DIRECTORY_INHERITANCE_REVIEW_REQUIRED');
  }
  const report = {
    kind: 'studio.composite.pg.c5.physical-review', version: 1,
    observedAtUtc: evidence.observedAtUtc, preflightHash: preflight.reviewHash,
    evidenceHash: crypto.createHash('sha256').update(JSON.stringify(evidence)).digest('hex'),
    aclCount: acls.length, binaryCount: binaries.length,
    blockers: Object.freeze(blockers), effectiveAccessVerified: false,
    independentTrustAnchorVerified: false, binaryAuthenticityVerified: false,
    portReserved: false, executable: false, clusterInitializationAuthorized: false,
    startupAuthorized: false, provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { reviewCompositeC5PhysicalInventory };
