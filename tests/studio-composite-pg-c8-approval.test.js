'use strict';
const crypto = require('node:crypto');
const { createCompositeC5OperationScope, reviewCompositeC5ScopedApproval } = require('../studio/composite-pg-c5-scoped-approval');
const { reviewCompositeC5Initialization, reviewCompositeC5InitializationOutcome } = require('../studio/composite-pg-c5-initialization-admission');
const { reviewCompositeC5StartupAdmission } = require('../studio/composite-pg-c5-startup-admission');
const { reviewCompositeC6Identity } = require('../studio/composite-pg-c6-identity-review');
function fixture(operation = 'prepare', suppliedInput, now = 100000) {
  const input = suppliedInput || { administrativeInventory: { rootDirectory: 'C:\\SBN_FORGE_TEST',
    accountExists: false, accountEnabled: null, dataExists: false, evidenceExists: false,
    directories: ['', 'logs', 'security', 'security\\trust', 'security\\ledger', 'evidence',
      'evidence\\environment', 'evidence\\identity', 'evidence\\provisioning', 'evidence\\certification']
      .map(name => ({ name, exists: false, reparsePoint: false, isDirectory: false })) } };
  const scope = createCompositeC5OperationScope(operation, input);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const signer = { id: 'admin', purpose: scope.purpose, enabled: true, revoked: false,
    validFrom: now - 1000, validUntil: now + 100000,
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }) };
  const approval = { version: 2, purpose: scope.purpose, authorizationId: crypto.randomUUID(),
    operation: scope.operation, stateHash: scope.stateHash, signerId: signer.id, issuedAt: now, expiresAt: now + 60000 };
  return { input, privateKey, options: { approval, signer, now,
    pinnedFingerprint: crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex'),
    signature: crypto.sign(null, Buffer.from(JSON.stringify(approval)), privateKey).toString('base64') } };
}
function ready() {
  const input = fixture().input;
  const binaries = ['postgres.exe', 'initdb.exe', 'pg_ctl.exe', 'pg_controldata.exe', 'psql.exe', 'pg_isready.exe']
    .map(name => ({ name, bytes: 100, sha256: 'a'.repeat(64) }));
  const binDirectory = 'C:\\PostgreSQL\\15\\bin';
  input.inventory = { binDirectory, binaries };
  input.reference = { binDirectory, binaries, release: '15.1', packageSha256: 'b'.repeat(64) };
  input.portObservation = { address: '127.0.0.1', port: 55439, inUse: false };
  Object.assign(input.administrativeInventory, { accountExists: true, accountEnabled: false, evidenceExists: true });
  input.administrativeInventory.directories.forEach(entry => { entry.exists = true; entry.isDirectory = true; });
  return input;
}

function setup(now = 100000) {
  const { input, options } = fixture('initialize', ready(), now);
  const approval = reviewCompositeC5ScopedApproval('initialize', input, options);
  const transition = { authorizationId: approval.authorizationId, approvalReviewHash: approval.reviewHash,
    planHash: approval.stateHash, observedAt: options.now, dataDirectory: 'C:\\SBN_FORGE_TEST\\data',
    createdByAdministrator: true, empty: true, reparsePoint: false, portInUse: false,
    windowsAccount: 'SBNForgePgTest', accountEnabled: true, runnerRootMutationObserved: false,
    runnerLedgerMutationObserved: false, runnerDataWriteObserved: true };
  return { input, options, transition };
}

function startupSetup(now = 100000) {
  const initial = setup(now);
  const admission = reviewCompositeC5Initialization(initial.input, initial.options, initial.transition, now);
  const initialization = { planHash: admission.planHash, exitCode: 0, dataDirectoryCreated: true, systemIdentifier: '123456789' };
  const history = { options: initial.options, transition: initial.transition,
    outcome: { ...initialization, admittedAt: now, admissionHash: admission.admissionHash,
      interrupted: false, pgVersion: '15', clusterState: 'shut down', postmasterPresent: false } };
  const input = { initialInput: initial.input, initialization,
    observation: { dataExists: true, reparsePoint: false, portInUse: false, postmasterPresent: false,
      pgVersion: '15', clusterState: 'shut down', dataDirectory: 'C:\\SBN_FORGE_TEST\\data', systemIdentifier: '123456789' } };
  const result = fixture('startup', input, now);
  const approval = reviewCompositeC5ScopedApproval('startup', input, result.options);
  const prior = reviewCompositeC5InitializationOutcome(initial.input, history.options, history.transition, history.outcome, now);
  const payload = { purpose: 'forge-c5-startup-history-v1', authorizationId: approval.authorizationId,
    approvalReviewHash: approval.reviewHash, initializationReviewHash: prior.reviewHash };
  result.options.historySignature = crypto.sign(null, Buffer.from(JSON.stringify(payload)), result.privateKey).toString('base64');
  return { input, options: result.options, history };
}

