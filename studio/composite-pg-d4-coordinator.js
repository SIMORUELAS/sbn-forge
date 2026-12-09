'use strict';
const crypto=require('node:crypto');
const {reviewCompositeD4Authorization}=require('./composite-pg-d4-authorization');
const {reviewCompositeD4Recovery}=require('./composite-pg-d4-recovery');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function reviewCompositeD4Admission(request,inventory){
 const review=reviewCompositeD4Authorization(request);
 const now=request.now??Date.now();
 if(!inventory||inventory.resource!=='forge-cluster-55439'||inventory.reviewHash!==review.reviewHash||
 !Number.isSafeInteger(inventory.observedAt)||inventory.observedAt>now||now-inventory.observedAt>60000||
 !Array.isArray(inventory.entries)||!inventory.entries.every(v=>typeof v==='string')||
 new Set(inventory.entries).size!==inventory.entries.length){
 throw new Error('COMPOSITE_D4_INVENTORY_INVALID');}
 const blockers=[];
 for(const name of inventory.entries){
 if(name==='forge-cluster-55439.lock'){blockers.push('RESOURCE_BUSY');}
 else if(name==='authorization-'+review.authorizationId+'.json'){blockers.push('ALREADY_CONSUMED');}
 else if(!/^authorization-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/.test(name)){
 blockers.push('LEGACY_OR_UNKNOWN_ENTRY');}
 }
 const report={kind:'studio.composite.pg.d4.admission-review',version:1,authorizationReviewHash:review.reviewHash,
 inventoryHash:digest(inventory),authorizationId:review.authorizationId,declaredAdmissionMatched:blockers.length===0,
 blockers:Object.freeze([...blockers,'INDEPENDENT_CURRENT_POLICY_REQUIRED','PROTECTED_LEDGER_REQUIRED','FRESH_PHYSICAL_STATE_REQUIRED','EXCLUSIVE_DURABLE_CONSUMPTION_REQUIRED']),
 reservationAcquired:false,authorizationConsumed:false,physicalOperationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function reviewCompositeD4Reconciliation(historicalRequest,recovery){
 const approval=reviewCompositeD4Authorization(historicalRequest);
 if(!recovery||!recovery.lock||recovery.lock.reviewHash!==approval.reviewHash||
 recovery.lock.authorizationId!==approval.authorizationId||recovery.lock.operation!==approval.operation||
 !Number.isSafeInteger(historicalRequest.now)||!Number.isSafeInteger(recovery.now)||recovery.now<historicalRequest.now||
 recovery.observation?.observedAt<historicalRequest.now){
 throw new Error('COMPOSITE_D4_RECONCILIATION_MISMATCH');}
 const result=reviewCompositeD4Recovery(recovery);
 const report={kind:'studio.composite.pg.d4.reconciliation-review',version:1,authorizationReviewHash:approval.reviewHash,
 recoveryReviewHash:result.reviewHash,declaredRecoveryMatched:result.declaredRecoveryMatched,
 blockers:result.blockers,lockReleaseAuthorized:false,physicalOperationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function executeCompositeD4(){throw new Error('COMPOSITE_D4_PHYSICAL_EXECUTOR_DISABLED');}
module.exports={reviewCompositeD4Admission,reviewCompositeD4Reconciliation,executeCompositeD4};
