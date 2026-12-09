'use strict';
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {reviewCompositeC9Approval,persistCompositeC9Reservation}=require('./composite-pg-c9-approval');
const scenarios=Object.freeze(['success','rejected','unknown','interrupted','unsafePrivileges']);
async function simulateCompositeC9Review(history,base,extended,authorization,scenario){
 if(!scenarios.includes(scenario)){throw new Error('COMPOSITE_C9_SCENARIO_INVALID');}
 const approval=reviewCompositeC9Approval(history,base,extended,authorization);
 const directory=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'forge-c9-simulation-')));
 try{
   const reservation=await persistCompositeC9Reservation(directory,approval);
   const report={kind:'studio.composite.pg.c9.simulation',version:1,synthetic:true,
     approvalReviewHash:approval.reviewHash,reservationHash:reservation.recordHash,scenario,
     status:scenario==='success'?'SYNTHETIC_SUCCESS':'RECONCILIATION_REQUIRED',
     lockRetainedInSimulation:reservation.lockRetained,authorizationConsumedInSimulation:reservation.consumptionRecorded,
     automaticRetryAllowed:false,lockReleaseAllowed:false,independentEvidenceVerified:false,
     effectivePrivilegesVerified:false,privilegesModified:false,executable:false,provisioningAuthorized:false,
     credentialActivationAuthorized:false,fixtureExecutionAuthorized:false,installationAuthorized:false,publicationAuthorized:false,certified:false};
   return Object.freeze({...report,reviewHash:crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex')});
 }finally{await fs.rm(directory,{recursive:true,force:true});}
}
module.exports={simulateCompositeC9Review};