function successfulOutcome(input, options, history) {
  const admission = reviewCompositeC5StartupAdmission(input, options, history, options.now);
  return { admissionHash: admission.admissionHash, admittedAt: options.now, exitCode: 0, interrupted: false,
    identity: { physicalIdentifier: '123456789', liveIdentifier: '123456789',
      liveDataDirectory: 'C:\\SBN_FORGE_TEST\\data', address: '127.0.0.1', port: 55439,
      windowsAccount: 'SBNForgePgTest', postmasterPid: 123, listenerPid: 123,
      executablePath: 'C:\\PostgreSQL\\15\\bin\\postgres.exe', executableSha256: 'a'.repeat(64),
      executableBytes: 100, serviceRegistered: false, processStartedAt: options.now, observedAt: options.now,
      listeners: [{ address: '127.0.0.1', port: 55439, pid: 123 }] } };
}

function context() {
  const { input, options, history } = startupSetup();
  const outcome = successfulOutcome(input, options, history);
  const observation = { observedAt: options.now, systemIdentifier: '123456789',
    dataDirectory: outcome.identity.liveDataDirectory, address: '127.0.0.1', port: 55439,
    postmasterPid: 123, processStartedAt: options.now, windowsAccount: 'SBNForgePgTest',
    executableSha256: 'a'.repeat(64), serverVersionNum: 150001,
    sessionUser: 'sbn_forge_admin', currentUser: 'sbn_forge_admin', inRecovery: false };
  return { input, options, history, outcome, observation };
}
function attestation() {
  const c = context();
  const now = c.options.now;
  const identity = reviewCompositeC6Identity(c.input, c.options, c.history, c.outcome, c.observation, now);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const fingerprint = crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex');
  const evidence = { version: 1, purpose: 'forge-c6-identity-v1', identityReviewHash: identity.reviewHash,
    signerId: 'admin', issuedAt: now, expiresAt: now + 30000 };
  const signer = { id: 'admin', purpose: evidence.purpose, enabled: true, revoked: false,
    validFrom: now - 1000, validUntil: now + 60000, fingerprint,
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }) };
  return { c, options: { evidence, signature: crypto.sign(null, Buffer.from(JSON.stringify(evidence)), privateKey).toString('base64'),
    trustPolicy: { version: 1, signers: [signer] }, pinnedFingerprint: fingerprint, now } };
}
function nativeFixture(c) {
  return { kind: 'studio.composite.pg.c6.native-observation', version: 1,
    observedAt: c.observation.observedAt, processStartedAt: c.observation.processStartedAt,
    postmasterPid: 123, windowsAccount: 'SBNForgePgTest', accountSid: 'S-1-5-21-1-2-3-1001',
    executablePath: c.outcome.identity.executablePath, executableSha256: 'a'.repeat(64),
    executableBytes: 100, address: '127.0.0.1', port: 55439, directServiceAssociationObserved: false };
}

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { reviewCompositeC7Plan } = require('../studio/composite-pg-c7-plan');

function setupC7() {
  const { c, options } = attestation();
  const now = options.now;
  const native = nativeFixture(c);
  const inventory = { observedAt: now, database: 'postgres', sessionUser: 'sbn_forge_admin',
    currentUser: 'sbn_forge_admin', databases: ['postgres'], roles: ['sbn_forge_admin'], systemIdentifier: '123456789' };
  const plan = reviewCompositeC7Plan(c, options, native, inventory, now);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const fingerprint = crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex');
  const approval = { version: 1, purpose: 'forge-c7-provisioning-v1', authorizationId: crypto.randomUUID(),
    planHash: plan.reviewHash, signerId: 'admin', issuedAt: now, expiresAt: now + 10000 };
  const signer = { id: 'admin', purpose: approval.purpose, enabled: true, revoked: false,
    validFrom: now - 1000, validUntil: now + 30000, fingerprint, publicKey: publicKey.export({ type: 'spki', format: 'pem' }) };
  const authorization = { approval, signature: crypto.sign(null, Buffer.from(JSON.stringify(approval)), privateKey).toString('base64'),
    trustPolicy: { version: 1, signers: [signer] }, pinnedFingerprint: fingerprint };
  return { c, options, native, inventory, authorization, now };
}

