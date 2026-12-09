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

const { reviewCompositeC8Plan } = require('../studio/composite-pg-c8-approval');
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

const {createCompositeC9InspectionContract}=require('../studio/composite-pg-c9-inspection');
const {createCompositeC9Contract}=require('../studio/composite-pg-c9-contract');

const catalogNow=100000;
function catalogFixture(){
 const c=createCompositeC9Contract(),owner='sbn_forge_admin';
 const data={identity:[{database:c.target.database,session_user:owner,current_user:owner,system_identifier:'123456789'}],
 role:[{oid:10,rolname:c.target.role,rolsuper:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false,rolbypassrls:false,rolinherit:false,rolcanlogin:false,password_absent:true}],
 memberships:[],databases:[{oid:1,datname:c.target.database,owner,datallowconn:true,connect:true,create:false,temporary:false}],
 schemas:[{oid:2,nspname:'product_hub',owner,usage:true,create:true},{oid:3,nspname:'public',owner,usage:true,create:false}],
 relations:[{oid:4,nspname:'public',relname:'sbn_forge_composite_test_authorization',relkind:'r',owner}],
 marker:Object.entries(c.policy.marker).map(([privilege,allowed])=>({oid:4,relkind:'r',owner,privilege,allowed,grantable:false})),
 markerColumns:['SELECT','INSERT','UPDATE','REFERENCES'].map(privilege=>({attnum:1,attname:'id',privilege,allowed:privilege==='SELECT',grantable:false})),
 defaults:[],functions:[{oid:5,nspname:'pg_catalog',proname:'example',owner,prosecdef:false,executable:true}]};
 const contract=createCompositeC9InspectionContract();
 return {contractHash:contract.contractHash,observedAt:catalogNow,results:contract.queries.map(q=>({id:q.id,rows:data[q.id]}))};
}


const {createCompositeC9ExtendedContract}=require('../studio/composite-pg-c9-extended');
function setupCatalog(){
 const base=catalogFixture(),c=createCompositeC9ExtendedContract();
 const matrix=(ids,privileges,allowed)=>ids.flatMap(oid=>privileges.map(privilege=>({oid,privilege,grantable:false,...(allowed?{allowed:privilege==='SELECT'}:{})})));
 const data={databaseGrantOptions:matrix([1],['CONNECT','CREATE','TEMPORARY'],false),
 schemaGrantOptions:matrix([2,3],['USAGE','CREATE'],false),
 tablePrivileges:matrix([4],['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'],true),
 sequencePrivileges:[],columnInventory:[{oid:4,attnum:1}],
 columnPrivileges:matrix([4],['SELECT','INSERT','UPDATE','REFERENCES'],true).map(r=>({...r,attnum:1}))};
 return {base,extended:{contractHash:c.contractHash,baseEvidenceHash:crypto.createHash('sha256').update(JSON.stringify(base)).digest('hex'),
 observedAt:catalogNow,results:c.queries.map(q=>({id:q.id,rows:data[q.id]}))}};
}

