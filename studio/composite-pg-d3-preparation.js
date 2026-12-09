'use strict';
const crypto=require('node:crypto');
const {reviewCompositeD3Environment}=require('./composite-pg-d3-environment');
const {reviewCompositeD3Evidence}=require('./composite-pg-d3-evidence');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function reviewCompositeD3Preparation(before,after,receipt,trust,now=Date.now()){
 const prior=reviewCompositeD3Environment(before.inventory,before.observation,before.observation.observedAt);
 const final=reviewCompositeD3Evidence(after.inventory,after.observation,after.identity,after.acl,after.evidence,trust,now);
 const p=receipt?.payload;
 if(prior.state!=='absent'||!prior.declaredEnvironmentMatched||!p||p.version!==1||
 p.purpose!=='forge-d3-preparation-reconciliation-v1'||p.beforeReviewHash!==prior.reviewHash||
 p.afterReviewHash!==final.reviewHash||p.accountSid!==after.identity.sid||
 !Number.isSafeInteger(p.startedAt)||!Number.isSafeInteger(p.completedAt)||
 p.startedAt<before.observation.observedAt||p.startedAt-before.observation.observedAt>60000||
 p.completedAt<p.startedAt||p.completedAt>after.observation.observedAt||
 p.completedAt-p.startedAt>900000||p.dataCreated!==false||p.accountActivated!==false||
 !Array.isArray(p.createdDirectories)||p.createdDirectories.length!==after.inventory.directories.length||
 new Set(p.createdDirectories).size!==p.createdDirectories.length||
 after.inventory.directories.some(d=>!p.createdDirectories.includes(d.name))){
 throw new Error('COMPOSITE_D3_PREPARATION_INVALID');}
 const key=crypto.createPublicKey(trust.publicKey);
 if(typeof receipt.signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(receipt.signature)||
 !crypto.verify(null,Buffer.from(JSON.stringify(p)),key,Buffer.from(receipt.signature,'base64'))){
 throw new Error('COMPOSITE_D3_PREPARATION_SIGNATURE_INVALID');}
 const report={kind:'studio.composite.pg.d3.preparation-review',version:1,beforeReviewHash:prior.reviewHash,
 afterReviewHash:final.reviewHash,receiptHash:digest(p),signatureVerified:true,
 declaredPreparationMatched:final.declaredAccessMatched,blockers:Object.freeze([...final.blockers,
 'INDEPENDENT_CREATION_PROVENANCE_REQUIRED','PROTECTED_PREPARATION_RECORD_REQUIRED','REPLAY_PROTECTION_REQUIRED']),
 physicalPreparationVerified:false,resourceCreationAuthorized:false,accountActivationAuthorized:false,
 clusterInitializationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function executeCompositeD3(){throw new Error('COMPOSITE_D3_PHYSICAL_EXECUTOR_DISABLED');}
module.exports={reviewCompositeD3Preparation,executeCompositeD3};
