'use strict';
const crypto=require('node:crypto');
const {createCompositeC9Contract}=require('./composite-pg-c9-contract');
const {normalizeCompositeC9Catalog}=require('./composite-pg-c9-catalog');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function createCompositeC9ExtendedContract(){
 const c=createCompositeC9Contract(),role=c.target.role;
 const queries=[
 ['databaseGrantOptions',"SELECT d.oid,p.privilege,pg_catalog.has_database_privilege($1,d.oid,p.privilege || ' WITH GRANT OPTION') AS grantable FROM pg_catalog.pg_database d CROSS JOIN unnest(ARRAY['CONNECT','CREATE','TEMPORARY']) p(privilege) ORDER BY d.oid,p.privilege"],
 ['schemaGrantOptions',"SELECT n.oid,p.privilege,pg_catalog.has_schema_privilege($1,n.oid,p.privilege || ' WITH GRANT OPTION') AS grantable FROM pg_catalog.pg_namespace n CROSS JOIN unnest(ARRAY['USAGE','CREATE']) p(privilege) ORDER BY n.oid,p.privilege"],
 ['tablePrivileges',"SELECT c.oid,p.privilege,pg_catalog.has_table_privilege($1,c.oid,p.privilege) AS allowed,pg_catalog.has_table_privilege($1,c.oid,p.privilege || ' WITH GRANT OPTION') AS grantable FROM pg_catalog.pg_class c CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p(privilege) WHERE c.relkind IN ('r','p','v','m','f') ORDER BY c.oid,p.privilege"],
 ['sequencePrivileges',"SELECT c.oid,p.privilege,pg_catalog.has_sequence_privilege($1,c.oid,p.privilege) AS allowed,pg_catalog.has_sequence_privilege($1,c.oid,p.privilege || ' WITH GRANT OPTION') AS grantable FROM pg_catalog.pg_class c CROSS JOIN unnest(ARRAY['USAGE','SELECT','UPDATE']) p(privilege) WHERE c.relkind='S' ORDER BY c.oid,p.privilege"],
 ['columnPrivileges',"SELECT c.oid,a.attnum,p.privilege,pg_catalog.has_column_privilege($1,c.oid,a.attnum,p.privilege) AS allowed,pg_catalog.has_column_privilege($1,c.oid,a.attnum,p.privilege || ' WITH GRANT OPTION') AS grantable FROM pg_catalog.pg_class c JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(privilege) WHERE c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.oid,a.attnum,p.privilege"],
 ['columnInventory',"SELECT c.oid,a.attnum FROM pg_catalog.pg_class c JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid WHERE c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.oid,a.attnum"]
 ].map(([id,sql])=>Object.freeze({id,sql,parameters:Object.freeze(id==='columnInventory'?[]:[role])}));
 const report={kind:'studio.composite.pg.c9.extended-contract',version:1,privilegeContractHash:c.contractHash,queries:Object.freeze(queries),
 sameSnapshotRequired:true,executable:false,liveInspectionAuthorized:false,certified:false};
 return Object.freeze({...report,contractHash:digest(report)});
}
function reviewCompositeC9ExtendedCatalog(base,extended,now=Date.now()){
 const prior=normalizeCompositeC9Catalog(base,now),c=createCompositeC9ExtendedContract();
 const fail=()=>{throw new Error('COMPOSITE_C9_EXTENDED_ROWS_INVALID');};
 if(!extended||extended.contractHash!==c.contractHash||extended.baseEvidenceHash!==digest(base)||
    extended.observedAt!==base.observedAt||!Array.isArray(extended.results)||extended.results.length!==c.queries.length||
    !c.queries.every((q,i)=>extended.results[i]?.id===q.id&&Array.isArray(extended.results[i].rows))){fail();}
 const b=Object.fromEntries(base.results.map(r=>[r.id,r.rows]));
 const e=Object.fromEntries(extended.results.map(r=>[r.id,r.rows]));
 const blockers=[...prior.blockers];
 const tables=b.relations.filter(r=>['r','p','v','m','f'].includes(r.relkind));
 const sequences=b.relations.filter(r=>r.relkind==='S');
 const marker=tables.find(r=>r.nspname==='public'&&r.relname==='sbn_forge_composite_test_authorization');
 const tableIds=new Set(tables.map(r=>r.oid));
 const columnKeys=new Set();
 for(const r of e.columnInventory){
   if(!tableIds.has(r.oid)||!Number.isSafeInteger(r.attnum)||r.attnum<=0||columnKeys.has(r.oid+':'+r.attnum)){fail();}
   columnKeys.add(r.oid+':'+r.attnum);
 }
 for(const r of b.markerColumns){if(!columnKeys.has(marker.oid+':'+r.attnum)){fail();}}
 function matrix(id,keys,privileges,keyOf,hasAllowed,check){
   const expected=new Set(keys.flatMap(k=>privileges.map(p=>k+':'+p)));
   for(const row of e[id]){
     if(!expected.delete(keyOf(row)+':'+row.privilege)||typeof row.grantable!=='boolean'||
       (hasAllowed&&typeof row.allowed!=='boolean')){fail();}
     if(row.grantable){blockers.push('GRANT_OPTION_'+id);}
     if(hasAllowed&&row.allowed){check(row);}
   }
   if(expected.size){fail();}
 }
 const key=r=>String(r.oid);
 const tablePriv=['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'];
 const columnPriv=['SELECT','INSERT','UPDATE','REFERENCES'];
 matrix('databaseGrantOptions',b.databases.map(key),['CONNECT','CREATE','TEMPORARY'],key,false,()=>{});
 matrix('schemaGrantOptions',b.schemas.map(key),['USAGE','CREATE'],key,false,()=>{});
 matrix('tablePrivileges',tables.map(key),tablePriv,key,true,r=>{
   if(r.oid===marker.oid&&r.privilege==='SELECT'){return;}
   if(r.privilege!=='SELECT'){blockers.push('UNEXPECTED_TABLE_WRITE');}
   else if(!['pg_catalog','information_schema'].includes(tables.find(t=>t.oid===r.oid).nspname)){blockers.push('UNEXPECTED_TABLE_READ');}
 });
 matrix('sequencePrivileges',sequences.map(key),['USAGE','SELECT','UPDATE'],key,true,()=>blockers.push('UNEXPECTED_SEQUENCE_PRIVILEGE'));
 matrix('columnPrivileges',[...columnKeys],columnPriv,r=>r.oid+':'+r.attnum,true,r=>{
   if(r.oid===marker.oid&&r.privilege==='SELECT'){return;}
   if(r.privilege!=='SELECT'){blockers.push('UNEXPECTED_COLUMN_WRITE');}
   else if(!['pg_catalog','information_schema'].includes(tables.find(t=>t.oid===r.oid).nspname)){blockers.push('UNEXPECTED_COLUMN_READ');}
 });
 for(const r of b.marker){
   const x=e.tablePrivileges.find(v=>v.oid===marker.oid&&v.privilege===r.privilege);
   if(x.allowed!==r.allowed||x.grantable!==r.grantable){fail();}
 }
 for(const r of b.markerColumns){
   const x=e.columnPrivileges.find(v=>v.oid===marker.oid&&v.attnum===r.attnum&&v.privilege===r.privilege);
   if(x.allowed!==r.allowed||x.grantable!==r.grantable){fail();}
 }
 const report={kind:'studio.composite.pg.c9.extended-review',version:1,baseReviewHash:prior.reviewHash,
 extendedEvidenceHash:digest(extended),declaredMatricesMatched:blockers.length===0,blockers:Object.freeze([...new Set(blockers)]),
 sameSnapshotVerified:false,independentEvidenceVerified:false,effectivePrivilegesVerified:false,
 executable:false,credentialActivationAuthorized:false,certified:false};
 return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={createCompositeC9ExtendedContract,reviewCompositeC9ExtendedCatalog};
