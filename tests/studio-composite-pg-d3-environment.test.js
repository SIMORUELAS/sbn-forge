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
