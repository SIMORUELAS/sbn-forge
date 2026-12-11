'use strict';

const { createHash, createPublicKey, verify, X509Certificate } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { isIP } = require('node:net');
const { checkServerIdentity } = require('node:tls');
const { validateSystemIdentifier } = require('./composite-pg-instance-identity');
const { createCompositeD1DatabaseContract } = require('./composite-pg-d1-database');
const { createCompositeC10RehearsalContract } = require('./composite-pg-c10-rehearsal');
const { createCompositeC9Contract } = require('./composite-pg-c9-contract');
const { reviewCompositeC8Role } = require('./composite-pg-c8-contract');
const { persistCompositeD5Reservation } = require('./composite-pg-d5-persistence');

const database = 'sbn_forge_composite_test';
const owner = 'sbn_forge_owner';
const administrator = 'sbn_forge_admin';
const runner = 'sbn_forge_composite_runner';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function createRemoteLabProfile(input, caPem) {
  const { mode, host, port, address, serverVersion, systemIdentifier } = input;
  if (mode !== 'shared-remote' || input.database !== database || input.user !== runner ||
      typeof host !== 'string' || !(isIP(host) || (host.length <= 253 &&
        /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(host))) ||
      !isIP(address) || (isIP(host) && host !== address) ||
      !Number.isInteger(port) || port < 1 || port > 65535 ||
      !Number.isSafeInteger(serverVersion) || ![15, 16].includes(Math.floor(serverVersion / 10000))) {
    throw new Error('COMPOSITE_REMOTE_PROFILE_INVALID');
  }
  if (typeof caPem !== 'string' || !/^\s*-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----\s*$/.test(caPem) ||
      caPem.split('-----BEGIN CERTIFICATE-----').length !== 2) {
    throw new Error('COMPOSITE_REMOTE_CA_REQUIRED');
  }
  const ca = new X509Certificate(caPem);
  if (!ca.ca) {
    throw new Error('COMPOSITE_REMOTE_CA_REQUIRED');
  }
  const target = Object.freeze({ mode, host, port, address, serverVersion, systemIdentifier: validateSystemIdentifier(systemIdentifier),
    database, user: runner, caSha256: createHash('sha256').update(ca.raw).digest('hex') });
  return Object.freeze({ target, profileHash: digest(target), connection: Object.freeze({
    host, port, database, user: runner,
    ssl: Object.freeze({ ca: caPem, minVersion: 'TLSv1.2', rejectUnauthorized: true,
      checkServerIdentity: (_name, certificate) => checkServerIdentity(host, certificate) })
  }) });
}

const sessionSql = `SELECT current_database() AS database, session_user AS session_user,
 current_user AS current_user, host(inet_server_addr()) AS address, inet_server_port() AS port,
 current_setting('server_version_num')::integer AS server_version, pg_is_in_recovery() AS in_recovery,
 pg_backend_pid() AS backend_pid, extract(epoch FROM a.backend_start)::text AS backend_start,
 s.ssl, s.version AS tls_version
 FROM pg_catalog.pg_stat_ssl s JOIN pg_catalog.pg_stat_activity a USING (pid) WHERE s.pid = pg_backend_pid()`;

function reviewRemoteSession(profile, row, transport, administrative, trust) {
  const { evidence, signature } = administrative;
  const evidenceHash = reviewAdministrativeEvidence(profile, evidence, signature, trust);
  const target = profile.target;
  if (row?.database !== target.database || row.session_user !== target.user || row.current_user !== target.user ||
      row.address !== target.address || row.port !== target.port || row.server_version !== target.serverVersion ||
      row.in_recovery !== false || !Number.isSafeInteger(row.backend_pid) || row.backend_pid <= 0 ||
      typeof row.backend_start !== 'string' || !/^\d+(?:\.\d+)?$/.test(row.backend_start) ||
      evidence.backendPid !== row.backend_pid || evidence.backendStart !== row.backend_start ||
      evidence.database !== target.database || evidence.sessionUser !== target.user ||
      evidence.tlsVersion !== row.tls_version || row.ssl !== true || !['TLSv1.2', 'TLSv1.3'].includes(row.tls_version) ||
      transport?.authorized !== true || transport.encrypted !== true || typeof transport.getPeerCertificate !== 'function' ||
      profile.connection.ssl.checkServerIdentity(target.host, transport.getPeerCertificate())) {
    throw new Error('COMPOSITE_REMOTE_SESSION_MISMATCH');
  }
  // Caller must supply the TLS socket of the same connection used for sessionSql.
  return Object.freeze({ profileHash: profile.profileHash, backendPid: row.backend_pid, tlsVersion: row.tls_version, evidenceHash,
    physicalOperationAuthorized: false });
}