const {reviewCompositeC9Plan,reviewCompositeC9Approval,persistCompositeC9Reservation,executeCompositeC9Privileges}=require('../studio/composite-pg-c9-approval');
function setupC9(markerColumns=false){
 const x=setupC8(),{base,extended}=setupCatalog();
 if(markerColumns){
 const names=['database_name','purpose','enabled'];
 const b=base.results.find(r=>r.id==='markerColumns');
 b.rows=names.flatMap((attname,i)=>['SELECT','INSERT','UPDATE','REFERENCES'].map(privilege=>({attnum:i+1,attname,privilege,allowed:privilege==='SELECT',grantable:false})));
 extended.results.find(r=>r.id==='columnInventory').rows=names.map((_,i)=>({oid:4,attnum:i+1}));
 extended.results.find(r=>r.id==='columnPrivileges').rows=b.rows.map(({attnum,privilege,allowed,grantable})=>({oid:4,attnum,privilege,allowed,grantable}));
 extended.baseEvidenceHash=crypto.createHash('sha256').update(JSON.stringify(base)).digest('hex');
 }
 const history={history:x.history,inventory:x.inventory,authorization:x.authorization,reviewedAt:x.now};
 const plan=reviewCompositeC9Plan(history,base,extended,x.now);
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const fingerprint=crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
 const approval={version:1,purpose:'forge-c9-privilege-review-v1',authorizationId:crypto.randomUUID(),planHash:plan.reviewHash,signerId:'admin',issuedAt:x.now,expiresAt:x.now+10000};
 const signer={id:'admin',purpose:approval.purpose,enabled:true,revoked:false,validFrom:x.now-1000,validUntil:x.now+60000,fingerprint,publicKey:publicKey.export({type:'spki',format:'pem'})};
 return {history,base,extended,now:x.now,privateKey,authorization:{approval,trustPolicy:{version:1,signers:[signer]},pinnedFingerprint:fingerprint,signature:crypto.sign(null,Buffer.from(JSON.stringify(approval)),privateKey).toString('base64')}};
}
const reviewC9=x=>reviewCompositeC9Approval(x.history,x.base,x.extended,x.authorization,x.now);
test('C9 signed review never certifies physical privileges',()=>{expect(reviewC9(setupC9())).toMatchObject({signatureVerified:true,effectivePrivilegesVerified:false,privilegesModified:false,credentialActivationAuthorized:false});});
test.each(['purpose','planHash','authorizationId','expiresAt'])('rejects invalid approval %s',field=>{const x=setupC9();x.authorization.approval[field]='bad';expect(()=>reviewC9(x)).toThrow('COMPOSITE_C9_APPROVAL_INVALID');});
test('rejects revoked signer',()=>{const x=setupC9();x.authorization.trustPolicy.signers[0].revoked=true;expect(()=>reviewC9(x)).toThrow('COMPOSITE_C9_SIGNER_UNTRUSTED');});
test('rejects altered signature payload',()=>{const x=setupC9();x.authorization.approval.expiresAt+=1;expect(()=>reviewC9(x)).toThrow('COMPOSITE_C9_SIGNATURE_INVALID');});
test('rejects unsafe matrix',()=>{const x=setupC9();x.extended.results[0].rows[0].grantable=true;expect(()=>reviewC9(x)).toThrow('COMPOSITE_C9_ADMISSION_BLOCKED');});
test('rejects invalid historical signature',()=>{const x=setupC9();x.history.authorization.approval.expiresAt+=1;expect(()=>reviewC9(x)).toThrow('COMPOSITE_C8_SIGNATURE_INVALID');});
test('physical execution blocked',async()=>{const x=setupC9();const clock=jest.spyOn(Date,'now').mockReturnValue(x.now);try{await expect(executeCompositeC9Privileges(x.history,x.base,x.extended,x.authorization)).rejects.toThrow('COMPOSITE_C9_PHYSICAL_EXECUTOR_DISABLED');}finally{clock.mockRestore();}});
test('exclusive reservation',async()=>{const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'forge-c9-')));try{const r={authorizationId:crypto.randomUUID(),reviewHash:'a'.repeat(64),expiresAt:Date.now()+60000};const results=await Promise.allSettled([persistCompositeC9Reservation(dir,r),persistCompositeC9Reservation(dir,r)]);expect(results.filter(v=>v.status==='fulfilled')).toHaveLength(1);expect(await fs.readdir(dir)).toHaveLength(2);}finally{await fs.rm(dir,{recursive:true,force:true});}});

const {simulateCompositeC9Review}=require('../studio/composite-pg-c9-simulation');
test.each(['success','rejected','unknown','interrupted','unsafePrivileges'])('synthetic review %s',async scenario=>{
 const x=setupC9(),clock=jest.spyOn(Date,'now').mockReturnValue(x.now);
 try{
   const r=await simulateCompositeC9Review(x.history,x.base,x.extended,x.authorization,scenario);
   expect(r).toMatchObject({synthetic:true,status:scenario==='success'?'SYNTHETIC_SUCCESS':'RECONCILIATION_REQUIRED',
     lockRetainedInSimulation:true,authorizationConsumedInSimulation:true,automaticRetryAllowed:false,
     lockReleaseAllowed:false,effectivePrivilegesVerified:false,credentialActivationAuthorized:false,privilegesModified:false});
 }finally{clock.mockRestore();}
});
test('rejects unknown simulation scenario',async()=>{
 const x=setupC9();
 await expect(simulateCompositeC9Review(x.history,x.base,x.extended,x.authorization,'other')).rejects.toThrow('COMPOSITE_C9_SCENARIO_INVALID');
});
test('expired reservation retains lock',async()=>{
 const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'forge-c9-expired-')));
 try{
   await expect(persistCompositeC9Reservation(dir,{authorizationId:crypto.randomUUID(),reviewHash:'a'.repeat(64),expiresAt:Date.now()-1})).rejects.toThrow('COMPOSITE_C9_RESERVATION_EXPIRED');
   expect(await fs.readdir(dir)).toEqual(['c9-cluster-55439.lock']);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});

