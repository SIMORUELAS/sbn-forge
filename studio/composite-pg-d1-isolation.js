'use strict';
const crypto=require('node:crypto');
const {reviewCompositeC9Marker}=require('./composite-pg-c9-marker');
const {reviewCompositeC9ExtendedCatalog}=require('./composite-pg-c9-extended');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function createCompositeD1IsolationContract(){
 const report={kind:'studio.composite.pg.d1.isolation-contract',version:1,queries:Object.freeze([
 {id:'databases',sql:"SELECT oid,datname,datallowconn,pg_catalog.has_database_privilege($1,oid,'CONNECT') AS connect,pg_catalog.has_database_privilege($1,oid,'CREATE') AS create,pg_catalog.has_database_privilege($1,oid,'TEMPORARY') AS temporary FROM pg_catalog.pg_database ORDER BY oid",parameters:['sbn_forge_composite_runner']},
 {id:'constraints',sql:"SELECT conname,contype,convalidated,condeferrable,condeferred,conkey FROM pg_catalog.pg_constraint WHERE conrelid='public.sbn_forge_composite_test_authorization'::regclass ORDER BY conname",parameters:[]},
 {id:'triggers',sql:"SELECT tgname FROM pg_catalog.pg_trigger WHERE tgrelid='public.sbn_forge_composite_test_authorization'::regclass ORDER BY tgname",parameters:[]},
 {id:'rules',sql:"SELECT rulename FROM pg_catalog.pg_rewrite WHERE ev_class='public.sbn_forge_composite_test_authorization'::regclass ORDER BY rulename",parameters:[]}
 ].map(q=>Object.freeze({...q,parameters:Object.freeze(q.parameters)}))),readOnlyRequired:true,sameSnapshotRequired:true,externalMutationAllowed:false,executable:false,certified:false};
 return Object.freeze({...report,contractHash:digest(report)});
}
function reviewCompositeD1Isolation(base,extended,marker,observation,now=Date.now()){
 const prior=reviewCompositeC9ExtendedCatalog(base,extended,now);
 const m=reviewCompositeC9Marker(base,extended,marker,now);
 const c=createCompositeD1IsolationContract();
 const fail=()=>{throw new Error('COMPOSITE_D1_ISOLATION_INVALID');};
 if(!observation||observation.contractHash!==c.contractHash||observation.markerReviewHash!==m.reviewHash||
 observation.observedAt!==base.observedAt||!Array.isArray(observation.results)||observation.results.length!==c.queries.length||
 !c.queries.every((q,i)=>observation.results[i]?.id===q.id&&Array.isArray(observation.results[i].rows))){fail();}
 const rows=Object.fromEntries(observation.results.map(r=>[r.id,r.rows]));
 const databases=base.results.find(r=>r.id==='databases').rows;
 const expected=new Map(databases.map(r=>[r.oid,r]));
 const blockers=[...prior.blockers];
 for(const r of rows.databases){
 if(!r||!expected.has(r.oid)||expected.get(r.oid).datname!==r.datname||
 !['datallowconn','connect','create','temporary'].every(k=>typeof r[k]==='boolean')){fail();}
 if(!['datallowconn','connect','create','temporary'].every(k=>r[k]===expected.get(r.oid)[k])){blockers.push('DATABASE_SNAPSHOT_MISMATCH');}
 expected.delete(r.oid);
 if(r.datname==='sbn_forge_composite_test'){
 if(!r.datallowconn||!r.connect||r.create||r.temporary){blockers.push('TARGET_DATABASE_PRIVILEGES');}
 }else if(r.connect||r.create||r.temporary){blockers.push('EXTERNAL_DATABASE_PRIVILEGES');}
 }
 if(expected.size){fail();}
 const pk=rows.constraints[0];
 if(rows.constraints.length!==1||pk?.contype!=='p'||pk.convalidated!==true||pk.condeferrable!==false||
 pk.condeferred!==false||!Array.isArray(pk.conkey)||pk.conkey.length!==2||pk.conkey[0]!==1||pk.conkey[1]!==2){
 blockers.push('MARKER_PRIMARY_KEY_INVALID');}
 if(rows.triggers.length||rows.rules.length){blockers.push('MARKER_BEHAVIOR_UNEXPECTED');}
 const report={kind:'studio.composite.pg.d1.isolation-review',version:1,contractHash:c.contractHash,
 markerReviewHash:m.reviewHash,observationHash:digest(observation),blockers:Object.freeze([...new Set(blockers)]),
 declaredIsolationMatched:blockers.length===0,independentEvidenceVerified:false,sameSnapshotVerified:false,
 effectivePrivilegesVerified:false,markerConstraintsVerified:false,credentialActivationAuthorized:false,executable:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={createCompositeD1IsolationContract,reviewCompositeD1Isolation};