// Accept only an already connected pg client. This API does not connect or dispatch test SQL.
async function inspectRemoteSession(configuration, client, administrative) {
  const { profile, administrativeTrust } = configuration;
  const options = client.connectionParameters;
  const socket = client.connection.stream;
  if (options?.host !== profile.target.host || options.port !== profile.target.port ||
      options.database !== profile.target.database || options.user !== profile.target.user ||
      options.ssl?.ca !== profile.connection.ssl.ca || options.ssl.rejectUnauthorized !== true ||
      options.ssl.checkServerIdentity !== profile.connection.ssl.checkServerIdentity ||
      socket?.authorized !== true || socket.encrypted !== true) {
    throw new Error('COMPOSITE_REMOTE_CLIENT_MISMATCH');
  }
  const result = await client.query(sessionSql);
  if (client.connection.stream !== socket || result.rows?.length !== 1) {
    throw new Error('COMPOSITE_REMOTE_CLIENT_MISMATCH');
  }
  return reviewRemoteSession(profile, result.rows[0], socket, administrative, administrativeTrust);
}

function reviewAdministrativeEvidence(profile, evidence, signature, trust, now = Date.now()) {
  if (!evidence || evidence.purpose !== 'forge-remote-administrative-observation-v1' ||
      evidence.profileHash !== profile.profileHash || evidence.systemIdentifier !== profile.target.systemIdentifier ||
      evidence.serverVersion !== profile.target.serverVersion || evidence.inRecovery !== false ||
      evidence.address !== profile.target.address || evidence.port !== profile.target.port ||
      !Number.isSafeInteger(evidence.observedAt) || evidence.observedAt > now || now - evidence.observedAt > 60000) {
    throw new Error('COMPOSITE_REMOTE_ADMINISTRATIVE_EVIDENCE_INVALID');
  }
  const key = createPublicKey(trust.publicKey);
  const fingerprint = createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
  if (key.asymmetricKeyType !== 'ed25519' || fingerprint !== trust.fingerprint ||
      typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !verify(null, Buffer.from(JSON.stringify(evidence)), key, Buffer.from(signature, 'base64'))) {
    throw new Error('COMPOSITE_REMOTE_ADMINISTRATIVE_SIGNATURE_INVALID');
  }
  return digest(evidence);
}

function createRemoteHbaPlan(approvedCidrs) {
  if (!Array.isArray(approvedCidrs) || !approvedCidrs.length || new Set(approvedCidrs).size !== approvedCidrs.length) {
    throw new Error('COMPOSITE_REMOTE_HBA_ORIGINS_REQUIRED');
  }
  const logins = [administrator, runner].join(',');
  const roles = [owner, administrator, runner].join(',');
  const lines = approvedCidrs.map(cidr => {
    const pieces = typeof cidr === 'string' ? cidr.split('/') : [];
    const [address, prefix] = pieces;
    const family = isIP(address);
    if (pieces.length !== 2 || !family || !/^[1-9][0-9]{0,2}$/.test(prefix) ||
        Number(prefix) > (family === 4 ? 32 : 128) || /^::ffff:/i.test(address)) {
      throw new Error('COMPOSITE_REMOTE_HBA_ORIGIN_INVALID');
    }
    return `hostssl ${database} ${logins} ${cidr} scram-sha-256`;
  });
  for (const db of ['all', 'replication']) {
    lines.push(`host ${db} ${roles} 0.0.0.0/0 reject`, `host ${db} ${roles} ::/0 reject`, `local ${db} ${roles} reject`);
  }
  return Object.freeze(lines);
}