const {createCompositeC9MarkerContract,reviewCompositeC9Marker}=require('../studio/composite-pg-c9-marker');
const {reviewCompositeC9ExtendedCatalog}=require('../studio/composite-pg-c9-extended');
const {reviewCompositeC9MarkerBinding}=require('../studio/composite-pg-c9-marker-binding');
function markerSetup(){
 const x=setupC9(true),c=createCompositeC9MarkerContract();
 const observation={contractHash:c.contractHash,extendedReviewHash:reviewCompositeC9ExtendedCatalog(x.base,x.extended,x.now).reviewHash,
 observedAt:x.now,oid:4,owner:c.owner,columns:c.columns.map(v=>({...v,notNull:true})),
 rows:[{database_name:c.marker.databaseName,purpose:c.marker.purpose,enabled:false}]};
 const a=reviewC9(x),m=reviewCompositeC9Marker(x.base,x.extended,observation,x.now);
 const payload={purpose:'forge-c9-marker-binding-v1',authorizationId:a.authorizationId,approvalReviewHash:a.reviewHash,markerReviewHash:m.reviewHash};
 return {...x,observation,markerSignature:crypto.sign(null,Buffer.from(JSON.stringify(payload)),x.privateKey).toString('base64')};
}
const markerReview=x=>reviewCompositeC9MarkerBinding(x.history,x.base,x.extended,x.authorization,x.observation,x.markerSignature,x.now);
test('signed disabled marker remains non authorizing',()=>{expect(markerReview(markerSetup())).toMatchObject({signatureVerified:true,markerConstraintsVerified:false,credentialActivationAuthorized:false,certified:false});});
test.each(['oid','owner','contractHash','extendedReviewHash','observedAt'])('rejects invalid marker %s',field=>{const x=markerSetup();x.observation[field]='bad';expect(()=>markerReview(x)).toThrow('COMPOSITE_C9_MARKER_INVALID');});
test('rejects enabled marker',()=>{const x=markerSetup();x.observation.rows[0].enabled=true;expect(()=>markerReview(x)).toThrow('COMPOSITE_C9_MARKER_INVALID');});
test('rejects duplicate marker row',()=>{const x=markerSetup();x.observation.rows.push({...x.observation.rows[0]});expect(()=>markerReview(x)).toThrow('COMPOSITE_C9_MARKER_INVALID');});
test('rejects nullable marker column',()=>{const x=markerSetup();x.observation.columns[0].notNull=false;expect(()=>markerReview(x)).toThrow('COMPOSITE_C9_MARKER_INVALID');});
test('rejects invalid marker signature',()=>{const x=markerSetup();x.markerSignature='bad';expect(()=>markerReview(x)).toThrow('COMPOSITE_C9_MARKER_BINDING_INVALID');});

