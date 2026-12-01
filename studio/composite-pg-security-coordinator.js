'use strict';

const crypto = require('node:crypto');
const { reviewCompositeAuthorization } = require('./composite-pg-authorization-review');
const { reserveCompositeAuthorization } = require('./composite-pg-authorization-ledger');

async function prepareCompositeSecurityReview(client, options = {}) {
  const { ledgerDirectory, ...authorizationOptions } = options;
  const review = await reviewCompositeAuthorization(client, authorizationOptions);
  const reservation = await reserveCompositeAuthorization(ledgerDirectory, review);
  if (reservation.authorizationId !== review.authorizationId ||
      reservation.executionId !== review.executionId ||
      reservation.reviewHash !== review.reviewHash ||
      reservation.state !== 'RESERVED_PERMANENTLY') {
    throw new Error('COMPOSITE_SECURITY_RESERVATION_MISMATCH');
  }
  const report = {
    kind: 'studio.composite.pg.security-review',
    version: 1,
    authorizationId: review.authorizationId,
    executionId: review.executionId,
    planHash: review.planHash,
    reviewHash: review.reviewHash,
    reservationHash: crypto.createHash('sha256').update(JSON.stringify(reservation)).digest('hex'),
    localReservationRecorded: true,
    independentTrustAnchorVerified: false,
    disposableInstanceVerified: false,
    replayProtectionVerified: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false,
    certified: false,
    installationAuthorized: false,
    publicationAuthorized: false
  };
  return Object.freeze({
    ...report,
    securityReviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex')
  });
}

module.exports = { prepareCompositeSecurityReview };
