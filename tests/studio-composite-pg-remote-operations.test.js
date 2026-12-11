'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { rootCertificates } = require('node:tls');
const { createRemoteLabProfile } = require('../studio/composite-pg-remote-lab');
const { remoteDiagnosticOptions, diagnoseRemoteTls, createRemoteOperationalDossiers, bindRemoteTransition,
  reserveRemoteTransition, reconcileRemoteTransition } = require('../studio/composite-pg-remote-operations');

const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sign = (key, value) => crypto.sign(null, Buffer.from(JSON.stringify(value)), key).toString('base64');
const profile = createRemoteLabProfile({ mode: 'shared-remote', database: 'sbn_forge_composite_test',
  user: 'sbn_forge_composite_runner', host: 'forge.invalid', address: '192.0.2.20', port: 5432,
  serverVersion: 160016, systemIdentifier: '123456789' }, rootCertificates[0]);

function keypair() {
  const pair = crypto.generateKeyPairSync('ed25519');
  return { privateKey: pair.privateKey, trust: { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }),
    fingerprint: crypto.createHash('sha256').update(pair.publicKey.export({ type: 'spki', format: 'der' })).digest('hex') } };
}

test('diagnostic validates its own verified socket, exact server identity and certificate lifetime', async () => {
  const configuration = { profile, diagnosticUser: 'dba_fixture' };
  const options = remoteDiagnosticOptions(configuration);
  const certificate = { raw: Buffer.from('fixture'), subjectaltname: 'DNS:forge.invalid',
    valid_from: new Date(Date.now() - 60000).toISOString(), valid_to: new Date(Date.now() + 60000).toISOString() };
  const socket = { encrypted: true, authorized: true, getProtocol: () => 'TLSv1.3', getPeerCertificate: () => certificate };
  const row = { database: options.database, session_user: options.user, current_user: options.user,
    address: profile.target.address, port: options.port, system_identifier: profile.target.systemIdentifier,
    server_version: profile.target.serverVersion, in_recovery: false, ssl: true, effective_tls: 'TLSv1.3' };
  const client = { connectionParameters: options, connection: { stream: socket },
    query: jest.fn().mockResolvedValue({ rows: [row] }) };
  await expect(diagnoseRemoteTls(configuration, client)).resolves.toMatchObject({
    instanceMatched: true, tlsVersion: 'TLSv1.3', physicalOperationAuthorized: false
  });
  expect(client.query.mock.calls[0][0]).toContain('pg_catalog.pg_control_system()');
  await expect(diagnoseRemoteTls(configuration, { ...client, query: async () => ({ rows: [{ ...row, system_identifier: '1' }] }) }))
    .rejects.toThrow('IDENTITY_MISMATCH');
  await expect(diagnoseRemoteTls(configuration, { ...client, connection: { stream: { ...socket, authorized: false } } }))
    .rejects.toThrow('TRANSPORT_INVALID');
  certificate.valid_to = new Date(Date.now() - 1000).toISOString();
  await expect(diagnoseRemoteTls(configuration, client)).rejects.toThrow('CERTIFICATE_INVALID');
  expect(() => remoteDiagnosticOptions({ profile, diagnosticUser: profile.target.user })).toThrow('DBA_REQUIRED');
});

