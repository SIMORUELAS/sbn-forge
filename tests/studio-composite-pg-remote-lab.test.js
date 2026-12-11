'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { rootCertificates } = require('node:tls');
const { persistCompositeD5Reservation } = require('../studio/composite-pg-d5-persistence');
const { createRemoteRehearsalContract } = require('../studio/composite-pg-remote-lab');
const { createCompositeC10ConnectionContract } = require('../studio/composite-pg-c10-connection');
const { createCompositeC8Contract } = require('../studio/composite-pg-c8-contract');
const {
  createRemoteLabProfile, sessionSql, reviewRemoteSession, reviewAdministrativeEvidence,
  createRemoteHbaPlan, createRemoteProvisioningContract, reviewRemotePrivileges, reserveRemotePreparation
} = require('../studio/composite-pg-remote-lab');

const input = {
  mode: 'shared-remote', host: 'fixture.invalid', port: 5432, address: '192.0.2.10',
  serverVersion: 160016, systemIdentifier: '1234567890123456',
  database: 'sbn_forge_composite_test', user: 'sbn_forge_composite_runner'
};
const profile = createRemoteLabProfile(input, rootCertificates[0]);
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sign = (key, value) => crypto.sign(null, Buffer.from(JSON.stringify(value)), key).toString('base64');

function keys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }), privateKey,
    fingerprint: crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex')
  };
}