const { reviewCompositeC8Plan, reviewCompositeC8Approval, persistCompositeC8Reservation, executeCompositeC8RoleCreation } = require('../studio/composite-pg-c8-approval');
function setupC8() {
  const x = setupC7();
  const history = { context: x.c, options: x.options, native: x.native, inventory: x.inventory,
    authorization: x.authorization, reviewedAt: x.now };
  const inventory = { observedAt: x.now, database: 'sbn_forge_composite_test',
    sessionUser: 'sbn_forge_admin', currentUser: 'sbn_forge_admin', roles: ['sbn_forge_admin'],
    systemIdentifier: '123456789', databaseOwner: 'sbn_forge_admin', schemaOwner: 'sbn_forge_admin',
    schema: 'product_hub', publicDatabasePrivilegesRevoked: true };
  const plan = reviewCompositeC8Plan(history, inventory, x.now);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const fingerprint = crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
  const approval = {version:1,purpose:'forge-c8-role-creation-v1',authorizationId:crypto.randomUUID(),
    planHash:plan.reviewHash,signerId:'admin',issuedAt:x.now,expiresAt:x.now+10000};
  const signer = {id:'admin',purpose:approval.purpose,enabled:true,revoked:false,validFrom:x.now-1000,
    validUntil:x.now+60000,fingerprint,publicKey:publicKey.export({type:'spki',format:'pem'})};
  return {history,inventory,now:x.now,authorization:{approval,trustPolicy:{version:1,signers:[signer]},
    pinnedFingerprint:fingerprint,signature:crypto.sign(null,Buffer.from(JSON.stringify(approval)),privateKey).toString('base64')}};
}
const review = x => reviewCompositeC8Approval(x.history,x.inventory,x.authorization,x.now);
test('historical C7 approval does not prove physical completion', () => {
  const x=setupC8();
  expect(reviewCompositeC8Plan(x.history,x.inventory,x.now)).toMatchObject({historicalApprovalVerified:true,physicalC7CompletionVerified:false});
  expect(review(x)).toMatchObject({signatureVerified:true,roleCreated:false,credentialActivationAuthorized:false});
});
test.each(['systemIdentifier','schemaOwner'])('rejects substituted state %s', field => {
  const x=setupC8(); x.inventory[field]='invalid';
  if (field === 'systemIdentifier') { x.inventory[field]='987'; }
  expect(()=>review(x)).toThrow('COMPOSITE_C8_ADMISSION_BLOCKED');
});
test('rejects existing runner', () => {
  const x=setupC8(); x.inventory.roles.push('sbn_forge_composite_runner');
  expect(()=>review(x)).toThrow('COMPOSITE_C8_ADMISSION_BLOCKED');
});
test('rejects invalid historical signature', () => {
  const x=setupC8(); x.history.authorization.approval.expiresAt+=1;
  expect(()=>review(x)).toThrow('COMPOSITE_C7_SIGNATURE_INVALID');
});
test.each(['purpose','planHash','authorizationId','expiresAt'])('rejects invalid C8 approval %s', field => {
  const x=setupC8(); x.authorization.approval[field]='invalid';
  expect(()=>review(x)).toThrow('COMPOSITE_C8_APPROVAL_INVALID');
});
test('rejects revoked C8 signer', () => {
  const x=setupC8(); x.authorization.trustPolicy.signers[0].revoked=true;
  expect(()=>review(x)).toThrow('COMPOSITE_C8_SIGNER_UNTRUSTED');
});
test('rejects altered signed expiry', () => {
  const x=setupC8(); x.authorization.approval.expiresAt+=1;
  expect(()=>review(x)).toThrow('COMPOSITE_C8_SIGNATURE_INVALID');
});
test('physical role creation remains disabled', async () => {
  const x=setupC8(); const clock=jest.spyOn(Date,'now').mockReturnValue(x.now);
  try { await expect(executeCompositeC8RoleCreation(x.history,x.inventory,x.authorization)).rejects.toThrow('COMPOSITE_C8_PHYSICAL_EXECUTOR_DISABLED'); }
  finally { clock.mockRestore(); }
});
test('exclusive C8 reservation permits only one winner', async () => {
  const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'forge-c8-')));
  try {
    const r={authorizationId:crypto.randomUUID(),reviewHash:'a'.repeat(64),expiresAt:Date.now()+60000};
    const results=await Promise.allSettled([persistCompositeC8Reservation(dir,r),persistCompositeC8Reservation(dir,r)]);
    expect(results.filter(v=>v.status==='fulfilled')).toHaveLength(1);
    expect(await fs.readdir(dir)).toHaveLength(2);
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});

