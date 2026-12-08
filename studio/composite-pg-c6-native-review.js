'use strict';
const crypto = require('node:crypto');
const { reviewCompositeC6Attestation } = require('./composite-pg-c6-attestation');
function reviewCompositeC6NativeEvidence(context, options, native) {
  const attestation = reviewCompositeC6Attestation(context, options);
  const o = context.observation;
  const i = context.outcome.identity;
  if (!native || native.kind !== 'studio.composite.pg.c6.native-observation' || native.version !== 1 ||
      native.observedAt !== o.observedAt || native.postmasterPid !== o.postmasterPid ||
      native.processStartedAt !== o.processStartedAt || native.windowsAccount !== o.windowsAccount ||
      native.address !== o.address || native.port !== o.port ||
      native.executableSha256 !== o.executableSha256 || native.executableBytes !== i.executableBytes ||
      typeof native.executablePath !== 'string' || native.executablePath.toLowerCase() !== i.executablePath.toLowerCase() ||
      typeof native.accountSid !== 'string' || !/^S-1-5-21-(?:[0-9]+-){3}[0-9]+$/.test(native.accountSid) ||
      native.directServiceAssociationObserved !== false) {
    throw new Error('COMPOSITE_C6_NATIVE_EVIDENCE_MISMATCH');
  }
  const report = { kind: 'studio.composite.pg.c6.native-review', version: 1,
    attestationHash: attestation.reviewHash,
    nativeEvidenceHash: crypto.createHash('sha256').update(JSON.stringify(native)).digest('hex'),
    declaredNativeMatched: true, nativeEvidenceSigned: false, independentEvidenceVerified: false,
    independentTrustAnchorVerified: false, provisioningAuthorized: false, certified: false, executable: false };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}
module.exports = { reviewCompositeC6NativeEvidence };