test.each([150020, 160016])('configures PostgreSQL %s with a pinned CA and hostname verification', serverVersion => {
  const result = createRemoteLabProfile({ ...input, serverVersion }, rootCertificates[0]);
  expect(result.connection.ssl).toMatchObject({ rejectUnauthorized: true, minVersion: 'TLSv1.2' });
  expect(result.connection).not.toHaveProperty('password');
  expect(result.connection.ssl.checkServerIdentity('other.invalid', { subjectaltname: 'DNS:other.invalid' }))
    .toMatchObject({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
});

test.each([
  { mode: 'dedicated-local' }, { database: 'sbn_portal_test' }, { user: 'postgres' },
  { serverVersion: 170001 }, { host: 'postgresql://fixture.invalid' }
])('rejects a mismatched target %p', change => {
  expect(() => createRemoteLabProfile({ ...input, ...change }, rootCertificates[0])).toThrow('PROFILE_INVALID');
});

test('requires a CA and rejects unauthorized, wrong-session and wrong-certificate fixtures', () => {
  expect(() => createRemoteLabProfile(input, undefined)).toThrow('CA_REQUIRED');
  const row = { database: input.database, session_user: input.user, current_user: input.user,
    address: input.address, port: input.port, server_version: input.serverVersion,
    in_recovery: false, backend_pid: 31, backend_start: '1760000000.000000', ssl: true, tls_version: 'TLSv1.3' };
  const socket = { authorized: true, encrypted: true, getPeerCertificate: () => ({ subjectaltname: 'DNS:fixture.invalid' }) };
  const trust = keys();
  const evidence = { purpose: 'forge-remote-administrative-observation-v1', profileHash: profile.profileHash,
    systemIdentifier: input.systemIdentifier, serverVersion: input.serverVersion, address: input.address, port: input.port,
    observedAt: Date.now(), inRecovery: false, backendPid: row.backend_pid, backendStart: row.backend_start,
    database: input.database, sessionUser: input.user, tlsVersion: row.tls_version };
  const admin = { evidence, signature: sign(trust.privateKey, evidence) };
  expect(reviewRemoteSession(profile, row, socket, admin, trust)).toMatchObject({ backendPid: 31, physicalOperationAuthorized: false });
  expect(() => reviewRemoteSession(profile, row, { ...socket, authorized: false }, admin, trust)).toThrow('SESSION_MISMATCH');
  expect(() => reviewRemoteSession(profile, { ...row, ssl: false }, socket, admin, trust)).toThrow('SESSION_MISMATCH');
  expect(() => reviewRemoteSession(profile, { ...row, database: 'sbn_portal_test' }, socket, admin, trust)).toThrow('SESSION_MISMATCH');
  expect(() => reviewRemoteSession(profile, { ...row, current_user: 'postgres' }, socket, admin, trust)).toThrow('SESSION_MISMATCH');
  expect(() => reviewRemoteSession(profile, { ...row, backend_start: '1.0' }, socket, admin, trust)).toThrow('SESSION_MISMATCH');
  expect(sessionSql).not.toContain('pg_control_system');
});

test('orders restricted TLS allows before the role-specific network and local denies', () => {
  const plan = createRemoteHbaPlan(['192.0.2.11/32', '2001:db8::10/128']);
  expect(plan[0]).toBe('hostssl sbn_forge_composite_test sbn_forge_admin,sbn_forge_composite_runner 192.0.2.11/32 scram-sha-256');
  expect(plan.slice(2)).toHaveLength(6);
  expect(plan.slice(2).every(line => line.includes('sbn_forge_owner') && line.endsWith('reject'))).toBe(true);
  expect(plan.join('\n')).not.toContain('sbn_portal_test');
  expect(() => createRemoteHbaPlan(['0.0.0.0/0'])).toThrow('ORIGIN_INVALID');
  expect(() => createRemoteHbaPlan(['10.0.0.5/32\ntrust'])).toThrow('ORIGIN_INVALID');
});

test('reuses C8 role and C9 database privilege checks with a stricter remote schema boundary', () => {
  const c8 = createCompositeC8Contract();
  const observation = { database: input.database, databaseOwner: 'sbn_forge_owner', schemaOwner: 'sbn_forge_owner',
    ownerCanLogin: false, publicDatabaseAcl: false, runnerAdministrativeExecute: false, runnerSchemaCreate: false,
    runnerGrantOptions: false, runnerDatabasePrivileges: { CONNECT: true, CREATE: false, TEMPORARY: false },
    runner: { role: input.user, attributes: c8.attributes, memberships: [], members: [], passwordAbsent: true } };
  expect(reviewRemotePrivileges(observation)).toMatchObject({ outsideDatabaseHbaVerificationRequired: true });
  expect(() => reviewRemotePrivileges({ ...observation, runnerAdministrativeExecute: true })).toThrow('PRIVILEGES_UNSAFE');
  expect(() => reviewRemotePrivileges({ ...observation, runner: { ...observation.runner, memberships: ['pg_monitor'] } }))
    .toThrow('ROLE_STATE_MISMATCH');
});

test('binds independent administrator evidence and admits one signed reservation on a real fixture ledger', async () => {
  const admin = keys(), reviewer = keys(), now = Date.now();
  const evidence = { purpose: 'forge-remote-administrative-observation-v1', profileHash: profile.profileHash,
    systemIdentifier: input.systemIdentifier, serverVersion: input.serverVersion, address: input.address, port: input.port,
    observedAt: now, databaseAbsent: true, rolesAbsent: true, conflicts: [], inRecovery: false };
  const evidenceSignature = sign(admin.privateKey, evidence);
  const evidenceHash = reviewAdministrativeEvidence(profile, evidence, evidenceSignature, admin, now);
  expect(() => reviewAdministrativeEvidence(profile, { ...evidence, systemIdentifier: '44' }, evidenceSignature, admin, now))
    .toThrow('EVIDENCE_INVALID');
  expect(() => reviewAdministrativeEvidence(profile, evidence, evidenceSignature, admin, now + 60001))
    .toThrow('EVIDENCE_INVALID');
  const policy = { version: 1, purpose: 'forge-d4-trust-v1', validFrom: now - 5000, validUntil: now + 60000,
    signers: [{ id: 'reviewer', publicKey: reviewer.publicKey, fingerprint: reviewer.fingerprint, enabled: true,
      revoked: false, validFrom: now - 5000, validUntil: now + 60000, operations: ['prepare'] }] };
  const approvedCidrs = ['192.0.2.11/32'];
  const approval = { version: 1, purpose: 'forge-d4-operation-v1', policyHash: digest(policy), resource: 'forge-cluster-55439',
    operation: 'prepare', stateHash: digest({ purpose: 'forge-shared-remote-preparation-v1', profileHash: profile.profileHash,
      evidenceHash, provisioningContractHash: createRemoteProvisioningContract(approvedCidrs).contractHash }),
    authorizationId: crypto.randomUUID(), signerId: 'reviewer', issuedAt: now, expiresAt: now + 30000 };
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'forge-remote-')));
  try {
    const config = { profile, approvedCidrs, administrativeTrust: admin, policyHash: digest(policy),
      ledgerDirectory: path.join(root, 'ledger'), trustDirectory: path.join(root, 'trust') };
    await fs.mkdir(config.ledgerDirectory);
    await fs.mkdir(config.trustDirectory);
    await fs.writeFile(path.join(config.trustDirectory, 'current-policy.json'), JSON.stringify(policy));
    const request = { evidence, evidenceSignature, policy, approval, signature: sign(reviewer.privateKey, approval) };
    await expect(reserveRemotePreparation({ ...config, approvedCidrs: ['192.0.2.12/32'] }, request))
      .rejects.toThrow('APPROVAL_INVALID');
    const localDirectory = path.join(root, 'local');
    await fs.mkdir(localDirectory);
    const localState = createCompositeC10ConnectionContract().contractHash;
    const localApproval = { ...approval, stateHash: localState, authorizationId: crypto.randomUUID() };
    const localRequest = { ...request, approval: localApproval, signature: sign(reviewer.privateKey, localApproval) };
    await expect(reserveRemotePreparation(config, localRequest)).rejects.toThrow('APPROVAL_INVALID');
    await expect(persistCompositeD5Reservation(localDirectory, config.trustDirectory, config.policyHash, {
      ...request, expectedOperation: 'prepare', expectedStateHash: localState
    })).rejects.toThrow('APPROVAL_INVALID');
    expect(await fs.readdir(localDirectory)).toEqual([]);
    expect(await fs.readdir(config.ledgerDirectory)).toEqual([]);
    await expect(persistCompositeD5Reservation(localDirectory, config.trustDirectory, config.policyHash, {
      ...localRequest, expectedOperation: 'prepare', expectedStateHash: localState
    })).resolves.toMatchObject({ consumptionRecorded: true, physicalOperationAuthorized: false });
    const results = await Promise.allSettled([reserveRemotePreparation(config, request), reserveRemotePreparation(config, request)]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'fulfilled').value)
      .toMatchObject({ physicalOperationAuthorized: false, reservation: { consumptionRecorded: true } });
    expect(await fs.readdir(config.ledgerDirectory)).toHaveLength(2);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('D9 contract inherits rollback without allowing the local executor to run remotely', () => {
  expect(createRemoteRehearsalContract(profile)).toMatchObject({ database: input.database,
    schema: 'product_hub', rollbackRequired: true, syntheticDataOnly: true, commitAllowed: false, executable: false });
});
