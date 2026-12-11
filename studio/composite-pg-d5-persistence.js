'use strict';

const { constants } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { reviewCompositeD4Authorization, operations } = require('./composite-pg-d4-authorization');
const { reviewCompositeD4Reconciliation } = require('./composite-pg-d4-coordinator');

const lockName = 'forge-cluster-55439.lock';
const authorizationFile = /^authorization-([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.json$/;
const recordLimit = 1048576;
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const consumptionName = id => 'authorization-' + id + '.json';

async function readRegular(file) {
  const before = await fs.lstat(file);
  if (!before.isFile() || before.nlink !== 1 || before.size > recordLimit) {
    throw new Error('COMPOSITE_D5_UNSAFE_RECORD');
  }
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== before.dev || opened.ino !== before.ino ||
        opened.size !== before.size) {
      throw new Error('COMPOSITE_D5_UNSAFE_RECORD');
    }
    const buffer = Buffer.alloc(opened.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) {break;}
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (offset !== opened.size || after.nlink !== 1 || after.size !== opened.size ||
        after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) {
      throw new Error('COMPOSITE_D5_UNSAFE_RECORD');
    }
    return JSON.parse(buffer.toString('utf8', 0, offset));
  } finally {
    await handle.close();
  }
}

async function checkDirectory(directory) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || path.normalize(directory) !== directory ||
      await fs.realpath(directory) !== directory || !(await fs.lstat(directory)).isDirectory()) {
    throw new Error('COMPOSITE_D5_UNSAFE_DIRECTORY');
  }
}

function isWithin(parent, child) {
  const relative = path.relative(parent, child);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

function validateRecord(record, name) {
  if (!record || record.version !== 1 || typeof record.authorizationId !== 'string' ||
      authorizationFile.exec(name)?.[1] !== record.authorizationId || !operations.includes(record.operation) ||
      typeof record.reviewHash !== 'string' || !/^[a-f0-9]{64}$/.test(record.reviewHash)) {
    throw new Error('COMPOSITE_D5_INVALID_CONSUMPTION');
  }
}

async function writeExclusive(file, record) {
  const handle = await fs.open(file, 'wx', 0o600);
  try {
    await handle.writeFile(JSON.stringify(record), 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

// These filesystem primitives require operator-controlled directories. They never grant physical admission.
async function persistCompositeD5Reservation(directory, trustDirectory, pinnedPolicyHash, request) {
  await checkDirectory(directory);
  await checkDirectory(trustDirectory);
  if (isWithin(directory, trustDirectory) || isWithin(trustDirectory, directory)) {
    throw new Error('COMPOSITE_D5_STORAGE_OVERLAP');
  }
  const policyPath = path.join(trustDirectory, 'current-policy.json');
  const policy = await readRegular(policyPath);
  const review = reviewCompositeD4Authorization({
    policy, pinnedPolicyHash, approval: request.approval, signature: request.signature,
    expectedOperation: request.expectedOperation, expectedStateHash: request.expectedStateHash
  });
  const record = {
    version: 1, authorizationId: review.authorizationId, operation: review.operation, reviewHash: review.reviewHash
  };
  await writeExclusive(path.join(directory, lockName), record);
  // The lock survives interruption and every failure after this point.
  for (const name of await fs.readdir(directory)) {
    if (name === lockName) {continue;}
    if (!authorizationFile.test(name)) {throw new Error('COMPOSITE_D5_LEGACY_OR_UNKNOWN_ENTRY');}
    validateRecord(await readRegular(path.join(directory, name)), name);
  }
  const current = await readRegular(policyPath);
  if (digest(current) !== pinnedPolicyHash || Date.now() >= review.expiresAt) {
    throw new Error('COMPOSITE_D5_POLICY_OR_APPROVAL_CHANGED');
  }
  await writeExclusive(path.join(directory, consumptionName(review.authorizationId)), record);
  return Object.freeze({
    kind: 'studio.composite.pg.d5.reservation-receipt', version: 1, recordHash: digest(record),
    authorizationId: review.authorizationId, lockRetained: true, consumptionRecorded: true,
    independentTrustAnchorVerified: false, protectedLedgerVerified: false,
    physicalOperationAuthorized: false, executable: false, certified: false
  });
}

async function readConsumption(file, name) {
  try {
    const record = await readRegular(file);
    validateRecord(record, name);
    return record;
  } catch (error) {
    if (error.code !== 'ENOENT') { throw error; }
    return null;
  }
}

async function reviewCompositeD5PersistedReconciliation(directory, historicalRequest, recovery) {
  await checkDirectory(directory);
  const lockPath = path.join(directory, lockName);
  const lock = await readRegular(lockPath);
  const name = consumptionName(lock?.authorizationId);
  validateRecord(lock, name);
  const consumptionPath = path.join(directory, name);
  const consumption = await readConsumption(consumptionPath, name);
  const review = reviewCompositeD4Reconciliation(historicalRequest, {
    ...recovery, lock, consumption, now: Date.now()
  });
  if (digest(await readRegular(lockPath)) !== digest(lock)) {
    throw new Error('COMPOSITE_D5_LOCK_CHANGED');
  }
  if (digest(await readConsumption(consumptionPath, name)) !== digest(consumption)) {
    throw new Error('COMPOSITE_D5_CONSUMPTION_CHANGED');
  }
  return Object.freeze({
    kind: 'studio.composite.pg.d5.persisted-reconciliation', version: 1,
    reconciliationReviewHash: review.reviewHash, blockers: review.blockers, lockReleaseAuthorized: false,
    physicalOperationAuthorized: false, executable: false, certified: false
  });
}

async function verifyCompositeD5Consumption(directory, authorizationId, recordHash) {
  await checkDirectory(directory);
  const name = typeof authorizationId === 'string' && consumptionName(authorizationId);
  if (!name || !authorizationFile.test(name)) {
    throw new Error('COMPOSITE_D5_INVALID_CONSUMPTION');
  }
  const record = await readConsumption(path.join(directory, name), name);
  const lock = await readRegular(path.join(directory, lockName));
  if (!record || digest(record) !== recordHash || digest(lock) !== recordHash) {
    throw new Error('COMPOSITE_D5_INVALID_CONSUMPTION');
  }
  return true;
}

function reserveCompositeD5Physical() {
  throw new Error('COMPOSITE_D5_PHYSICAL_ADMISSION_DISABLED');
}

module.exports = { persistCompositeD5Reservation, reviewCompositeD5PersistedReconciliation, verifyCompositeD5Consumption, reserveCompositeD5Physical };
