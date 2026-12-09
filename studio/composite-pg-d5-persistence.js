'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {reviewCompositeD4Authorization}=require('./composite-pg-d4-authorization');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
async function readRegular(file){
 const stat=await fs.lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>1048576){throw new Error('COMPOSITE_D5_UNSAFE_RECORD');}
 return JSON.parse(await fs.readFile(file,'utf8'));
}
// Non-authorizing persistence primitive. Caller must establish protected storage.
async function persistCompositeD5Reservation(directory,trustDirectory,pinnedPolicyHash,request){
 for(const dir of [directory,trustDirectory]){
 if(!path.isAbsolute(dir)||path.normalize(dir)!==dir||await fs.realpath(dir)!==dir||
 !(await fs.lstat(dir)).isDirectory()){throw new Error('COMPOSITE_D5_UNSAFE_DIRECTORY');}
 }
 if(directory===trustDirectory){throw new Error('COMPOSITE_D5_STORAGE_OVERLAP');}
 const policy=await readRegular(path.join(trustDirectory,'current-policy.json'));
 const review=reviewCompositeD4Authorization({policy,pinnedPolicyHash,approval:request.approval,
 signature:request.signature,expectedOperation:request.expectedOperation,expectedStateHash:request.expectedStateHash});
 const lock=path.join(directory,'forge-cluster-55439.lock');
 const record={version:1,authorizationId:review.authorizationId,operation:review.operation,reviewHash:review.reviewHash};
 async function write(file){
 const handle=await fs.open(file,'wx',0o600);
 try{await handle.writeFile(JSON.stringify(record),'utf8');await handle.sync();}finally{await handle.close();}
 }
 await write(lock);
 // Fail closed after acquiring lock. No automatic unlock, even on errors.
 const entries=await fs.readdir(directory);
 for(const name of entries){
 if(name==='forge-cluster-55439.lock'){continue;}
 if(!/^authorization-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/.test(name)){
 throw new Error('COMPOSITE_D5_LEGACY_OR_UNKNOWN_ENTRY');}
 const prior=await readRegular(path.join(directory,name));
 if(prior.version!==1||name!=='authorization-'+prior.authorizationId+'.json'||
 !/^[a-f0-9]{64}$/.test(prior.reviewHash)){throw new Error('COMPOSITE_D5_INVALID_CONSUMPTION');}
 }
 const current=await readRegular(path.join(trustDirectory,'current-policy.json'));
 if(digest(current)!==pinnedPolicyHash||Date.now()>=review.expiresAt){throw new Error('COMPOSITE_D5_POLICY_OR_APPROVAL_CHANGED');}
 await write(path.join(directory,'authorization-'+review.authorizationId+'.json'));
 return Object.freeze({kind:'studio.composite.pg.d5.reservation-receipt',version:1,recordHash:digest(record),
 authorizationId:review.authorizationId,lockRetained:true,consumptionRecorded:true,
 independentTrustAnchorVerified:false,protectedLedgerVerified:false,physicalOperationAuthorized:false,executable:false,certified:false});
}
function reserveCompositeD5Physical(){throw new Error('COMPOSITE_D5_PHYSICAL_ADMISSION_DISABLED');}
module.exports={persistCompositeD5Reservation,reserveCompositeD5Physical};
