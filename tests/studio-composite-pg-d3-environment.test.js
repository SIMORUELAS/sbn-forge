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
