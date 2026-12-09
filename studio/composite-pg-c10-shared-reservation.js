'use strict';
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const stages=Object.freeze(['C5','C7','C8','C9','C10']);
const lock='forge-cluster-55439.lock';
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function createCompositeSharedReservationContract(){
 const report={kind:'studio.composite.pg.shared-reservation-contract',version:1,stages,
 ledgerDirectory:'C:\\SBN_FORGE_TEST\\security\\ledger',lockFile:lock,
 authorizationNamespace:'global',legacyLocks:Object.freeze(stages.slice(0,4).map(s=>s.toLowerCase()+'-cluster-55439.lock')),
 exclusiveCreateRequired:true,durableWriteRequired:true,automaticUnlockAllowed:false,
 independentAclVerified:false,legacyMigrationVerified:false,executable:false,certified:false};
 return Object.freeze({...report,contractHash:digest(report)});
}
function validateRequest(request){
 if(!request||!stages.includes(request.stage)||typeof request.authorizationId!=='string'||
 !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(request.authorizationId)||
 typeof request.reviewHash!=='string'||!/^[a-f0-9]{64}$/.test(request.reviewHash)||
 !Number.isSafeInteger(request.expiresAt)){throw new Error('COMPOSITE_SHARED_REQUEST_INVALID');}
 return Object.freeze({stage:request.stage,authorizationId:request.authorizationId,reviewHash:request.reviewHash,expiresAt:request.expiresAt});
}
async function writeExclusive(directory,name,record){
 const handle=await fs.open(path.join(directory,name),'wx',0o600);
 try{await handle.writeFile(JSON.stringify(record));await handle.sync();}finally{await handle.close();}
}
// Only private synthetic directories are used; no caller-supplied filesystem path.
async function rehearseCompositeSharedReservation(requests,{interruptAfterConsumption=false}={}){
 if(!Array.isArray(requests)||requests.length!==2||typeof interruptAfterConsumption!=='boolean'){
 throw new Error('COMPOSITE_SHARED_SCENARIO_INVALID');}
 const pair=requests.map(validateRequest);
 const directory=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'forge-shared-')));
 try{
 const results=[];
 for(const request of pair){
 const record={version:1,...request};
 try{await writeExclusive(directory,lock,record);}catch(error){
 if(error.code!=='EEXIST'){throw error;}
 results.push('RESOURCE_BUSY');continue;
 }
 if(Date.now()>=request.expiresAt){results.push('EXPIRED_LOCK_RETAINED');continue;}
 await writeExclusive(directory,'authorization-'+request.authorizationId+'.json',record);
 results.push(interruptAfterConsumption?'INTERRUPTED_LOCK_RETAINED':'RESERVED');
 }
 const names=await fs.readdir(directory);
 const report={kind:'studio.composite.pg.shared-reservation-rehearsal',version:1,synthetic:true,
 contractHash:createCompositeSharedReservationContract().contractHash,results:Object.freeze(results),
 lockRetained:names.includes(lock),consumedCount:names.filter(n=>n.startsWith('authorization-')).length,
 independentAclVerified:false,physicalReservationAcquired:false,replayProtectionVerified:false,
 automaticUnlockAllowed:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
 }finally{await fs.rm(directory,{recursive:true,force:true});}
}
function reserveCompositeSharedPhysical(){throw new Error('COMPOSITE_SHARED_PHYSICAL_LEDGER_DISABLED');}
module.exports={createCompositeSharedReservationContract,rehearseCompositeSharedReservation,reserveCompositeSharedPhysical};
