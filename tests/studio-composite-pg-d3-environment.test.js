'use strict';
const {reviewCompositeAdministrativeInventory}=require('../studio/composite-pg-administrative-inventory');
const {reviewCompositeD3Environment}=require('../studio/composite-pg-d3-environment');
const now=100000;
function setup(){
 const inventory={rootDirectory:'C:\\SBN_FORGE_TEST',accountExists:false,accountEnabled:null,dataExists:false,evidenceExists:false,
 directories:['','logs','security','security\\trust','security\\ledger','evidence','evidence\\environment','evidence\\identity','evidence\\provisioning','evidence\\certification'].map(name=>({name,exists:false,reparsePoint:false,isDirectory:false}))};
 const observation={inventoryReviewHash:reviewCompositeAdministrativeInventory(inventory).reviewHash,observedAt:now,rootDirectory:inventory.rootDirectory,driveRoot:'C:\\',fileSystem:'NTFS',freeBytes:2147483648,fixedDrive:true,driveReparsePoint:false,networkMapped:false,substitutedDrive:false};
 return {inventory,observation};
}
const review=x=>reviewCompositeD3Environment(x.inventory,x.observation,now);
test('D3 absent declared environment remains nonauthorizing',()=>{expect(review(setup())).toMatchObject({state:'absent',declaredEnvironmentMatched:true,resourceCreationAuthorized:false,certified:false});});
test.each([['fileSystem','FAT32'],['fixedDrive',false],['driveReparsePoint',true],['networkMapped',true],['substitutedDrive',true]])('D3 blocks unsafe volume %s',(field,value)=>{const x=setup();x.observation[field]=value;expect(review(x).blockers).toContain('UNSAFE_VOLUME');});
test('D3 blocks insufficient space',()=>{const x=setup();x.observation.freeBytes--;expect(review(x).blockers).toContain('INSUFFICIENT_FREE_SPACE');});
test.each([['inventoryReviewHash','bad'],['observedAt',now-60001],['observedAt',now+1],['driveRoot','D:\\'],['freeBytes',-1]])('D3 rejects invalid observation %s',(field,value)=>{const x=setup();x.observation[field]=value;expect(()=>review(x)).toThrow('COMPOSITE_D3_ENVIRONMENT_INVALID');});
test('D3 blocks partial inventory and missing parent',()=>{const x=setup();Object.assign(x.inventory.directories[3],{exists:true,isDirectory:true});x.observation.inventoryReviewHash=reviewCompositeAdministrativeInventory(x.inventory).reviewHash;expect(review(x).blockers).toEqual(expect.arrayContaining(['ADMINISTRATIVE_STATE_UNSAFE_OR_PARTIAL','INCONSISTENT_DIRECTORY_TREE']));});
test('D3 blocks existing data directory',()=>{const x=setup();x.inventory.dataExists=true;x.observation.inventoryReviewHash=reviewCompositeAdministrativeInventory(x.inventory).reviewHash;expect(review(x).declaredEnvironmentMatched).toBe(false);});

