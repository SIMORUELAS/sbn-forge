'use strict';
const crypto=require('node:crypto');
const {reviewCompositeD4Authorization}=require('../studio/composite-pg-d4-authorization');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function setup(){
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const now=100000;
 const signer={id:'admin',publicKey:publicKey.export({type:'spki',format:'pem'}),fingerprint:crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex'),enabled:true,revoked:false,validFrom:0,validUntil:200000,operations:['prepare']};
 const policy={version:1,purpose:'forge-d4-trust-v1',validFrom:0,validUntil:200000,signers:[signer]};
 const approval={version:1,purpose:'forge-d4-operation-v1',policyHash:digest(policy),resource:'forge-cluster-55439',operation:'prepare',stateHash:'a'.repeat(64),authorizationId:crypto.randomUUID(),signerId:'admin',issuedAt:now-1,expiresAt:now+1000};
 return {policy,pinnedPolicyHash:digest(policy),approval,signature:crypto.sign(null,Buffer.from(JSON.stringify(approval)),privateKey).toString('base64'),expectedOperation:'prepare',expectedStateHash:approval.stateHash,now,privateKey};
}
function resign(x){
 x.pinnedPolicyHash=digest(x.policy);x.approval.policyHash=x.pinnedPolicyHash;
 x.signature=crypto.sign(null,Buffer.from(JSON.stringify(x.approval)),x.privateKey).toString('base64');
}
test('D4 valid declared approval remains nonauthorizing',()=>{expect(reviewCompositeD4Authorization(setup())).toMatchObject({signatureVerified:true,physicalOperationAuthorized:false,independentTrustAnchorVerified:false,authorizationConsumed:false});});
test.each([['revoked',true],['enabled',false],['operations',['startup']]])('D4 rejects unauthorized signer %s',(field,value)=>{const x=setup();x.policy.signers[0][field]=value;resign(x);expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_SIGNER_UNAUTHORIZED');});
test.each([['resource','other'],['operation','startup'],['stateHash','b'.repeat(64)],['expiresAt',100000],['issuedAt',100001],['authorizationId','bad'],['purpose','other']])('D4 rejects scope or time mismatch %s',(field,value)=>{const x=setup();x.approval[field]=value;resign(x);expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_APPROVAL_INVALID');});
test('D4 rejects changed policy pin',()=>{const x=setup();x.policy.signers[0].revoked=true;expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_POLICY_INVALID');});
test('D4 rejects duplicate signer',()=>{const x=setup();x.policy.signers.push({...x.policy.signers[0]});resign(x);expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_SIGNER_INVALID');});
test('D4 rejects duplicate key under another ID',()=>{const x=setup();x.policy.signers.push({...x.policy.signers[0],id:'other'});resign(x);expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_SIGNER_INVALID');});
test('D4 rejects altered signature payload',()=>{const x=setup();x.approval.expiresAt--;expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_SIGNATURE_INVALID');});
test('D4 rejects expired policy',()=>{const x=setup();x.now=200000;expect(()=>reviewCompositeD4Authorization(x)).toThrow('COMPOSITE_D4_POLICY_INVALID');});

const {rehearseCompositeD4Reservations,reserveCompositeD4Physical}=require('../studio/composite-pg-d4-reservation');
test('D4 distinct sequential authorizations consume separate records',async()=>{expect(await rehearseCompositeD4Reservations([setup(),setup()])).toMatchObject({outcomes:['SYNTHETIC_COMPLETED','SYNTHETIC_COMPLETED'],consumptionCount:2,lockRetained:false,physicalOperationAuthorized:false});});
test('D4 rejects repeated authorization within shared ledger',async()=>{const x=setup();expect(await rehearseCompositeD4Reservations([x,x])).toMatchObject({outcomes:['SYNTHETIC_COMPLETED','ALREADY_CONSUMED'],consumptionCount:1});});
test('D4 concurrent contenders have one winner',async()=>{const r=await rehearseCompositeD4Reservations([setup(),setup()],{concurrent:true});expect([...r.outcomes].sort()).toEqual(['RESOURCE_BUSY','SYNTHETIC_COMPLETED']);expect(r.consumptionCount).toBe(1);});
test('D4 interruption retains lock until reconciliation',async()=>{expect(await rehearseCompositeD4Reservations([setup(),setup()],{interruptAfterConsumption:true})).toMatchObject({outcomes:['SYNTHETIC_INTERRUPTED','RESOURCE_BUSY'],lockRetained:true,consumptionCount:1,replayProtectionVerified:false});});
test('D4 same UUID across operation scopes is consumed once',async()=>{const x=setup(),y=setup();y.policy.signers[0].operations=['startup'];y.approval.operation='startup';y.expectedOperation='startup';y.approval.authorizationId=x.approval.authorizationId;resign(y);expect(await rehearseCompositeD4Reservations([x,y])).toMatchObject({outcomes:['SYNTHETIC_COMPLETED','ALREADY_CONSUMED'],consumptionCount:1});});
test('D4 invalid approval cannot enter rehearsal',async()=>{const x=setup();x.signature='bad';await expect(rehearseCompositeD4Reservations([setup(),x])).rejects.toThrow('COMPOSITE_D4_SIGNATURE_INVALID');});
test('D4 rejects incompatible rehearsal options',async()=>{await expect(rehearseCompositeD4Reservations([setup(),setup()],{concurrent:true,interruptAfterConsumption:true})).rejects.toThrow('COMPOSITE_D4_REHEARSAL_INVALID');});
test('D4 physical ledger stays disabled',()=>{expect(()=>reserveCompositeD4Physical()).toThrow('COMPOSITE_D4_PHYSICAL_LEDGER_DISABLED');});

const {reviewCompositeD4Recovery,releaseCompositeD4Physical}=require('../studio/composite-pg-d4-recovery');
function recoverySetup(){
 const x=setup(),review=reviewCompositeD4Authorization(x);
 const lock={version:1,authorizationId:review.authorizationId,operation:review.operation,reviewHash:review.reviewHash};
 const consumption={...lock};
 const observation={lockHash:digest(lock),observedAt:x.now,operationActive:false,storageProtected:true,outcome:'completed',evidenceHash:'b'.repeat(64)};
 const payload={version:1,purpose:'forge-d4-recovery-v1',resource:'forge-cluster-55439',authorizationId:lock.authorizationId,lockHash:digest(lock),consumptionHash:digest(consumption),observationHash:digest(observation),decision:'review-release',issuedAt:x.now,expiresAt:x.now+1000};
 return {lock,consumption,observation,receipt:{payload,signature:crypto.sign(null,Buffer.from(JSON.stringify(payload)),x.privateKey).toString('base64')},trust:{publicKey:x.policy.signers[0].publicKey,pinnedFingerprint:x.policy.signers[0].fingerprint},now:x.now,privateKey:x.privateKey};
}
function signRecovery(x){
 x.receipt.payload.consumptionHash=x.consumption?digest(x.consumption):null;
 x.receipt.payload.observationHash=digest(x.observation);
 x.receipt.signature=crypto.sign(null,Buffer.from(JSON.stringify(x.receipt.payload)),x.privateKey).toString('base64');
}
test('D4 signed recovery never releases physical lock',()=>{expect(reviewCompositeD4Recovery(recoverySetup())).toMatchObject({declaredRecoveryMatched:true,signatureVerified:true,lockReleaseAuthorized:false,consumptionDeletionAllowed:false});});
test.each([['operationActive',true,'OPERATION_ACTIVE'],['storageProtected',false,'STORAGE_PROTECTION_UNCONFIRMED'],['outcome','unknown','OUTCOME_UNCERTAIN']])('D4 recovery blocks %s',(field,value,blocker)=>{const x=recoverySetup();x.observation[field]=value;signRecovery(x);expect(reviewCompositeD4Recovery(x).blockers).toContain(blocker);});
test.each([null,{version:1}])('D4 recovery blocks missing or mismatched consumption %j',value=>{const x=recoverySetup();x.consumption=value;signRecovery(x);expect(reviewCompositeD4Recovery(x).declaredRecoveryMatched).toBe(false);});
test.each([['purpose','other'],['decision','delete'],['expiresAt',100000],['authorizationId','bad'],['lockHash','bad']])('D4 rejects recovery receipt %s',(field,value)=>{const x=recoverySetup();x.receipt.payload[field]=value;signRecovery(x);expect(()=>reviewCompositeD4Recovery(x)).toThrow('COMPOSITE_D4_RECOVERY_RECEIPT_INVALID');});
test('D4 rejects stale recovery observation',()=>{const x=recoverySetup();x.observation.observedAt=x.now-60001;signRecovery(x);expect(()=>reviewCompositeD4Recovery(x)).toThrow('COMPOSITE_D4_RECOVERY_OBSERVATION_INVALID');});
test('D4 rejects tampered recovery signature',()=>{const x=recoverySetup();x.receipt.payload.expiresAt--;expect(()=>reviewCompositeD4Recovery(x)).toThrow('COMPOSITE_D4_RECOVERY_SIGNATURE_INVALID');});
test('D4 rejects wrong recovery pin',()=>{const x=recoverySetup();x.trust.pinnedFingerprint='a'.repeat(64);expect(()=>reviewCompositeD4Recovery(x)).toThrow('COMPOSITE_D4_RECOVERY_SIGNATURE_INVALID');});
test('D4 physical release disabled',()=>{expect(()=>releaseCompositeD4Physical()).toThrow('COMPOSITE_D4_PHYSICAL_RELEASE_DISABLED');});

const {reviewCompositeD4Admission,reviewCompositeD4Reconciliation,executeCompositeD4}=require('../studio/composite-pg-d4-coordinator');
function admissionSetup(){
 const request=setup();
 return {request,inventory:{resource:'forge-cluster-55439',reviewHash:reviewCompositeD4Authorization(request).reviewHash,observedAt:request.now,entries:[]}};
}
test('D4 coordinator empty inventory is nonauthorizing',()=>{const x=admissionSetup();expect(reviewCompositeD4Admission(x.request,x.inventory)).toMatchObject({declaredAdmissionMatched:true,reservationAcquired:false,authorizationConsumed:false,physicalOperationAuthorized:false});});
test.each(['forge-cluster-55439.lock','c5-cluster-55439.lock','unexpected.json'])('D4 coordinator blocks existing entry %s',name=>{const x=admissionSetup();x.inventory.entries.push(name);expect(reviewCompositeD4Admission(x.request,x.inventory).declaredAdmissionMatched).toBe(false);});
test('D4 coordinator blocks consumed UUID',()=>{const x=admissionSetup();x.inventory.entries.push('authorization-'+x.request.approval.authorizationId+'.json');expect(reviewCompositeD4Admission(x.request,x.inventory).blockers).toContain('ALREADY_CONSUMED');});
test.each([['reviewHash','bad'],['observedAt',39999],['entries',['duplicate','duplicate']]])('D4 coordinator rejects invalid inventory %s',(field,value)=>{const x=admissionSetup();x.inventory[field]=value;expect(()=>reviewCompositeD4Admission(x.request,x.inventory)).toThrow('COMPOSITE_D4_INVENTORY_INVALID');});
test('D4 coordinator rejects unrelated recovery',()=>{expect(()=>reviewCompositeD4Reconciliation(setup(),recoverySetup())).toThrow('COMPOSITE_D4_RECONCILIATION_MISMATCH');});
test('D4 coordinator physical execution disabled',()=>{expect(()=>executeCompositeD4()).toThrow('COMPOSITE_D4_PHYSICAL_EXECUTOR_DISABLED');});