const {createCompositeC10Contract,reviewCompositeC10Readiness,executeCompositeC10}=require('../studio/composite-pg-c10-coordinator');
const c10Input=x=>({history:x.history,base:x.base,extended:x.extended,authorization:x.authorization,observation:x.observation,signature:x.markerSignature});
test('C10 contract is deterministic and blocked',()=>{
 const c=createCompositeC10Contract();
 expect(c).toEqual(createCompositeC10Contract());
 expect(c).toMatchObject({syntheticDataOnly:true,executable:false,certified:false});
 expect(c.blockers).toHaveLength(7);
});
test('C10 recomputes signed history without granting execution',()=>{
 const x=markerSetup();
 expect(reviewCompositeC10Readiness(c10Input(x),x.now)).toMatchObject({declaredHistoryVerified:true,physicalReadinessVerified:false,fixtureExecutionAuthorized:false,certified:false});
});
test('C10 rejects altered marker signature',()=>{
 const x=markerSetup(),input=c10Input(x);input.signature='bad';
 expect(()=>reviewCompositeC10Readiness(input,x.now)).toThrow('COMPOSITE_C9_MARKER_BINDING_INVALID');
});
test('C10 rejects expired evidence',()=>{
 const x=markerSetup();
 expect(()=>reviewCompositeC10Readiness(c10Input(x),x.now+60001)).toThrow();
});
test('C10 cannot bypass existing execution gate',()=>{
 const x=markerSetup();
 expect(()=>executeCompositeC10(c10Input(x),x.now)).toThrow('COMPOSITE_FIXTURE_INDEPENDENT_AUTHORIZATION_REQUIRED');
});
test('C10 rejects missing input',()=>{expect(()=>reviewCompositeC10Readiness(null)).toThrow('COMPOSITE_C10_INPUT_INVALID');});

const {reviewCompositeC10CredentialApproval,activateCompositeC10Credential}=require('../studio/composite-pg-c10-credential-approval');
function credentialSetup(){
 const x=markerSetup(),input=c10Input(x),plan=reviewCompositeC10Readiness(input,x.now);
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const fingerprint=crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
 const approval={version:1,purpose:'forge-c10-credential-review-v1',authorizationId:crypto.randomUUID(),planHash:plan.reviewHash,signerId:'credential-admin',issuedAt:x.now,expiresAt:x.now+1000};
 const signer={id:approval.signerId,purpose:approval.purpose,enabled:true,revoked:false,validFrom:x.now-1,validUntil:x.now+2000,fingerprint,publicKey:publicKey.export({type:'spki',format:'pem'})};
 return {input,now:x.now,authorization:{approval,signature:crypto.sign(null,Buffer.from(JSON.stringify(approval)),privateKey).toString('base64'),trustPolicy:{version:1,signers:[signer]},pinnedFingerprint:fingerprint}};
}
const credentialReview=x=>reviewCompositeC10CredentialApproval(x.input,x.authorization,x.now);
test('C10 credential review signature does not activate login',()=>{expect(credentialReview(credentialSetup())).toMatchObject({signatureVerified:true,credentialActivationAuthorized:false,independentTrustAnchorVerified:false,authorizationConsumed:false});});
test.each(['purpose','planHash','authorizationId','expiresAt'])('C10 rejects altered approval %s',field=>{const x=credentialSetup();x.authorization.approval[field]='bad';expect(()=>credentialReview(x)).toThrow('COMPOSITE_C10_APPROVAL_INVALID');});
test('C10 rejects revoked credential signer',()=>{const x=credentialSetup();x.authorization.trustPolicy.signers[0].revoked=true;expect(()=>credentialReview(x)).toThrow('COMPOSITE_C10_SIGNER_UNTRUSTED');});
test('C10 rejects incorrect signer pin',()=>{const x=credentialSetup();x.authorization.pinnedFingerprint='b'.repeat(64);expect(()=>credentialReview(x)).toThrow('COMPOSITE_C10_SIGNATURE_INVALID');});
test('C10 rejects expired credential approval',()=>{const x=credentialSetup();x.now+=1000;expect(()=>credentialReview(x)).toThrow('COMPOSITE_C10_APPROVAL_INVALID');});
test('C10 physical credential activation remains disabled',()=>{const x=credentialSetup();expect(()=>activateCompositeC10Credential(x.input,x.authorization,x.now)).toThrow('COMPOSITE_C10_CREDENTIAL_ACTIVATION_DISABLED');});