const crypto=require('node:crypto');
const {reviewCompositeD3Quarantine}=require('../studio/composite-pg-d3-quarantine');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function quarantineSetup(){
 const x=setup();
 Object.assign(x.inventory,{accountExists:true,accountEnabled:false,evidenceExists:true});
 for(const d of x.inventory.directories){Object.assign(d,{exists:true,isDirectory:true});}
 x.observation.inventoryReviewHash=reviewCompositeAdministrativeInventory(x.inventory).reviewHash;
 const identity={environmentReviewHash:review(x).reviewHash,observedAt:now,name:'SBNForgePgTest',sid:'S-1-5-21-1-2-3-1001',localAccount:true,enabled:false,groupSids:['S-1-5-32-545']};
 const acl={identityHash:digest(identity),observedAt:now,entries:x.inventory.directories.map(d=>({name:d.name,protected:true,ownerSid:'S-1-5-32-544',rules:['S-1-5-18','S-1-5-32-544'].map(sid=>({sid,type:'Allow',inherited:false,mask:0x1f01ff}))}))};
 return {...x,identity,acl};
}
const quarantineReview=x=>reviewCompositeD3Quarantine(x.inventory,x.observation,x.identity,x.acl,now);
test('D3 quarantine declared match does not activate account',()=>{expect(quarantineReview(quarantineSetup())).toMatchObject({declaredQuarantineMatched:true,accountActivationAuthorized:false,effectiveAccessVerified:false});});
test.each([['enabled',true],['localAccount',false],['groupSids',['S-1-5-32-544']]])('D3 blocks unsafe identity %s',(field,value)=>{const x=quarantineSetup();x.identity[field]=value;x.acl.identityHash=digest(x.identity);expect(quarantineReview(x).blockers).toContain('UNSAFE_QUARANTINE_IDENTITY');});
test.each([['sid','bad'],['name','Administrator'],['environmentReviewHash','bad'],['observedAt',now-1]])('D3 rejects invalid identity %s',(field,value)=>{const x=quarantineSetup();x.identity[field]=value;expect(()=>quarantineReview(x)).toThrow('COMPOSITE_D3_IDENTITY_INVALID');});
test.each(['owner','inheritance','extraRule','mask','inherited'])('D3 blocks unsafe ACL %s',mode=>{const x=quarantineSetup();const e=x.acl.entries[0];if(mode==='owner'){e.ownerSid=x.identity.sid;}else if(mode==='inheritance'){e.protected=false;}else if(mode==='extraRule'){e.rules.push({...e.rules[0],sid:x.identity.sid});}else if(mode==='mask'){e.rules[0].mask=1;}else{e.rules[0].inherited=true;}expect(quarantineReview(x).declaredQuarantineMatched).toBe(false);});
test.each(['missing','duplicate','hash'])('D3 rejects incomplete ACL %s',mode=>{const x=quarantineSetup();if(mode==='missing'){x.acl.entries.pop();}else if(mode==='duplicate'){x.acl.entries[1]=x.acl.entries[0];}else{x.acl.identityHash='bad';}expect(()=>quarantineReview(x)).toThrow('COMPOSITE_D3_ACL_INVALID');});

