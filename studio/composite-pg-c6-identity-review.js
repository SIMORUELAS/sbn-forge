'use strict';
const crypto = require('node:crypto');
const { reviewCompositeC5StartupOutcome } = require('./composite-pg-c5-startup-admission');
const { validateSystemIdentifier } = require('./composite-pg-instance-identity');
const { validateWindowsDirectory } = require('./composite-pg-local-environment-review');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

function reviewCompositeC6Identity(input, options, history, outcome, observation, now = Date.now()) {
  if (!Number.isSafeInteger(now) || !outcome?.identity ||
      !Number.isSafeInteger(outcome.identity.observedAt) || outcome.identity.observedAt > now) {
    throw new Error('COMPOSITE_C6_OBSERVATION_INVALID');
  }
  // Reconstruct the historical review at its declared observation time, not at current time.
  const startup = reviewCompositeC5StartupOutcome(input, options, history, outcome, outcome.identity.observedAt);
  if (startup.status !== 'DECLARED_SUCCESS') {
    throw new Error('COMPOSITE_C6_STARTUP_NOT_SUCCESSFUL');
  }
  const identity = outcome.identity;
  if (!observation || !Number.isSafeInteger(observation.observedAt) ||
      observation.observedAt < identity.observedAt || observation.observedAt > now ||
      now - observation.observedAt > 60000 ||
      validateSystemIdentifier(observation.systemIdentifier) !== identity.physicalIdentifier ||
      validateWindowsDirectory(observation.dataDirectory).toLowerCase() !== identity.liveDataDirectory.toLowerCase() ||
      observation.address !== '127.0.0.1' || observation.port !== 55439 ||
      observation.postmasterPid !== identity.postmasterPid ||
      observation.processStartedAt !== identity.processStartedAt ||
      observation.windowsAccount !== identity.windowsAccount ||
      observation.executableSha256 !== identity.executableSha256 ||
      !Number.isSafeInteger(observation.serverVersionNum) ||
      observation.serverVersionNum < 150000 || observation.serverVersionNum >= 160000 ||
      observation.sessionUser !== 'sbn_forge_admin' || observation.currentUser !== 'sbn_forge_admin' ||
      observation.inRecovery !== false) {
    throw new Error('COMPOSITE_C6_IDENTITY_MISMATCH');
  }
  const report = { kind: 'studio.composite.pg.c6.identity-review', version: 1,
    startupReviewHash: startup.reviewHash, observationHash: digest(observation),
    identifierHash: crypto.createHash('sha256').update(observation.systemIdentifier).digest('hex'),
    observedAt: observation.observedAt, expiresAt: observation.observedAt + 60000,
    declaredIdentityMatched: true, independentEvidenceVerified: false,
    independentTrustAnchorVerified: false, disposableInstanceVerified: false,
    provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, executable: false, certified: false };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}

module.exports = { reviewCompositeC6Identity };