test('requires a separately pinned activation artifact and six independent dossiers', () => {
  const dossiers = createRemoteOperationalDossiers({ profile, approvedCidrs: ['192.0.2.12/32'] });
  expect(dossiers.map(dossier => dossier.transition)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  expect(dossiers[4].artifactSha256).toBeNull();
  expect(dossiers[5]).toMatchObject({ predecessor: 'E', physicalOperationAuthorized: false });
});

test('binds each signed reservation to its phase and requires a reconciled real predecessor record', async () => {
  const admin = keypair(), reviewer = keypair(), now = Date.now();
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'forge-c2-')));
  try {
    const ledgerRoot = path.join(root, 'ledger'), trustDirectory = path.join(root, 'trust');
    await fs.mkdir(ledgerRoot);
    for (const directory of [trustDirectory, ...['A', 'B', 'C', 'D', 'E', 'F'].map(id => path.join(ledgerRoot, id))]) {
      await fs.mkdir(directory);
    }
    const policy = { version: 1, purpose: 'forge-d4-trust-v1', validFrom: now - 100, validUntil: now + 60000,
      signers: [{ id: 'reviewer', ...reviewer.trust, validFrom: now - 100, validUntil: now + 60000,
        enabled: true, revoked: false, operations: ['prepare', 'grant-privileges', 'activate-credential', 'rehearse'] }] };
    await fs.writeFile(path.join(trustDirectory, 'current-policy.json'), JSON.stringify(policy));
    const configuration = { profile, approvedCidrs: ['192.0.2.12/32'], administrativeTrust: admin.trust,
      ledgerRoot, trustDirectory, policyHash: digest(policy), activationArtifactSha256: 'd'.repeat(64) };
    const [a, b, ...rest] = createRemoteOperationalDossiers(configuration);
    const base = { purpose: 'forge-remote-administrative-observation-v1', profileHash: profile.profileHash,
      systemIdentifier: profile.target.systemIdentifier, serverVersion: profile.target.serverVersion,
      address: profile.target.address, port: profile.target.port, inRecovery: false, observedAt: now };
    function request(dossier, previousOutcome) {
      const evidence = { ...base, transition: dossier.transition, artifactSha256: dossier.artifactSha256,
        inventorySha256: 'a'.repeat(64), checks: Object.fromEntries(dossier.requiredChecks.map(check => [check, true])) };
      return { transition: dossier.transition, evidence, evidenceSignature: sign(admin.privateKey, evidence), policy,
        previousOutcome, previousOutcomeSignature: previousOutcome && sign(admin.privateKey, previousOutcome) };
    }
    function authorize(input) {
      const bound = bindRemoteTransition(configuration, input);
      const approval = { version: 1, purpose: 'forge-d4-operation-v1', resource: 'forge-cluster-55439',
        policyHash: configuration.policyHash, authorizationId: crypto.randomUUID(), signerId: 'reviewer',
        operation: bound.dossier.operation, stateHash: bound.stateHash, issuedAt: now, expiresAt: now + 30000 };
      return { ...input, approval, signature: sign(reviewer.privateKey, approval) };
    }
    const aRequest = authorize(request(a));
    const forged = { ...base, transition: 'A', artifactSha256: a.artifactSha256, status: 'completed',
      authorizationId: aRequest.approval.authorizationId, recordHash: 'b'.repeat(64), resultSha256: 'c'.repeat(64) };
    await expect(reserveRemoteTransition(configuration, authorize(request(b, forged)))).rejects.toThrow();
    const reserved = await reserveRemoteTransition(configuration, aRequest);
    expect(reserved.physicalOperationAuthorized).toBe(false);
    const completed = { ...forged, recordHash: reserved.reservation.recordHash };
    const interrupted = { ...completed, status: 'interrupted' };
    await expect(reconcileRemoteTransition(configuration, interrupted, sign(admin.privateKey, interrupted)))
      .resolves.toMatchObject({ nextTransitionReviewable: false, lockReleaseAuthorized: false });
    expect(() => bindRemoteTransition(configuration, request(b, interrupted))).toThrow('PREVIOUS_OUTCOME_UNSAFE');
    const bRequest = authorize(request(b, completed));
    await expect(reserveRemoteTransition(configuration, { ...bRequest, approval: aRequest.approval, signature: aRequest.signature }))
      .rejects.toThrow('APPROVAL_INVALID');
    const bReservation = await reserveRemoteTransition(configuration, bRequest);
    expect(bReservation.physicalOperationAuthorized).toBe(false);
    await expect(reserveRemoteTransition(configuration, bRequest)).rejects.toMatchObject({ code: 'EEXIST' });
    const completedOutcome = ({ dossier, reservation }) => ({ ...base, transition: dossier.transition,
      artifactSha256: dossier.artifactSha256, status: 'completed', authorizationId: reservation.authorizationId,
      recordHash: reservation.recordHash, resultSha256: 'e'.repeat(64) });
    let preceding = completedOutcome(bReservation);
    for (const dossier of rest) {
      const result = await reserveRemoteTransition(configuration, authorize(request(dossier, preceding)));
      expect(result.physicalOperationAuthorized).toBe(false);
      preceding = completedOutcome(result);
      await expect(reconcileRemoteTransition(configuration, preceding, sign(admin.privateKey, preceding)))
        .resolves.toMatchObject({ transition: dossier.transition, lockReleaseAuthorized: false });
    }
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