const {reviewCompositeD3Evidence}=require('../studio/composite-pg-d3-evidence');
function evidenceSetup(){
 const x=quarantineSetup(),{publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const payload={version:1,purpose:'forge-d3-quarantine-evidence-v1',quarantineReviewHash:quarantineReview(x).reviewHash,accountSid:x.identity.sid,observedAt:now,expiresAt:now+1000,method:'offline-acl-model',access:x.inventory.directories.map(d=>({name:d.name,grantedMask:0})),tokenPrivileges:[],groupExpansionComplete:true};
 const trust={publicKey:publicKey.export({type:'spki',format:'pem'}),pinnedFingerprint:crypto.createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex')};
 return {...x,evidence:{payload,signature:crypto.sign(null,Buffer.from(JSON.stringify(payload)),privateKey).toString('base64')},trust,privateKey};
}
const signEvidence=x=>{x.evidence.signature=crypto.sign(null,Buffer.from(JSON.stringify(x.evidence.payload)),x.privateKey).toString('base64');};
const evidenceReview=x=>reviewCompositeD3Evidence(x.inventory,x.observation,x.identity,x.acl,x.evidence,x.trust,now);
test('D3 signed offline evidence never proves live access',()=>{expect(evidenceReview(evidenceSetup())).toMatchObject({signatureVerified:true,declaredAccessMatched:true,effectiveAccessVerified:false,protectedStorageVerified:false});});
test.each([['purpose','other'],['accountSid','bad'],['expiresAt',now],['method','live'],['quarantineReviewHash','bad']])('D3 rejects signed evidence mismatch %s',(field,value)=>{const x=evidenceSetup();x.evidence.payload[field]=value;signEvidence(x);expect(()=>evidenceReview(x)).toThrow('COMPOSITE_D3_EVIDENCE_INVALID');});
test('D3 rejects altered unsigned evidence',()=>{const x=evidenceSetup();x.evidence.payload.access[0].grantedMask=2;expect(()=>evidenceReview(x)).toThrow('COMPOSITE_D3_SIGNATURE_INVALID');});
test('D3 rejects wrong signer pin',()=>{const x=evidenceSetup();x.trust.pinnedFingerprint='a'.repeat(64);expect(()=>evidenceReview(x)).toThrow('COMPOSITE_D3_SIGNATURE_INVALID');});
test('D3 blocks declared access',()=>{const x=evidenceSetup();x.evidence.payload.access[0].grantedMask=1;signEvidence(x);expect(evidenceReview(x).declaredAccessMatched).toBe(false);});
test('D3 blocks incomplete group expansion',()=>{const x=evidenceSetup();x.evidence.payload.groupExpansionComplete=false;signEvidence(x);expect(evidenceReview(x).blockers).toContain('GROUP_EXPANSION_INCOMPLETE');});
test('D3 blocks token privilege declarations',()=>{const x=evidenceSetup();x.evidence.payload.tokenPrivileges=['SeBackupPrivilege'];signEvidence(x);expect(evidenceReview(x).blockers).toContain('TOKEN_PRIVILEGES_REQUIRE_REVIEW');});
test('D3 rejects duplicate access rows',()=>{const x=evidenceSetup();x.evidence.payload.access[1]=x.evidence.payload.access[0];signEvidence(x);expect(()=>evidenceReview(x)).toThrow('COMPOSITE_D3_ACCESS_INVALID');});

const {reviewCompositeD3Preparation,executeCompositeD3}=require('../studio/composite-pg-d3-preparation');
function preparationSetup(){
 const before=setup(),after=evidenceSetup();
 before.observation.observedAt=now-1000;
 const payload={version:1,purpose:'forge-d3-preparation-reconciliation-v1',beforeReviewHash:reviewCompositeD3Environment(before.inventory,before.observation,now-1000).reviewHash,afterReviewHash:evidenceReview(after).reviewHash,accountSid:after.identity.sid,startedAt:now-900,completedAt:now-100,dataCreated:false,accountActivated:false,createdDirectories:after.inventory.directories.map(d=>d.name)};
 return {before,after,receipt:{payload,signature:crypto.sign(null,Buffer.from(JSON.stringify(payload)),after.privateKey).toString('base64')}};
}
const preparationReview=x=>reviewCompositeD3Preparation(x.before,x.after,x.receipt,x.after.trust,now);
const signReceipt=x=>{x.receipt.signature=crypto.sign(null,Buffer.from(JSON.stringify(x.receipt.payload)),x.after.privateKey).toString('base64');};
test('D3 reconciles signed preparation without physical authorization',()=>{expect(preparationReview(preparationSetup())).toMatchObject({declaredPreparationMatched:true,signatureVerified:true,physicalPreparationVerified:false,executable:false});});
test.each([['beforeReviewHash','bad'],['afterReviewHash','bad'],['accountSid','bad'],['startedAt',now-1001],['completedAt',now+1],['dataCreated',true],['accountActivated',true],['createdDirectories',[]]])('D3 rejects preparation mismatch %s',(field,value)=>{const x=preparationSetup();x.receipt.payload[field]=value;signReceipt(x);expect(()=>preparationReview(x)).toThrow('COMPOSITE_D3_PREPARATION_INVALID');});
test('D3 rejects altered preparation signature',()=>{const x=preparationSetup();x.receipt.payload.completedAt--;expect(()=>preparationReview(x)).toThrow('COMPOSITE_D3_PREPARATION_SIGNATURE_INVALID');});
test('D3 physical executor remains disabled',()=>{expect(()=>executeCompositeD3()).toThrow('COMPOSITE_D3_PHYSICAL_EXECUTOR_DISABLED');});
