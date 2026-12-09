'use strict';
const crypto=require('node:crypto');
const {createCompositeD1DatabaseContract}=require('./composite-pg-d1-database');
const {reviewCompositeD1LedgerAdmission}=require('./composite-pg-d1-admission');
const {reviewCompositeD1Isolation}=require('./composite-pg-d1-isolation');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function reviewCompositeD1Readiness(input,now=Date.now()){
 const database=createCompositeD1DatabaseContract();
 const ledger=reviewCompositeD1LedgerAdmission(input.inventory,input.authorization,input.trust,now);
 const isolation=reviewCompositeD1Isolation(input.base,input.extended,input.marker,input.isolation,now);
 const report={kind:'studio.composite.pg.d1.readiness',version:1,databaseContractHash:database.contractHash,
 ledgerAdmissionHash:ledger.reviewHash,isolationReviewHash:isolation.reviewHash,
 declaredReviewsMatched:isolation.declaredIsolationMatched,
 blockers:Object.freeze([...isolation.blockers,'INDEPENDENT_TRUST_REQUIRED','PHYSICAL_IDENTITY_REQUIRED',
 'PROTECTED_ATOMIC_LEDGER_REQUIRED','LEGACY_LEDGER_MIGRATION_REQUIRED','INDEPENDENT_CATALOG_SNAPSHOT_REQUIRED',
 'MARKER_INDEX_AND_RELATION_REVIEW_REQUIRED','EXPLICIT_OPERATION_APPROVAL_REQUIRED','PHYSICAL_EXECUTOR_DISABLED']),
 physicalAdmissionAuthorized:false,credentialActivationAuthorized:false,fixtureExecutionAuthorized:false,
 automaticRetryAllowed:false,lockReleaseAllowed:false,installationAuthorized:false,publicationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function executeCompositeD1(){throw new Error('COMPOSITE_D1_PHYSICAL_EXECUTOR_DISABLED');}
module.exports={reviewCompositeD1Readiness,executeCompositeD1};
