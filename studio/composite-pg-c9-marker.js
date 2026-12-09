'use strict';
const crypto=require('node:crypto');
const {createCompositePgProvisioningPlan}=require('./composite-pg-provisioning-plan');
const {reviewCompositeC9ExtendedCatalog}=require('./composite-pg-c9-extended');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function createCompositeC9MarkerContract(){
 const p=createCompositePgProvisioningPlan();
 const report={kind:'studio.composite.pg.c9.marker-contract',version:1,provisioningPlanHash:p.planHash,
 marker:Object.freeze({...p.marker}),owner:'sbn_forge_admin',
 columns:Object.freeze([{name:'database_name',type:'text'},{name:'purpose',type:'text'},{name:'enabled',type:'boolean'}].map(Object.freeze)),
 createSql:'CREATE TABLE public.sbn_forge_composite_test_authorization (database_name text NOT NULL, purpose text NOT NULL, enabled boolean NOT NULL DEFAULT false, PRIMARY KEY (database_name,purpose))',
 seedSql:"INSERT INTO public.sbn_forge_composite_test_authorization (database_name,purpose,enabled) VALUES ('sbn_forge_composite_test','composite-api-integration',false)",
 readSql:'SELECT database_name,purpose,enabled FROM public.sbn_forge_composite_test_authorization',
 activationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,contractHash:digest(report)});
}
function reviewCompositeC9Marker(base,extended,observation,now=Date.now()){
 const prior=reviewCompositeC9ExtendedCatalog(base,extended,now),c=createCompositeC9MarkerContract();
 const marker=base.results.find(r=>r.id==='relations').rows.find(r=>r.nspname===c.marker.schema&&r.relname===c.marker.table);
 if(!observation||observation.contractHash!==c.contractHash||observation.extendedReviewHash!==prior.reviewHash||
    observation.observedAt!==base.observedAt||observation.oid!==marker.oid||observation.owner!==c.owner||
    !Array.isArray(observation.columns)||observation.columns.length!==c.columns.length||
    !c.columns.every((col,i)=>observation.columns[i]?.name===col.name&&observation.columns[i]?.type===col.type&&observation.columns[i]?.notNull===true)||
    !Array.isArray(observation.rows)||observation.rows.length!==1||
    observation.rows[0]?.database_name!==c.marker.databaseName||observation.rows[0]?.purpose!==c.marker.purpose||
    observation.rows[0]?.enabled!==false){throw new Error('COMPOSITE_C9_MARKER_INVALID');}
 const observedColumns=new Set(base.results.find(r=>r.id==='markerColumns').rows.map(r=>r.attname));
 if(observedColumns.size!==c.columns.length||!c.columns.every(col=>observedColumns.has(col.name))){
   throw new Error('COMPOSITE_C9_MARKER_INVALID');
 }
 const report={kind:'studio.composite.pg.c9.marker-review',version:1,contractHash:c.contractHash,
 extendedReviewHash:prior.reviewHash,observationHash:digest(observation),declaredMarkerMatched:true,
 declaredPrivilegesMatched:prior.declaredMatricesMatched,independentEvidenceVerified:false,
 markerActivationAuthorized:false,effectivePrivilegesVerified:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={createCompositeC9MarkerContract,reviewCompositeC9Marker};
