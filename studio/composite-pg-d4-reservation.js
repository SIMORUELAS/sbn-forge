'use strict';
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {reviewCompositeD4Authorization}=require('./composite-pg-d4-authorization');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
// Only private synthetic directories are created by this module.
async function rehearseCompositeD4Reservations(requests,{concurrent=false,interruptAfterConsumption=false}={}){
 if(!Array.isArray(requests)||requests.length!==2||typeof concurrent!=='boolean'||
 typeof interruptAfterConsumption!=='boolean'||(concurrent&&interruptAfterConsumption)){
 throw new Error('COMPOSITE_D4_REHEARSAL_INVALID');}
 const reviews=requests.map(request=>reviewCompositeD4Authorization(request));
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'forge-d4-'));
 const lock=path.join(directory,'forge-cluster-55439.lock');
 async function write(file,record){
 const handle=await fs.open(file,'wx',0o600);
 try{await handle.writeFile(JSON.stringify(record),'utf8');await handle.sync();}finally{await handle.close();}
 }
 async function acquire(review){
 const record={version:1,authorizationId:review.authorizationId,operation:review.operation,reviewHash:review.reviewHash};
 try{await write(lock,record);}catch(error){if(error.code==='EEXIST'){return null;}throw error;}
 return record;
 }
 async function consume(record){
 if(!record){return 'RESOURCE_BUSY';}
 try{await write(path.join(directory,'authorization-'+record.authorizationId+'.json'),record);}
 catch(error){if(error.code==='EEXIST'){await fs.unlink(lock);return 'ALREADY_CONSUMED';}throw error;}
 if(interruptAfterConsumption){return 'SYNTHETIC_INTERRUPTED';}
 await fs.unlink(lock);return 'SYNTHETIC_COMPLETED';
 }
 try{
 let outcomes;
 if(concurrent){
 const acquired=await Promise.allSettled(reviews.map(acquire));
 if(acquired.some(x=>x.status==='rejected')){throw new Error('COMPOSITE_D4_SYNTHETIC_RESERVATION_FAILED');}
 outcomes=await Promise.all(acquired.map(x=>consume(x.value)));
 }else{
 outcomes=[];
 for(const review of reviews){outcomes.push(await consume(await acquire(review)));}
 }
 const files=await fs.readdir(directory);
 const report={kind:'studio.composite.pg.d4.reservation-rehearsal',version:1,
 reviewHashes:Object.freeze(reviews.map(r=>r.reviewHash)),outcomes:Object.freeze(outcomes),
 consumptionCount:files.filter(f=>f.startsWith('authorization-')).length,lockRetained:files.includes(path.basename(lock)),
 syntheticOnly:true,protectedLedgerVerified:false,replayProtectionVerified:false,physicalOperationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
 }finally{await fs.rm(directory,{recursive:true,force:true});}
}
function reserveCompositeD4Physical(){throw new Error('COMPOSITE_D4_PHYSICAL_LEDGER_DISABLED');}
module.exports={rehearseCompositeD4Reservations,reserveCompositeD4Physical};
