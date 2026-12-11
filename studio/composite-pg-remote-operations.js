'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {
  createRemoteProvisioningContract, createRemoteRehearsalContract, reviewAdministrativeEvidence, sessionSql
} = require('./composite-pg-remote-lab');
const {
  persistCompositeD5Reservation, verifyCompositeD5Consumption
} = require('./composite-pg-d5-persistence');

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sha256 = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const maxAgeMs = 60000;
const stages = Object.freeze([
  { id: 'A', operation: 'prepare', checks: ['databaseAbsent', 'rolesAbsent'] },
  { id: 'B', operation: 'prepare', checks: ['databaseClosed', 'rolesNoLogin', 'hbaBackupVerified', 'hbaOrderReviewed'] },
  { id: 'C', operation: 'prepare', checks: ['databaseClosed', 'publicAclRevoked', 'rolesNoLogin', 'hbaLoadedVerified'] },
  { id: 'D', operation: 'grant-privileges', checks: ['databaseOpenForDba', 'rolesNoLogin', 'publicAclRevoked'] },
  { id: 'E', operation: 'activate-credential', checks: ['schemaVerified', 'privilegesVerified', 'rolesNoLogin', 'hbaLoadedVerified'] },
  { id: 'F', operation: 'rehearse', checks: ['sessionVerified', 'negativeConnectionsVerified', 'rollbackPlanApproved'] }
]);
const diagnosticSql = `SELECT s.*, p.system_identifier::text AS system_identifier, s.tls_version AS effective_tls
 FROM (${sessionSql}) s CROSS JOIN pg_catalog.pg_control_system() p`;

// Configuration comes from the DBA's independent channel, never from the observed socket.
function remoteDiagnosticOptions(configuration) {
  const { profile, diagnosticUser } = configuration;
  if (typeof diagnosticUser !== 'string' || !diagnosticUser || /[\x00-\x1f]/.test(diagnosticUser) ||
      ['sbn_forge_composite_runner', 'sbn_forge_owner', 'sbn_forge_admin'].includes(diagnosticUser)) {
    throw new Error('COMPOSITE_REMOTE_DIAGNOSTIC_DBA_REQUIRED');
  }
  return Object.freeze({ ...profile.connection, database: 'postgres', user: diagnosticUser });
}

async function diagnoseRemoteTls(configuration, client) {
  const expected = remoteDiagnosticOptions(configuration);
  const { profile } = configuration;
  const options = client.connectionParameters;
  const socket = client.connection?.stream;
  if (!options || options.host !== expected.host || options.port !== expected.port ||
      options.database !== expected.database || options.user !== expected.user ||
      options.ssl?.ca !== expected.ssl.ca || options.ssl.rejectUnauthorized !== true ||
      options.ssl.checkServerIdentity !== expected.ssl.checkServerIdentity ||
      socket?.encrypted !== true || socket.authorized !== true ||
      typeof socket.getPeerCertificate !== 'function') {
    throw new Error('COMPOSITE_REMOTE_DIAGNOSTIC_TRANSPORT_INVALID');
  }
  const certificate = socket.getPeerCertificate();
  const validFrom = Date.parse(certificate?.valid_from);
  const validTo = Date.parse(certificate?.valid_to);
  const now = Date.now();
  if (!Number.isFinite(validFrom) || !Number.isFinite(validTo) || validFrom > now || validTo <= now ||
      !Buffer.isBuffer(certificate?.raw) || expected.ssl.checkServerIdentity(expected.host, certificate)) {
    throw new Error('COMPOSITE_REMOTE_DIAGNOSTIC_CERTIFICATE_INVALID');
  }
  const { rows } = await client.query(diagnosticSql);
  const row = rows?.[0];
  if (client.connection.stream !== socket || rows?.length !== 1 || row.database !== expected.database ||
      row.session_user !== expected.user || row.current_user !== expected.user ||
      row.address !== profile.target.address || row.port !== profile.target.port ||
      row.system_identifier !== profile.target.systemIdentifier || row.server_version !== profile.target.serverVersion ||
      row.in_recovery !== false || row.ssl !== true || !['TLSv1.2', 'TLSv1.3'].includes(row.effective_tls) ||
      row.effective_tls !== socket.getProtocol()) {
    throw new Error('COMPOSITE_REMOTE_DIAGNOSTIC_IDENTITY_MISMATCH');
  }
  return Object.freeze({ profileHash: profile.profileHash, certificateSha256: createHash('sha256').update(certificate.raw).digest('hex'),
    certificateValidFrom: new Date(validFrom).toISOString(), certificateValidTo: new Date(validTo).toISOString(),
    instanceMatched: true, serverVersion: row.server_version, tlsVersion: row.effective_tls, physicalOperationAuthorized: false });
}

