'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function reserveCompositeAuthorization(directory, review) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory) ||
      !review || typeof review.authorizationId !== 'string' ||
      !UUID.test(review.authorizationId) || typeof review.executionId !== 'string' ||
      !UUID.test(review.executionId) || review.kind !== 'studio.composite.pg.authorization-review' ||
      review.version !== 1 || review.signatureVerified !== true || review.identifierMatched !== true ||
      !Number.isSafeInteger(review.expiresAt) || review.expiresAt <= Date.now()) {
    throw new Error('COMPOSITE_RESERVATION_INVALID');
  }
  const { reviewHash, ...payload } = review;
  if (crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex') !== reviewHash) {
    throw new Error('COMPOSITE_RESERVATION_HASH_INVALID');
  }
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(directory) !== path.resolve(directory)) {
    throw new Error('COMPOSITE_LEDGER_DIRECTORY_INVALID');
  }
  const receipt = {
    kind: 'studio.composite.pg.authorization-reservation',
    version: 1,
    authorizationId: review.authorizationId,
    executionId: review.executionId,
    reviewHash,
    reservedAt: Date.now(),
    state: 'RESERVED_PERMANENTLY',
    independentTrustAnchorVerified: false,
    replayProtectionVerified: false,
    fixtureExecutionAuthorized: false,
    provisioningAuthorized: false,
    installationAuthorized: false,
    publicationAuthorized: false
  };
  if (receipt.reservedAt >= review.expiresAt) {
    throw new Error('COMPOSITE_AUTHORIZATION_EXPIRED');
  }
  let handle;
  try {
    handle = await fs.open(path.join(directory, receipt.authorizationId + '.json'), 'wx', 0o600);
  } catch (error) {
    if (error.code === 'EEXIST') {
      throw new Error('COMPOSITE_AUTHORIZATION_ALREADY_RESERVED');
    }
    throw error;
  }
  try {
    await handle.writeFile(JSON.stringify(receipt), 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  return Object.freeze(receipt);
}

module.exports = { reserveCompositeAuthorization };