const { simulateCompositeC8RoleCreation } = require('../studio/composite-pg-c8-simulation');
test.each([
  ['success','SYNTHETIC_SUCCESS','DECLARED_QUARANTINED',true],
  ['rejected','RECONCILIATION_REQUIRED','UNVERIFIED',false],
  ['unknown','RECONCILIATION_REQUIRED','UNVERIFIED',true],
  ['interrupted','RECONCILIATION_REQUIRED','UNVERIFIED',true],
  ['unsafeRole','RECONCILIATION_REQUIRED','UNSAFE',true]
])('simulates %s without activating role', async (scenario,status,roleState,roleMayExist) => {
  const x=setupC8(); const clock=jest.spyOn(Date,'now').mockReturnValue(x.now);
  try {
    const r=await simulateCompositeC8RoleCreation(x.history,x.inventory,x.authorization,scenario);
    expect(r).toMatchObject({synthetic:true,status,roleState,roleMayExist,roleCreated:false,
      credentialActivationAuthorized:false,lockRetainedInSimulation:true,authorizationConsumedInSimulation:true,
      automaticRetryAllowed:false,automaticDropAllowed:false,lockReleaseAllowed:false,certified:false});
    if (scenario === 'success') { expect(r.roleReviewHash).toMatch(/^[a-f0-9]{64}$/); }
    else { expect(r.roleReviewHash).toBeNull(); }
  } finally { clock.mockRestore(); }
});
test('rejects unsupported scenario', async () => {
  const x=setupC8();
  await expect(simulateCompositeC8RoleCreation(x.history,x.inventory,x.authorization,'__proto__')).rejects.toThrow('COMPOSITE_C8_SCENARIO_INVALID');
});
test('simulation rejects existing role before reservation', async () => {
  const x=setupC8(); x.inventory.roles.push('sbn_forge_composite_runner');
  const clock=jest.spyOn(Date,'now').mockReturnValue(x.now);
  try { await expect(simulateCompositeC8RoleCreation(x.history,x.inventory,x.authorization,'success')).rejects.toThrow('COMPOSITE_C8_ADMISSION_BLOCKED'); }
  finally { clock.mockRestore(); }
});
test('consumed C8 authorization survives synthetic lock removal', async () => {
  const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'forge-c8-replay-')));
  try {
    const r={authorizationId:crypto.randomUUID(),reviewHash:'a'.repeat(64),expiresAt:Date.now()+60000};
    await persistCompositeC8Reservation(dir,r);
    const record=path.join(dir,'c8-'+r.authorizationId+'.json');
    const before=await fs.readFile(record,'utf8');
    await fs.unlink(path.join(dir,'c8-cluster-55439.lock'));
    await expect(persistCompositeC8Reservation(dir,r)).rejects.toMatchObject({code:'EEXIST'});
    expect(await fs.readFile(record,'utf8')).toBe(before);
    expect(await fs.readdir(dir)).toHaveLength(2);
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});
test('expired C8 reservation retains lock', async () => {
  const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'forge-c8-expired-')));
  try {
    await expect(persistCompositeC8Reservation(dir,{authorizationId:crypto.randomUUID(),reviewHash:'a'.repeat(64),expiresAt:Date.now()-1})).rejects.toThrow('COMPOSITE_C8_RESERVATION_EXPIRED');
    expect(await fs.readdir(dir)).toEqual(['c8-cluster-55439.lock']);
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});
