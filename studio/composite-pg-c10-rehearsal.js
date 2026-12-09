'use strict';
const crypto=require('node:crypto');
const {createCompositePgProvisioningPlan}=require('./composite-pg-provisioning-plan');
const {reviewCompositeC10Connection}=require('./composite-pg-c10-connection');
const {assertCompositeFixtureExecutionAuthorized}=require('./composite-pg-execution-gate');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function createCompositeC10RehearsalContract(){
 const plan=createCompositePgProvisioningPlan();
 const report={kind:'studio.composite.pg.c10.rehearsal-contract',version:1,provisioningPlanHash:plan.planHash,
 tables:Object.freeze(['products','items']),fixtureSqlHash:digest(plan.fixtureSql),
 transaction:'REPEATABLE READ',rollbackRequired:true,emptySchemaVerificationRequired:true,
 expectedHttp:Object.freeze({crudPassed:10,tenantRejected:8,foreignKeyConflicts:1,missingJwtRejected:2,unauthorizedRejected:2,deniedQueries:0}),
 syntheticDataOnly:true,networkListenerAllowed:false,commitAllowed:false,executable:false,certified:false};
 return Object.freeze({...report,contractHash:digest(report)});
}
function reviewCompositeC10Rehearsal(input,authorization,connection,observation,now=Date.now()){
 const prior=reviewCompositeC10Connection(input,authorization,connection,now);
 const contract=createCompositeC10RehearsalContract();
 if(!observation||observation.contractHash!==contract.contractHash||observation.connectionReviewHash!==prior.reviewHash||
 !Number.isSafeInteger(observation.observedAt)||observation.observedAt<connection.observedAt||observation.observedAt>now||
 !['completed','failed','interrupted','unknown'].includes(observation.status)||
 typeof observation.rollbackConfirmed!=='boolean'||typeof observation.emptySchemaAfterRollback!=='boolean'){
 throw new Error('COMPOSITE_C10_REHEARSAL_INVALID');
 }
 const httpMatched=Object.entries(contract.expectedHttp).every(([key,value])=>observation.httpEvidence?.[key]===value);
 const success=observation.status==='completed'&&observation.rollbackConfirmed&&observation.emptySchemaAfterRollback&&
 observation.syntheticDataOnly===true&&observation.commitObserved===false&&httpMatched;
 const report={kind:'studio.composite.pg.c10.rehearsal-review',version:1,contractHash:contract.contractHash,
 connectionReviewHash:prior.reviewHash,observationHash:digest(observation),declaredHttpMatched:httpMatched,
 status:success?'DECLARED_SUCCESS':'RECONCILIATION_REQUIRED',automaticRetryAllowed:false,lockReleaseAllowed:false,
 independentEvidenceVerified:false,liveTransactionVerified:false,liveHttpVerified:false,
 fixtureExecutionAuthorized:false,installationAuthorized:false,publicationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function executeCompositeC10Rehearsal(){assertCompositeFixtureExecutionAuthorized();}
module.exports={createCompositeC10RehearsalContract,reviewCompositeC10Rehearsal,executeCompositeC10Rehearsal};