const {createCompositeC10ConnectionContract,reviewCompositeC10Connection,executeCompositeC10Connection}=require('../studio/composite-pg-c10-connection');
function connectionSetup(){
 const x=credentialSetup(),c=createCompositeC10ConnectionContract();
 return {...x,observation:{contractHash:c.contractHash,approvalReviewHash:credentialReview(x).reviewHash,observedAt:x.now,
 address:c.host,port:c.port,database_name:c.database,role_name:c.role,session_role:c.role,server_version:150002,in_recovery:false,
 systemIdentifier:x.input.base.results.find(r=>r.id==='identity').rows[0].system_identifier}};
}
const connectionReview=x=>reviewCompositeC10Connection(x.input,x.authorization,x.observation,x.now);
test('C10 declared connection matches but is not live proof',()=>{expect(connectionReview(connectionSetup())).toMatchObject({declaredConnectionMatched:true,liveConnectionVerified:false,fixtureExecutionAuthorized:false});});
test.each([['address','localhost'],['port',5432],['database_name','sbn_portal_test'],['role_name','postgres'],['session_role','postgres'],['server_version',160000],['in_recovery',true],['systemIdentifier','1'],['approvalReviewHash','bad'],['contractHash','bad'],['observedAt',0]])('C10 rejects connection mismatch %s',(field,value)=>{const x=connectionSetup();x.observation[field]=value;expect(()=>connectionReview(x)).toThrow('COMPOSITE_C10_CONNECTION_MISMATCH');});
test('C10 connection executor remains blocked',()=>{expect(()=>executeCompositeC10Connection()).toThrow('COMPOSITE_FIXTURE_INDEPENDENT_AUTHORIZATION_REQUIRED');});

const {createCompositeC10RehearsalContract,reviewCompositeC10Rehearsal,executeCompositeC10Rehearsal}=require('../studio/composite-pg-c10-rehearsal');
function rehearsalSetup(){
 const x=connectionSetup(),c=createCompositeC10RehearsalContract();
 return {...x,outcome:{contractHash:c.contractHash,connectionReviewHash:connectionReview(x).reviewHash,observedAt:x.now,status:'completed',rollbackConfirmed:true,emptySchemaAfterRollback:true,syntheticDataOnly:true,commitObserved:false,httpEvidence:{...c.expectedHttp}}};
}
const rehearsalReview=x=>reviewCompositeC10Rehearsal(x.input,x.authorization,x.observation,x.outcome,x.now);
test('C10 rehearsal declared success remains non authorizing',()=>{expect(rehearsalReview(rehearsalSetup())).toMatchObject({status:'DECLARED_SUCCESS',liveTransactionVerified:false,liveHttpVerified:false,certified:false});});
test.each(['failed','interrupted','unknown'])('C10 reconciles %s rehearsal',status=>{const x=rehearsalSetup();x.outcome.status=status;expect(rehearsalReview(x)).toMatchObject({status:'RECONCILIATION_REQUIRED',automaticRetryAllowed:false,lockReleaseAllowed:false});});
test.each([['rollbackConfirmed',false],['emptySchemaAfterRollback',false],['syntheticDataOnly',false],['commitObserved',true]])('C10 reconciles unsafe %s',(field,value)=>{const x=rehearsalSetup();x.outcome[field]=value;expect(rehearsalReview(x).status).toBe('RECONCILIATION_REQUIRED');});
test.each(['crudPassed','tenantRejected','foreignKeyConflicts','missingJwtRejected','unauthorizedRejected','deniedQueries'])('C10 reconciles HTTP mismatch %s',field=>{const x=rehearsalSetup();x.outcome.httpEvidence[field]=-1;expect(rehearsalReview(x).status).toBe('RECONCILIATION_REQUIRED');});
test('C10 rejects unbound outcome',()=>{const x=rehearsalSetup();x.outcome.connectionReviewHash='bad';expect(()=>rehearsalReview(x)).toThrow('COMPOSITE_C10_REHEARSAL_INVALID');});
test('C10 physical rehearsal blocked',()=>{expect(()=>executeCompositeC10Rehearsal()).toThrow('COMPOSITE_FIXTURE_INDEPENDENT_AUTHORIZATION_REQUIRED');});

