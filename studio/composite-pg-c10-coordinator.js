'use strict';
const crypto=require('node:crypto');
const {reviewCompositeC9MarkerBinding}=require('./composite-pg-c9-marker-binding');
const {createCompositeDisposableEnvironmentPlan}=require('./composite-pg-disposable-environment-plan');
const {assertCompositeFixtureExecutionAuthorized}=require('./composite-pg-execution-gate');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const blockers=Object.freeze(['INDEPENDENT_TRUST_REQUIRED','PHYSICAL_INSTANCE_IDENTITY_REQUIRED',
 'CROSS_DATABASE_PRIVILEGES_REQUIRED','MARKER_CONSTRAINTS_REQUIRED','SHARED_PROTECTED_LEDGER_REQUIRED',
 'EXPLICIT_CREDENTIAL_ACTIVATION_REQUIRED','PHYSICAL_EXECUTOR_DISABLED']);
function createCompositeC10Contract(){
 const environment=createCompositeDisposableEnvironmentPlan();
 const report={kind:'studio.composite.pg.c10.contract',version:1,environmentPlanHash:environment.environmentPlanHash,
 stages:Object.freeze(['historical-review','independent-evidence','shared-reservation','credential-admission',
 'connection-review','transactional-fixture','http-rehearsal','reconciliation','certification']),
 blockers,syntheticDataOnly:true,automaticRetryAllowed:false,automaticCleanupAllowed:false,
 executable:false,credentialActivationAuthorized:false,fixtureExecutionAuthorized:false,installationAuthorized:false,publicationAuthorized:false,certified:false};
 return Object.freeze({...report,contractHash:digest(report)});
}
function reviewCompositeC10Readiness(input,now=Date.now()){
 if(!input||!Number.isSafeInteger(now)||now<0){throw new Error('COMPOSITE_C10_INPUT_INVALID');}
 const {history,base,extended,authorization,observation,signature}=input;
 const binding=reviewCompositeC9MarkerBinding(history,base,extended,authorization,observation,signature,now);
 const contract=createCompositeC10Contract();
 const report={kind:'studio.composite.pg.c10.readiness',version:1,contractHash:contract.contractHash,
 markerBindingHash:binding.reviewHash,reviewedAt:now,declaredHistoryVerified:true,
 independentEvidenceVerified:false,physicalReadinessVerified:false,blockers,
 executable:false,credentialActivationAuthorized:false,fixtureExecutionAuthorized:false,installationAuthorized:false,publicationAuthorized:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function executeCompositeC10(input,now=Date.now()){
 reviewCompositeC10Readiness(input,now);
 assertCompositeFixtureExecutionAuthorized();
}
module.exports={createCompositeC10Contract,reviewCompositeC10Readiness,executeCompositeC10};
