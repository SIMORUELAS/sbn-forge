'use strict';
const crypto=require('node:crypto');
const {reviewCompositeC10Rehearsal}=require('./composite-pg-c10-rehearsal');
const {createCompositeSharedReservationContract}=require('./composite-pg-c10-shared-reservation');
function consolidateCompositeC10Evidence(input,authorization,connection,outcome,now=Date.now()){
 const review=reviewCompositeC10Rehearsal(input,authorization,connection,outcome,now);
 const reservation=createCompositeSharedReservationContract();
 const report={kind:'studio.composite.pg.c10.consolidated-review',version:1,
 rehearsalReviewHash:review.reviewHash,reservationContractHash:reservation.contractHash,
 status:review.status==='DECLARED_SUCCESS'?'DECLARED_REVIEW_COMPLETE':'RECONCILIATION_REQUIRED',
 blockers:Object.freeze(['INDEPENDENT_TRUST_REQUIRED','PHYSICAL_IDENTITY_REQUIRED','SHARED_LEDGER_MIGRATION_REQUIRED',
 'CROSS_DATABASE_PRIVILEGES_REQUIRED','MARKER_CONSTRAINTS_REQUIRED','C7_PUBLIC_CONNECT_WINDOW_REVIEW_REQUIRED',
 'CREDENTIAL_ACTIVATION_REQUIRED','LIVE_TRANSACTION_AND_HTTP_REQUIRED']),
 automaticRetryAllowed:false,lockReleaseAllowed:false,automaticCleanupAllowed:false,
 physicalCertification:false,softwareCertification:false,fixtureExecutionAuthorized:false,
 installationAuthorized:false,publicationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,evidenceHash:crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex')});
}
module.exports={consolidateCompositeC10Evidence};