const {consolidateCompositeC10Evidence}=require('../studio/composite-pg-c10-consolidation');
const consolidate=x=>consolidateCompositeC10Evidence(x.input,x.authorization,x.observation,x.outcome,x.now);
test('C10 consolidation deterministic and non authorizing',()=>{const x=rehearsalSetup();const r=consolidate(x);expect(r).toEqual(consolidate(x));expect(r).toMatchObject({status:'DECLARED_REVIEW_COMPLETE',physicalCertification:false,softwareCertification:false,certified:false});expect(r.blockers).toHaveLength(8);});
test.each(['failed','unknown','interrupted'])('C10 consolidation retains reconciliation for %s',status=>{const x=rehearsalSetup();x.outcome.status=status;expect(consolidate(x)).toMatchObject({status:'RECONCILIATION_REQUIRED',automaticRetryAllowed:false,lockReleaseAllowed:false,automaticCleanupAllowed:false});});
test('C10 consolidation binds outcome changes',()=>{const x=rehearsalSetup(),before=consolidate(x);x.outcome.rollbackConfirmed=false;expect(consolidate(x).evidenceHash).not.toBe(before.evidenceHash);});
test('C10 consolidation rejects tampered connection',()=>{const x=rehearsalSetup();x.observation.port=5432;expect(()=>consolidate(x)).toThrow('COMPOSITE_C10_CONNECTION_MISMATCH');});

const {reviewCompositeD1Historical}=require('../studio/composite-pg-d1-reconciliation');
test('D1 expired historical review never reauthorizes',()=>{const x=rehearsalSetup();expect(reviewCompositeD1Historical(x.input,x.authorization,x.observation,x.outcome,x.now+60001)).toMatchObject({authorizationExpired:true,historicalChainMatched:true,status:'RECONCILIATION_REQUIRED',executable:false,lockReleaseAllowed:false});});
test('D1 rejects future historical outcome',()=>{const x=rehearsalSetup();expect(()=>reviewCompositeD1Historical(x.input,x.authorization,x.observation,x.outcome,x.now-1)).toThrow('COMPOSITE_D1_HISTORY_TIME_INVALID');});
test('D1 rejects tampered historical chain',()=>{const x=rehearsalSetup();x.outcome.connectionReviewHash='bad';expect(()=>reviewCompositeD1Historical(x.input,x.authorization,x.observation,x.outcome,x.now+60001)).toThrow('COMPOSITE_C10_REHEARSAL_INVALID');});

const {createCompositeD1IsolationContract,reviewCompositeD1Isolation}=require('../studio/composite-pg-d1-isolation');
function isolationSetup(){
 const x=markerSetup(),c=createCompositeD1IsolationContract();
 x.base.results.find(r=>r.id==='databases').rows.push({oid:6,datname:'postgres',owner:'sbn_forge_admin',datallowconn:true,connect:false,create:false,temporary:false});
 x.extended.results.find(r=>r.id==='databaseGrantOptions').rows.push(...['CONNECT','CREATE','TEMPORARY'].map(privilege=>({oid:6,privilege,grantable:false})));
 x.extended.baseEvidenceHash=crypto.createHash('sha256').update(JSON.stringify(x.base)).digest('hex');
 x.observation.extendedReviewHash=reviewCompositeC9ExtendedCatalog(x.base,x.extended,x.now).reviewHash;
 const databases=x.base.results.find(r=>r.id==='databases').rows.map(r=>({oid:r.oid,datname:r.datname,datallowconn:true,connect:r.datname==='sbn_forge_composite_test',create:false,temporary:false}));
 const isolation={contractHash:c.contractHash,markerReviewHash:reviewCompositeC9Marker(x.base,x.extended,x.observation,x.now).reviewHash,observedAt:x.base.observedAt,results:[
 {id:'databases',rows:databases},{id:'constraints',rows:[{contype:'p',convalidated:true,condeferrable:false,condeferred:false,conkey:[1,2]}]},{id:'triggers',rows:[]},{id:'rules',rows:[]}]};
 return {...x,isolation};
}
const isolationReview=x=>reviewCompositeD1Isolation(x.base,x.extended,x.observation,x.isolation,x.now);
test('D1 isolation review never certifies physical constraints',()=>{expect(isolationReview(isolationSetup())).toMatchObject({declaredIsolationMatched:true,markerConstraintsVerified:false,effectivePrivilegesVerified:false,executable:false});});
test.each(['connect','create','temporary'])('D1 blocks external database %s',field=>{const x=isolationSetup();const r=x.isolation.results[0].rows.find(v=>v.datname!=='sbn_forge_composite_test');if(r){r[field]=true;}else{throw new Error('Missing external fixture');}expect(isolationReview(x).blockers).toContain('EXTERNAL_DATABASE_PRIVILEGES');});
test('D1 rejects incomplete database inventory',()=>{const x=isolationSetup();x.isolation.results[0].rows.pop();expect(()=>isolationReview(x)).toThrow('COMPOSITE_D1_ISOLATION_INVALID');});
test.each([[[2,1]],[[1]],[[1,3]]])('D1 blocks wrong primary key %j',keys=>{const x=isolationSetup();x.isolation.results[1].rows[0].conkey=keys;expect(isolationReview(x).blockers).toContain('MARKER_PRIMARY_KEY_INVALID');});
test.each([2,3])('D1 blocks unexpected marker behavior %s',index=>{const x=isolationSetup();x.isolation.results[index].rows.push({name:'unexpected'});expect(isolationReview(x).blockers).toContain('MARKER_BEHAVIOR_UNEXPECTED');});
test('D1 rejects unbound marker review',()=>{const x=isolationSetup();x.isolation.markerReviewHash='bad';expect(()=>isolationReview(x)).toThrow('COMPOSITE_D1_ISOLATION_INVALID');});

