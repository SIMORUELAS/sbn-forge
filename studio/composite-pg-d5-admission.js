'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { reviewCompositeD2Readiness } = require('./composite-pg-d2-readiness');
const { reviewCompositeD3Environment } = require('./composite-pg-d3-environment');
const { reviewCompositeD4Authorization } = require('./composite-pg-d4-authorization');
const { persistCompositeD5Reservation } = require('./composite-pg-d5-persistence');

const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const sid = value => typeof value === 'string' && /^S-1-5-21-\d+-\d+-\d+-\d+$/.test(value);

function trustedKey(role) {
  const key = crypto.createPublicKey(role.publicKey);
  const fingerprint = crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
  if (key.asymmetricKeyType !== 'ed25519' || fingerprint !== role.fingerprint) {
    throw new Error('COMPOSITE_D5_TRUST_KEY_INVALID');
  }
  return key;
}

function verify(key, value, signature) {
  if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !crypto.verify(null, Buffer.from(JSON.stringify(value)), key, Buffer.from(signature, 'base64'))) {
    throw new Error('COMPOSITE_D5_ROLE_SIGNATURE_INVALID');
  }
}

function validProviderUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      ['www.enterprisedb.com', 'get.enterprisedb.com'].includes(url.hostname);
  } catch {
    return false;
  }
}

function reviewStaging(staging, distribution, roles) {
  if (staging?.kind !== 'studio.composite.pg.d5.sealed-staging-observation' ||
      staging.observedBySid !== roles.reviewer.sid || staging.custodianSid !== roles.administrator.sid ||
      staging.runnerSid !== roles.executor.sid ||
      staging.binDirectory?.toLowerCase() !== distribution.input.inventory.binDirectory.toLowerCase() ||
      staging.fileSystem !== 'NTFS' || !Array.isArray(staging.files) ||
      staging.files.length !== distribution.libraries.files.length) {
    throw new Error('COMPOSITE_D5_STAGING_MISMATCH');
  }
  const expected = new Map(distribution.libraries.files.map(file => [file.name.toLowerCase(), file]));
  for (const file of staging.files) {
    const name = file.name?.toLowerCase();
    if (expected.get(name)?.sha256 !== file.sha256 || !hash(file.sha256)) {
      throw new Error('COMPOSITE_D5_STAGING_MISMATCH');
    }
    expected.delete(name);
  }
  return digest(staging);
}

// Invoke from an administrative process with configuration obtained outside the request and target host.
// The authoritative reservation directory belongs to that process, outside the target's rollback domain.
async function reserveCompositeD5Preparation(configuration, request) {
  const { roles, checkpointHash, ledgerDirectory, witnessDirectory, trustDirectory } = configuration;
  const principals = [roles.administrator, roles.reviewer, roles.executor];
  if (principals.some(role => !sid(role.sid)) || new Set(principals.map(role => role.sid)).size !== 3 ||
      new Set(principals.map(role => role.fingerprint)).size !== 3) {
    throw new Error('COMPOSITE_D5_ROLE_SEPARATION_REQUIRED');
  }
  const [administrator, , executor] = principals.map(trustedKey);
  const now = Date.now();
  const { distribution, staging, environment, checkpoint, policy, approval, signature } = request;
  if (!hash(checkpointHash) || digest(checkpoint) !== checkpointHash || checkpoint.version !== 1 ||
      checkpoint.purpose !== 'forge-d5-current-preparation-v1' || checkpoint.policyHash !== digest(policy) ||
      !Number.isSafeInteger(checkpoint.issuedAt) || !Number.isSafeInteger(checkpoint.expiresAt) ||
      checkpoint.issuedAt > now || checkpoint.expiresAt <= now || checkpoint.expiresAt - checkpoint.issuedAt > 900000) {
    throw new Error('COMPOSITE_D5_CURRENT_CHECKPOINT_REQUIRED');
  }
  verify(administrator, checkpoint, request.checkpointSignature);
  const provider = checkpoint.provider;
  if (!provider || !hash(provider.sha256) || provider.sha256 !== distribution.observation.packageSha256 ||
      !validProviderUrl(provider.packageUrl) || !validProviderUrl(provider.checksumUrl) ||
      provider.checksumUrl === provider.packageUrl || provider.release !== distribution.policy.requiredRelease ||
      !hash(provider.sourceEvidenceSha256)) {
    throw new Error('COMPOSITE_D5_AUTHENTICATED_PROVIDER_REFERENCE_REQUIRED');
  }
  const readiness = reviewCompositeD2Readiness(distribution.input, distribution.observation, distribution.policy,
    distribution.libraries, distribution.access, now);
  const before = reviewCompositeD3Environment(environment.inventory, environment.observation, now);
  if (!readiness.declaredReviewsMatched || !before.declaredEnvironmentMatched || before.state !== 'absent' ||
      distribution.access.accountSid !== roles.executor.sid || !Number.isSafeInteger(staging?.observedAt) ||
      staging.observedAt > now || now - staging.observedAt > 60000) {
    throw new Error('COMPOSITE_D5_PREPARATION_EVIDENCE_INVALID');
  }
  const stagingHash = reviewStaging(staging, distribution, roles);
  const stateHash = digest({ checkpointHash, distributionReviewHash: readiness.reviewHash,
    environmentReviewHash: before.reviewHash, stagingHash });
  const authorization = { policy, pinnedPolicyHash: checkpoint.policyHash, approval, signature,
    expectedOperation: 'prepare', expectedStateHash: stateHash };
  const review = reviewCompositeD4Authorization({ ...authorization, now });
  if (review.signerFingerprint !== roles.reviewer.fingerprint || review.expiresAt > checkpoint.expiresAt) {
    throw new Error('COMPOSITE_D5_INDEPENDENT_REVIEW_REQUIRED');
  }
  verify(executor, { purpose: 'forge-d5-preparation-reservation-v1', approvalHash: review.approvalHash },
    request.executorSignature);

  // Refuse storage that is writable or readable by another UID. Windows target ACLs are
  // inspected separately. Deploy this authority on a protected POSIX host with durable storage.
  if (typeof process.getuid !== 'function') {
    throw new Error('COMPOSITE_D5_EXTERNAL_AUTHORITY_REQUIRED');
  }
  const directories = [trustDirectory, ledgerDirectory, witnessDirectory];
  for (const directory of directories) {
    if (typeof directory !== 'string' || !path.isAbsolute(directory) || await fs.realpath(directory) !== directory ||
        directories.some(other => other !== directory && (
          directory.startsWith(other + path.sep) || other.startsWith(directory + path.sep)
        )) || new Set(directories).size !== directories.length) {
      throw new Error('COMPOSITE_D5_EXTERNAL_STORAGE_OVERLAP');
    }
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0) {
      throw new Error('COMPOSITE_D5_EXTERNAL_STORAGE_PERMISSIONS');
    }
  }
  async function consume(directory) {
    const receipt = await persistCompositeD5Reservation(directory, trustDirectory, checkpoint.policyHash, authorization);
    const handle = await fs.open(directory, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    return receipt;
  }
  // Commit the witness first. An interruption burns the UUID rather than retrying it.
  // Separate storage and backup domains are deployment prerequisites.
  const witness = await consume(witnessDirectory);
  const reservation = await consume(ledgerDirectory);
  return Object.freeze({ kind: 'studio.composite.pg.d5.preparation-reservation', version: 1,
    stateHash, stagingHash, reservation, witness, physicalOperationAuthorized: false, executable: false, certified: false });
}

module.exports = { reserveCompositeD5Preparation };
