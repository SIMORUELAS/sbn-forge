'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createCompositePgProvisioningPlan } = require('../studio/composite-pg-provisioning-plan');
const { validateSystemIdentifier, inspectCompositeInstanceIdentity } = require('../studio/composite-pg-instance-identity');
const { reviewCompositeAuthorization } = require('../studio/composite-pg-authorization-review');
const { prepareCompositeSecurityReview } = require('../studio/composite-pg-security-coordinator');

describe('composite PostgreSQL administrative security', () => {
  let directory;
  let options;
  let client;
  let privateKey;

  function sign() {
    options.signature = crypto.sign(null, Buffer.from(JSON.stringify(options.evidence)), privateKey).toString('base64');
  }

  beforeEach(async () => {
    directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'forge-security-')));
    const keys = crypto.generateKeyPairSync('ed25519');
    privateKey = keys.privateKey;
    const now = Date.now();
    const plan = createCompositePgProvisioningPlan();
    const executionId = crypto.randomUUID();
    options = {
      ledgerDirectory: directory,
      signerId: 'admin-test',
      expectedIdentifier: '123456789',
      executionId,
      trustPolicy: { version: 1, signers: [{
        id: 'admin-test', enabled: true, revoked: false,
        purpose: 'composite-api-integration',
        validFrom: now - 60000, validUntil: now + 60000,
        publicKey: keys.publicKey.export({ type: 'spki', format: 'pem' }),
        fingerprint: crypto.createHash('sha256').update(keys.publicKey.export({ type: 'spki', format: 'der' })).digest('hex')
      }] },
      evidence: {
        kind: 'studio.composite.pg.admin-evidence', version: 1,
        systemIdentifier: '123456789', planHash: plan.planHash,
        database: plan.target.database, role: plan.target.role, schema: plan.target.schema,
        purpose: 'composite-api-integration', disposableInstanceAttested: true,
        issuedAt: now - 1000, expiresAt: now + 30000,
        signerId: 'admin-test', authorizationId: crypto.randomUUID(), executionId,
        operation: 'transactional-fixture-rehearsal'
      }
    };
    sign();
    client = { query: jest.fn().mockResolvedValue({ rows: [{ system_identifier: '123456789' }] }) };
  });

  afterEach(async () => {
    await fs.rm(directory, { recursive: true, force: true });
  });

  test.each(['0', '-1', '01', '18446744073709551616', '', 123])('rejects invalid cluster identifier %p', value => {
    expect(() => validateSystemIdentifier(value)).toThrow('COMPOSITE_INSTANCE_IDENTIFIER_INVALID');
  });

  test('accepts maximum unsigned identifier', () => {
    expect(validateSystemIdentifier('18446744073709551615')).toBe('18446744073709551615');
  });

  test('rejects mismatched cluster', async () => {
    await expect(inspectCompositeInstanceIdentity(client, '123')).rejects.toThrow('COMPOSITE_INSTANCE_IDENTITY_MISMATCH');
  });

  test('rejects unavailable cluster identity', async () => {
    client.query.mockResolvedValue({ rows: [] });
    await expect(reviewCompositeAuthorization(client, options)).rejects.toThrow('COMPOSITE_INSTANCE_IDENTITY_UNAVAILABLE');
  });

  test.each(['database', 'role', 'schema', 'planHash', 'purpose', 'systemIdentifier'])('rejects signed wrong %s', field => {
    options.evidence[field] = 'wrong';
    sign();
    return expect(reviewCompositeAuthorization(client, options)).rejects.toThrow();
  });

  test('rejects tampered signed evidence before querying', async () => {
    options.evidence.authorizationId = crypto.randomUUID();
    await expect(reviewCompositeAuthorization(client, options)).rejects.toThrow('COMPOSITE_ADMIN_SIGNATURE_INVALID');
    expect(client.query).not.toHaveBeenCalled();
  });

  test('rejects wrong execution', async () => {
    options.executionId = crypto.randomUUID();
    await expect(reviewCompositeAuthorization(client, options)).rejects.toThrow('COMPOSITE_AUTHORIZATION_BINDING_INVALID');
  });

  test('rejects expired evidence', async () => {
    options.evidence.expiresAt = Date.now() - 1;
    sign();
    await expect(reviewCompositeAuthorization(client, options)).rejects.toThrow();
  });

  test.each(['revoked', 'disabled', 'duplicate', 'fingerprint'])('rejects invalid signer policy: %s', async mode => {
    const signer = options.trustPolicy.signers[0];
    if (mode === 'revoked') {
      signer.revoked = true;
    } else if (mode === 'disabled') {
      signer.enabled = false;
    } else if (mode === 'duplicate') {
      options.trustPolicy.signers.push({ ...signer });
    } else {
      signer.fingerprint = '0'.repeat(64);
    }
    await expect(reviewCompositeAuthorization(client, options)).rejects.toThrow();
    expect(client.query).not.toHaveBeenCalled();
  });

  test('records local reservation without granting execution and hashes report', async () => {
    const report = await prepareCompositeSecurityReview(client, options);
    const { securityReviewHash, ...payload } = report;
    expect(securityReviewHash).toBe(crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
    expect(report.localReservationRecorded).toBe(true);
    for (const flag of ['independentTrustAnchorVerified', 'disposableInstanceVerified', 'replayProtectionVerified',
      'provisioningAuthorized', 'fixtureExecutionAuthorized', 'certified', 'installationAuthorized', 'publicationAuthorized']) {
      expect(report[flag]).toBe(false);
    }
    const receipt = JSON.parse(await fs.readFile(path.join(directory, options.evidence.authorizationId + '.json'), 'utf8'));
    expect(receipt.state).toBe('RESERVED_PERMANENTLY');
    expect(receipt.executionId).toBe(options.executionId);
    await expect(prepareCompositeSecurityReview(client, options)).rejects.toThrow('COMPOSITE_AUTHORIZATION_ALREADY_RESERVED');
  });

  test('only one concurrent local reservation succeeds', async () => {
    const results = await Promise.allSettled([
      prepareCompositeSecurityReview(client, options),
      prepareCompositeSecurityReview(client, options)
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(result => result.status === 'rejected')[0].reason.message).toBe('COMPOSITE_AUTHORIZATION_ALREADY_RESERVED');
  });

  test('invalid signature never creates a reservation', async () => {
    options.signature = Buffer.alloc(64).toString('base64');
    await expect(prepareCompositeSecurityReview(client, options)).rejects.toThrow('COMPOSITE_ADMIN_SIGNATURE_INVALID');
    expect(await fs.readdir(directory)).toEqual([]);
  });
});