const {reviewCompositeD1Readiness,executeCompositeD1}=require('../studio/composite-pg-d1-coordinator');
const {reviewCompositeD1LedgerInventory}=require('../studio/composite-pg-d1-reconciliation');
const {createCompositeSharedReservationContract}=require('../studio/composite-pg-c10-shared-reservation');
function d1CoordinatorSetup(){
 const x=isolationSetup(),now=x.now;
 const inventory={contractHash:createCompositeSharedReservationContract().contractHash,observedAt:now,entries:[]};
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const purpose='forge-d1-ledger-admission-v1';
 const approval={version:1,purpose,authorizationId:crypto.randomUUID(),inventoryReviewHash:reviewCompositeD1LedgerInventory(inventory,now).reviewHash,signerId:'admin',issuedAt:now,expiresAt:now+1000};
 const trust={purpose,signerId:'admin',enabled:true,revoked:false,validFrom:now-1,validUntil:now+2000,publicKey:publicKey.export({type:'spki',format:'pem'}),pinnedFingerprint:crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex')};
 return {now,input:{inventory,authorization:{approval,signature:crypto.sign(null,Buffer.from(JSON.stringify(approval)),privateKey).toString('base64')},trust,base:x.base,extended:x.extended,marker:x.observation,isolation:x.isolation}};
}
test('D1 coordinator valid declared reviews never authorize physical execution',()=>{const x=d1CoordinatorSetup();expect(reviewCompositeD1Readiness(x.input,x.now)).toMatchObject({declaredReviewsMatched:true,physicalAdmissionAuthorized:false,executable:false,certified:false});});
test('D1 coordinator preserves isolation blockers',()=>{const x=d1CoordinatorSetup();x.input.isolation.results[2].rows.push({tgname:'unexpected'});expect(reviewCompositeD1Readiness(x.input,x.now).blockers).toContain('MARKER_BEHAVIOR_UNEXPECTED');});
test('D1 coordinator rejects invalid signature',()=>{const x=d1CoordinatorSetup();x.input.authorization.signature='bad';expect(()=>reviewCompositeD1Readiness(x.input,x.now)).toThrow('COMPOSITE_D1_SIGNATURE_INVALID');});
test('D1 coordinator rejects missing evidence',()=>{const x=d1CoordinatorSetup();delete x.input.isolation;expect(()=>reviewCompositeD1Readiness(x.input,x.now)).toThrow('COMPOSITE_D1_ISOLATION_INVALID');});
test('D1 coordinator deterministic review',()=>{const x=d1CoordinatorSetup();expect(reviewCompositeD1Readiness(x.input,x.now)).toEqual(reviewCompositeD1Readiness(x.input,x.now));});
test('D1 coordinator physical executor disabled',()=>{expect(()=>executeCompositeD1()).toThrow('COMPOSITE_D1_PHYSICAL_EXECUTOR_DISABLED');});
