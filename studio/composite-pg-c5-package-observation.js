'use strict';
const crypto = require('node:crypto');
const { reviewCompositeC5Provenance } = require('./composite-pg-c5-provenance-review');
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function reviewCompositeC5PackageObservation(observation, options = {}) {
  const now = options.now === undefined ? Date.now() : options.now;
  if (!observation || observation.kind !== 'studio.composite.pg.c5.package-observation' ||
      observation.version !== 1 || typeof observation.observedAtUtc !== 'string' ||
      !Number.isSafeInteger(now) || !Number.isFinite(Date.parse(observation.observedAtUtc)) ||
      Date.parse(observation.observedAtUtc) > now || now - Date.parse(observation.observedAtUtc) > 300000 ||
      observation.signatureStatus !== 'Valid' ||
      typeof observation.signerThumbprint !== 'string' || !/^[a-f0-9]{40}$/i.test(observation.signerThumbprint) ||
      typeof options.expectedPublisherThumbprint !== 'string' ||
      observation.signerThumbprint.toLowerCase() !== options.expectedPublisherThumbprint.toLowerCase() ||
      !observation.packageEvidence || !digest(observation.packageEvidence.sha256)) {
    throw new Error('COMPOSITE_C5_PACKAGE_OBSERVATION_INVALID');
  }
  const provenance = reviewCompositeC5Provenance({ ...options, now, packageEvidence: observation.packageEvidence });
  const report = {
    kind: 'studio.composite.pg.c5.package-observation-review', version: 1,
    observationHash: crypto.createHash('sha256').update(JSON.stringify(observation)).digest('hex'),
    provenanceReviewHash: provenance.reviewHash, declaredPublisherMatched: true,
    independentTrustAnchorVerified: false, packageAuthenticityVerified: false,
    binaryAuthenticityVerified: false, patchLevelVerified: false,
    executable: false, clusterInitializationAuthorized: false, startupAuthorized: false,
    provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}
module.exports = { reviewCompositeC5PackageObservation };
