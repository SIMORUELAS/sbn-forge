'use strict';
const crypto=require('node:crypto');
const {validateSystemIdentifier}=require('./composite-pg-instance-identity');
const {reviewCompositeC10CredentialApproval}=require('./composite-pg-c10-credential-approval');
const {assertCompositeFixtureExecutionAuthorized}=require('./composite-pg-execution-gate');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function createCompositeC10ConnectionContract(){
 const report={kind:'studio.composite.pg.c10.connection-contract',version:1,
 host:'127.0.0.1',port:55439,database:'sbn_forge_composite_test',role:'sbn_forge_composite_runner',
 sql:"SELECT current_database() AS database_name, current_user AS role_name, session_user AS session_role, inet_server_addr()::text AS address, inet_server_port() AS port, current_setting('server_version_num')::integer AS server_version, pg_is_in_recovery() AS in_recovery",
 readOnlyRequired:true,sameClientRequired:true,independentAdminIdentityRequired:true,executable:false,certified:false};
 return Object.freeze({...report,contractHash:digest(report)});
}
function reviewCompositeC10Connection(input,authorization,observation,now=Date.now()){
 const approval=reviewCompositeC10CredentialApproval(input,authorization,now);
 const contract=createCompositeC10ConnectionContract();
 const identity=input.base.results.find(r=>r.id==='identity').rows[0];
 if(!observation||observation.contractHash!==contract.contractHash||
 observation.approvalReviewHash!==approval.reviewHash||
 !Number.isSafeInteger(observation.observedAt)||observation.observedAt<approval.issuedAt||
 observation.observedAt>now||now-observation.observedAt>60000||
 observation.address!==contract.host||observation.port!==contract.port||
 observation.database_name!==contract.database||observation.role_name!==contract.role||
 observation.session_role!==contract.role||!Number.isSafeInteger(observation.server_version)||
 observation.server_version<150000||observation.server_version>=160000||
 observation.in_recovery!==false||validateSystemIdentifier(observation.systemIdentifier)!==identity.system_identifier){
 throw new Error('COMPOSITE_C10_CONNECTION_MISMATCH');
 }
 const report={kind:'studio.composite.pg.c10.connection-review',version:1,contractHash:contract.contractHash,
 approvalReviewHash:approval.reviewHash,observationHash:digest(observation),declaredConnectionMatched:true,
 independentIdentityVerified:false,sameClientVerified:false,liveConnectionVerified:false,
 effectivePrivilegesVerified:false,credentialActivationAuthorized:false,fixtureExecutionAuthorized:false,
 executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function executeCompositeC10Connection(){assertCompositeFixtureExecutionAuthorized();}
module.exports={createCompositeC10ConnectionContract,reviewCompositeC10Connection,executeCompositeC10Connection};