function reviewRemotePrivileges(observation) {
  const c9 = createCompositeC9Contract();
  const roleReview = reviewCompositeC8Role(observation.runner);
  if (observation.database !== database || observation.databaseOwner !== owner ||
      observation.schemaOwner !== owner || observation.ownerCanLogin !== false ||
      observation.publicDatabaseAcl !== false || observation.runnerAdministrativeExecute !== false ||
      observation.runnerSchemaCreate !== false || observation.runnerGrantOptions !== false ||
      !Object.entries(c9.policy.database).every(([key, value]) => observation.runnerDatabasePrivileges?.[key] === value)) {
    throw new Error('COMPOSITE_REMOTE_PRIVILEGES_UNSAFE');
  }
  // PUBLIC CONNECT on another database is distinct from network admission. Never change shared ACLs here.
  return Object.freeze({ roleReviewHash: roleReview.reviewHash, c9ContractHash: c9.contractHash,
    outsideDatabaseHbaVerificationRequired: true, effectivePrivilegesVerified: false, physicalOperationAuthorized: false });
}

function createRemoteProvisioningContract(approvedCidrs) {
  const filenames = ['01-closed-database.sql', '02-open-for-dba.sql', '03-schema.sql', '04-review.sql'];
  const scripts = Object.freeze(filenames.map(name => Object.freeze({ name,
    sha256: createHash('sha256').update(readFileSync(path.join(__dirname, '../scripts/sql/forge-remote', name))).digest('hex')
  })));
  const contract = { d1ContractHash: createCompositeD1DatabaseContract().contractHash,
    scripts, hba: createRemoteHbaPlan(approvedCidrs), physicalOperationAuthorized: false };
  return Object.freeze({ ...contract, contractHash: digest(contract) });
}

function createRemoteRehearsalContract(profile) {
  const rehearsal = createCompositeC10RehearsalContract();
  return Object.freeze({ profileHash: profile.profileHash, priorContractHash: rehearsal.contractHash,
    database: database, schema: 'product_hub', transaction: rehearsal.transaction,
    rollbackRequired: rehearsal.rollbackRequired, emptySchemaVerificationRequired: rehearsal.emptySchemaVerificationRequired,
    syntheticDataOnly: rehearsal.syntheticDataOnly, commitAllowed: rehearsal.commitAllowed, executable: false,
    physicalOperationAuthorized: false });
}

async function reserveRemotePreparation(configuration, request) {
  const { profile, administrativeTrust, policyHash, ledgerDirectory, trustDirectory } = configuration;
  const evidenceHash = reviewAdministrativeEvidence(profile, request.evidence, request.evidenceSignature, administrativeTrust);
  if (request.evidence.databaseAbsent !== true || request.evidence.rolesAbsent !== true ||
      digest(request.policy ?? null) !== policyHash || request.approval?.expiresAt > request.evidence.observedAt + 60000 ||
      !Array.isArray(request.evidence.conflicts) || request.evidence.conflicts.length !== 0 ||
      request.policy?.signers?.some(signer => signer.fingerprint === administrativeTrust.fingerprint) !== false) {
    throw new Error('COMPOSITE_REMOTE_PREPARATION_STATE_UNSAFE');
  }
  const contract = createRemoteProvisioningContract(configuration.approvedCidrs);
  const stateHash = digest({ purpose: 'forge-shared-remote-preparation-v1', profileHash: profile.profileHash,
    evidenceHash, provisioningContractHash: contract.contractHash });
  const reservation = await persistCompositeD5Reservation(ledgerDirectory, trustDirectory, policyHash, {
    approval: request.approval, signature: request.signature, expectedOperation: 'prepare', expectedStateHash: stateHash
  });
  return Object.freeze({ reservation, profileHash: profile.profileHash, stateHash, physicalOperationAuthorized: false });
}

module.exports = { createRemoteLabProfile, sessionSql, reviewRemoteSession, inspectRemoteSession, reviewAdministrativeEvidence,
  createRemoteHbaPlan, createRemoteProvisioningContract, createRemoteRehearsalContract, reviewRemotePrivileges, reserveRemotePreparation };
