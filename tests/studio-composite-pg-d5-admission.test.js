'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

jest.mock('../studio/composite-pg-d2-readiness', () => ({
  reviewCompositeD2Readiness: () => ({ declaredReviewsMatched: true, reviewHash: 'distribution' })
}));
jest.mock('../studio/composite-pg-d3-environment', () => ({
  reviewCompositeD3Environment: () => ({ state: 'absent', declaredEnvironmentMatched: true, reviewHash: 'environment' })
}));

const { reserveCompositeD5Preparation } = require('../studio/composite-pg-d5-admission');

const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sign = (key, value) => crypto.sign(null, Buffer.from(JSON.stringify(value)), key).toString('base64');

function role(number) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { privateKey, profile: {
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
    fingerprint: crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex'),
    sid: 'S-1-5-21-10-20-30-' + number
  } };
}

let root, config, request;
beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'd5-admission-')));
  const administrator = role(1), reviewer = role(2), executor = role(3);
  const roles = { administrator: administrator.profile, reviewer: reviewer.profile, executor: executor.profile };
  const now = Date.now();
  const validFrom = now - 1000, validUntil = now + 60000;
  const policy = { version: 1, purpose: 'forge-d4-trust-v1', validFrom, validUntil, signers: [{
    id: 'reviewer', ...roles.reviewer, enabled: true, revoked: false, validFrom, validUntil, operations: ['prepare']
  }] };
  const sha256 = 'a'.repeat(64);
  const checkpoint = { version: 1, purpose: 'forge-d5-current-preparation-v1', policyHash: digest(policy),
    issuedAt: validFrom, expiresAt: validUntil, provider: { sha256, release: '15.20',
      packageUrl: 'https://get.enterprisedb.com/example.zip',
      checksumUrl: 'https://www.enterprisedb.com/example-checksum', sourceEvidenceSha256: 'b'.repeat(64) } };
  const checkpointHash = digest(checkpoint);
  const binDirectory = 'C:\\staging\\bin';
  const files = [{ name: 'postgres.exe', sha256 }];
  const staging = { kind: 'studio.composite.pg.d5.sealed-staging-observation', observedBySid: roles.reviewer.sid,
    custodianSid: roles.administrator.sid, runnerSid: roles.executor.sid, fileSystem: 'NTFS',
    observedAt: now, binDirectory, files };
  const stateHash = digest({ checkpointHash, distributionReviewHash: 'distribution',
    environmentReviewHash: 'environment', stagingHash: digest(staging) });
  const approval = { version: 1, purpose: 'forge-d4-operation-v1', policyHash: digest(policy),
    resource: 'forge-cluster-55439', operation: 'prepare', authorizationId: crypto.randomUUID(), stateHash,
    signerId: 'reviewer', issuedAt: now, expiresAt: validUntil };
  config = { roles, checkpointHash, trustDirectory: path.join(root, 'trust'),
    ledgerDirectory: path.join(root, 'ledger'), witnessDirectory: path.join(root, 'witness') };
  for (const directory of [config.trustDirectory, config.ledgerDirectory, config.witnessDirectory]) {
    await fs.mkdir(directory, { mode: 0o700 });
  }
  await fs.writeFile(path.join(config.trustDirectory, 'current-policy.json'), JSON.stringify(policy), { mode: 0o600 });
  request = { checkpoint, checkpointSignature: sign(administrator.privateKey, checkpoint), policy, approval,
    signature: sign(reviewer.privateKey, approval), executorSignature: sign(executor.privateKey, {
      purpose: 'forge-d5-preparation-reservation-v1', approvalHash: digest(approval)
    }), staging, environment: {}, distribution: {
      input: { inventory: { binDirectory } }, observation: { packageSha256: sha256 },
      policy: { requiredRelease: '15.20' }, libraries: { files }, access: { accountSid: roles.executor.sid }
    } };
});
afterEach(async () => fs.rm(root, { recursive: true, force: true }));

const posixTest = typeof process.getuid === 'function' ? test : test.skip;

posixTest('commits one winner, protects against rollback of either store, and keeps physical operations blocked', async () => {
  const results = await Promise.allSettled([0, 1].map(() => reserveCompositeD5Preparation(config, request)));
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.find(result => result.status === 'fulfilled').value).toMatchObject({
    physicalOperationAuthorized: false, reservation: { consumptionRecorded: true }, witness: { consumptionRecorded: true }
  });
  for (const directory of [config.ledgerDirectory, config.witnessDirectory]) {
    expect(await fs.readdir(directory)).toHaveLength(2);
    const backup = directory + '-backup';
    await fs.rename(directory, backup);
    await fs.mkdir(directory, { mode: 0o700 });
    await expect(reserveCompositeD5Preparation(config, request)).rejects.toMatchObject({ code: 'EEXIST' });
    await fs.rm(directory, { recursive: true });
    await fs.rename(backup, directory);
  }
});

posixTest('keeps the witness when the ledger cannot commit', async () => {
  await fs.writeFile(path.join(config.ledgerDirectory, 'unknown'), 'legacy');
  await expect(reserveCompositeD5Preparation(config, request)).rejects.toThrow('LEGACY_OR_UNKNOWN_ENTRY');
  expect(await fs.readdir(config.witnessDirectory)).toHaveLength(2);
  await expect(reserveCompositeD5Preparation(config, request)).rejects.toMatchObject({ code: 'EEXIST' });
});

test.each([
  ['stale checkpoint', (_config, req) => { req.checkpoint.expiresAt = 1; }, 'CURRENT_CHECKPOINT_REQUIRED'],
  ['unmatched checksum', (_config, req) => { req.distribution.observation.packageSha256 = 'c'.repeat(64); }, 'PROVIDER_REFERENCE_REQUIRED'],
  ['untrusted staged binary', (_config, req) => { req.staging.files = [{ name: 'postgres.exe', sha256: 'c'.repeat(64) }]; }, 'STAGING_MISMATCH'],
  ['shared identity', cfg => { cfg.roles.executor.sid = cfg.roles.reviewer.sid; }, 'ROLE_SEPARATION_REQUIRED'],
  ['invalid executor proof', (_config, req) => { req.executorSignature = req.signature; }, 'ROLE_SIGNATURE_INVALID']
])('rejects %s without consuming', async (_name, change, error) => {
  change(config, request);
  await expect(reserveCompositeD5Preparation(config, request)).rejects.toThrow(error);
  expect(await fs.readdir(config.witnessDirectory)).toEqual([]);
});