function createRemoteOperationalDossiers(configuration) {
  const plan = createRemoteProvisioningContract(configuration.approvedCidrs);
  const activation = configuration.activationArtifactSha256 ?? null;
  if (activation !== null && !sha256(activation)) {
    throw new Error('COMPOSITE_REMOTE_ACTIVATION_ARTIFACT_INVALID');
  }
  const artifacts = [
    plan.scripts[0].sha256, createHash('sha256').update(plan.hba.join('\n') + '\n').digest('hex'),
    plan.scripts[1].sha256, plan.scripts[2].sha256, activation, digest(createRemoteRehearsalContract(configuration.profile))
  ];
  return Object.freeze(stages.map(({ id, operation, checks }, index) => Object.freeze({
    transition: id, operation, requiredChecks: Object.freeze([...checks]), predecessor: stages[index - 1]?.id ?? null,
    profileHash: configuration.profile.profileHash, artifactSha256: artifacts[index],
    reviewSqlSha256: plan.scripts[3].sha256, physicalOperationAuthorized: false
  })));
}

function bindRemoteTransition(configuration, request, now = Date.now()) {
  const dossier = createRemoteOperationalDossiers(configuration).find(item => item.transition === request.transition);
  const { profile, administrativeTrust, policyHash } = configuration;
  const evidenceHash = reviewAdministrativeEvidence(profile, request.evidence, request.evidenceSignature, administrativeTrust, now);
  if (!dossier?.artifactSha256 || request.evidence.transition !== dossier.transition ||
      request.evidence.artifactSha256 !== dossier.artifactSha256 || !sha256(request.evidence.inventorySha256) ||
      !dossier.requiredChecks.every(check => request.evidence.checks?.[check] === true) ||
      digest(request.policy ?? null) !== policyHash ||
      request.policy?.signers?.some(signer => signer.fingerprint === administrativeTrust.fingerprint) !== false) {
    throw new Error('COMPOSITE_REMOTE_TRANSITION_PRECONDITIONS');
  }
  const previous = request.previousOutcome;
  let predecessorHash = null;
  if (dossier.predecessor !== null) {
    const prior = createRemoteOperationalDossiers(configuration).find(item => item.transition === dossier.predecessor);
    predecessorHash = reviewAdministrativeEvidence(profile, previous, request.previousOutcomeSignature, administrativeTrust, now);
    if (previous.transition !== prior.transition || previous.artifactSha256 !== prior.artifactSha256 ||
        previous.status !== 'completed' || !sha256(previous.resultSha256) || !sha256(previous.recordHash) ||
        previous.observedAt > request.evidence.observedAt) {
      throw new Error('COMPOSITE_REMOTE_PREVIOUS_OUTCOME_UNSAFE');
    }
  } else if (previous !== null && previous !== undefined) {
    throw new Error('COMPOSITE_REMOTE_PREVIOUS_OUTCOME_UNEXPECTED');
  }
  const stateHash = digest({ purpose: 'forge-remote-operational-transition-v1', dossier, evidenceHash, predecessorHash });
  return Object.freeze({ dossier, stateHash, validUntil: Math.min(request.evidence.observedAt,
    previous?.observedAt ?? request.evidence.observedAt) + maxAgeMs });
}

async function reserveRemoteTransition(configuration, request) {
  const bound = bindRemoteTransition(configuration, request);
  if (!Number.isSafeInteger(request.approval?.expiresAt) || request.approval.expiresAt > bound.validUntil) {
    throw new Error('COMPOSITE_REMOTE_TRANSITION_APPROVAL_EXPIRY');
  }
  const root = configuration.ledgerRoot;
  if (typeof root !== 'string' || !path.isAbsolute(root) || await fs.realpath(root) !== root ||
      !(await fs.lstat(root)).isDirectory()) {
    throw new Error('COMPOSITE_REMOTE_OPERATIONAL_LEDGER_REQUIRED');
  }
  if (bound.dossier.predecessor) {
    await verifyCompositeD5Consumption(path.join(root, bound.dossier.predecessor),
      request.previousOutcome.authorizationId, request.previousOutcome.recordHash);
  }
  const reservation = await persistCompositeD5Reservation(path.join(root, bound.dossier.transition),
    configuration.trustDirectory, configuration.policyHash, {
      approval: request.approval, signature: request.signature,
      expectedOperation: bound.dossier.operation, expectedStateHash: bound.stateHash
    });
  return Object.freeze({ ...bound, reservation, physicalOperationAuthorized: false });
}

async function reconcileRemoteTransition(configuration, outcome, signature) {
  const dossier = createRemoteOperationalDossiers(configuration).find(item => item.transition === outcome?.transition);
  const outcomeHash = reviewAdministrativeEvidence(configuration.profile, outcome, signature, configuration.administrativeTrust);
  if (!dossier?.artifactSha256 || outcome.artifactSha256 !== dossier.artifactSha256 ||
      !['completed', 'failed', 'interrupted', 'unknown'].includes(outcome.status) ||
      !sha256(outcome.resultSha256) || !sha256(outcome.recordHash)) {
    throw new Error('COMPOSITE_REMOTE_TRANSITION_OUTCOME_INVALID');
  }
  await verifyCompositeD5Consumption(path.join(configuration.ledgerRoot, dossier.transition), outcome.authorizationId, outcome.recordHash);
  return Object.freeze({ transition: dossier.transition, outcomeHash, status: outcome.status,
    nextTransitionReviewable: outcome.status === 'completed', lockReleaseAuthorized: false, physicalOperationAuthorized: false });
}

module.exports = { remoteDiagnosticOptions, diagnoseRemoteTls, createRemoteOperationalDossiers,
  bindRemoteTransition, reserveRemoteTransition, reconcileRemoteTransition };
