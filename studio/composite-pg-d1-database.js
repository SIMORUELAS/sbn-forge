'use strict';
const crypto=require('node:crypto');
const {createCompositeC7Contract}=require('./composite-pg-c7-plan');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function createCompositeD1DatabaseContract(){
 const prior=createCompositeC7Contract();
 const steps=[
 {id:'create-closed',database:'postgres',transaction:false,sql:'CREATE DATABASE sbn_forge_composite_test OWNER sbn_forge_admin TEMPLATE template0 ALLOW_CONNECTIONS false'},
 {id:'revoke-public',database:'postgres',transaction:true,sql:'REVOKE CONNECT, CREATE, TEMPORARY ON DATABASE sbn_forge_composite_test FROM PUBLIC'},
 {id:'verify-closed',database:'postgres',transaction:true,sql:"SELECT datname, datallowconn, pg_get_userbyid(datdba) AS owner, EXISTS (SELECT 1 FROM aclexplode(COALESCE(datacl, acldefault('d', datdba))) a WHERE a.grantee = 0) AS public_acl FROM pg_database WHERE datname = 'sbn_forge_composite_test'"},
 {id:'open-after-commit',database:'postgres',transaction:true,sql:'ALTER DATABASE sbn_forge_composite_test ALLOW_CONNECTIONS true'},
 {id:'create-schema',database:'sbn_forge_composite_test',transaction:true,sql:'CREATE SCHEMA product_hub AUTHORIZATION sbn_forge_admin'}
 ].map(Object.freeze);
 const report={kind:'studio.composite.pg.d1.database-contract',version:1,priorContractHash:prior.contractHash,
 steps:Object.freeze(steps),freshDatabaseRequired:true,independentAdminRequired:true,exclusiveReservationRequired:true,
 verifyCommittedAclBeforeOpen:true,automaticRetryAllowed:false,automaticDropAllowed:false,executable:false,certified:false};
 return Object.freeze({...report,contractHash:digest(report)});
}
function reviewCompositeD1ClosedDatabase(observation,now=Date.now()){
 const contract=createCompositeD1DatabaseContract();
 if(!observation||observation.contractHash!==contract.contractHash||!Number.isSafeInteger(now)||
 !Number.isSafeInteger(observation.observedAt)||observation.observedAt>now||now-observation.observedAt>60000||
 observation.database!=='postgres'||observation.sessionUser!=='sbn_forge_admin'||observation.currentUser!=='sbn_forge_admin'||
 observation.revocationCommitted!==true||!Array.isArray(observation.rows)||observation.rows.length!==1){
 throw new Error('COMPOSITE_D1_CLOSED_DATABASE_INVALID');
 }
 const row=observation.rows[0];
 if(!row||row.datname!=='sbn_forge_composite_test'||row.datallowconn!==false||row.owner!=='sbn_forge_admin'||row.public_acl!==false){
 throw new Error('COMPOSITE_D1_CLOSED_DATABASE_UNSAFE');
 }
 const report={kind:'studio.composite.pg.d1.closed-database-review',version:1,contractHash:contract.contractHash,
 observationHash:digest(observation),declaredClosedStateMatched:true,independentEvidenceVerified:false,
 committedAclIndependentlyVerified:false,connectionOpeningAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
function executeCompositeD1Database(){throw new Error('COMPOSITE_D1_PHYSICAL_EXECUTOR_DISABLED');}
module.exports={createCompositeD1DatabaseContract,reviewCompositeD1ClosedDatabase,executeCompositeD1Database};
