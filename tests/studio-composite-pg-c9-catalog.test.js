'use strict';
const {createCompositeC9InspectionContract}=require('../studio/composite-pg-c9-inspection');
const {createCompositeC9Contract}=require('../studio/composite-pg-c9-contract');
const {normalizeCompositeC9Catalog}=require('../studio/composite-pg-c9-catalog');
const now=100000;
function fixture(){
 const c=createCompositeC9Contract(),owner='sbn_forge_admin';
 const data={identity:[{database:c.target.database,session_user:owner,current_user:owner,system_identifier:'123456789'}],
 role:[{oid:10,rolname:c.target.role,rolsuper:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false,rolbypassrls:false,rolinherit:false,rolcanlogin:false,password_absent:true}],
 memberships:[],databases:[{oid:1,datname:c.target.database,owner,datallowconn:true,connect:true,create:false,temporary:false}],
 schemas:[{oid:2,nspname:'product_hub',owner,usage:true,create:true},{oid:3,nspname:'public',owner,usage:true,create:false}],
 relations:[{oid:4,nspname:'public',relname:'sbn_forge_composite_test_authorization',relkind:'r',owner}],
 marker:Object.entries(c.policy.marker).map(([privilege,allowed])=>({oid:4,relkind:'r',owner,privilege,allowed,grantable:false})),
 markerColumns:['SELECT','INSERT','UPDATE','REFERENCES'].map(privilege=>({attnum:1,attname:'id',privilege,allowed:privilege==='SELECT',grantable:false})),
 defaults:[],functions:[{oid:5,nspname:'pg_catalog',proname:'example',owner,prosecdef:false,executable:true}]};
 const contract=createCompositeC9InspectionContract();
 return {contractHash:contract.contractHash,observedAt:now,results:contract.queries.map(q=>({id:q.id,rows:data[q.id]}))};
}
const rows=(f,id)=>f.results.find(r=>r.id===id).rows;
test('matching subset is not effective certification',()=>{expect(normalizeCompositeC9Catalog(fixture(),now)).toMatchObject({declaredSubsetMatched:true,effectivePrivilegesVerified:false,credentialActivationAuthorized:false});});
test.each(['databases','schemas','relations','functions','marker','markerColumns'])('rejects duplicate rows %s',id=>{
 const f=fixture();const r=rows(f,id);if(id==='marker'){r[1]={...r[0]};}else{r.push({...r[0]});}
 expect(()=>normalizeCompositeC9Catalog(f,now)).toThrow('COMPOSITE_C9_CATALOG_ROWS_INVALID');
});
test('rejects incomplete column privilege matrix',()=>{const f=fixture();rows(f,'markerColumns').pop();expect(()=>normalizeCompositeC9Catalog(f,now)).toThrow('COMPOSITE_C9_CATALOG_ROWS_INVALID');});
test('rejects substituted marker oid',()=>{const f=fixture();rows(f,'marker')[0].oid=99;expect(()=>normalizeCompositeC9Catalog(f,now)).toThrow('COMPOSITE_C9_CATALOG_ROWS_INVALID');});
test.each([['databases','connect',false,'PRIVILEGE_MISMATCH_database'],['schemas','create',false,'PRIVILEGE_MISMATCH_productHub'],['marker','grantable',true,'MARKER_GRANT_OPTION'],['markerColumns','grantable',true,'MARKER_COLUMN_PRIVILEGE'],['functions','prosecdef',true,'EXECUTABLE_SECURITY_DEFINER_REVIEW_REQUIRED']])('blocks unsafe %s %s',(id,key,value,blocker)=>{
 const f=fixture();rows(f,id)[0][key]=value;expect(normalizeCompositeC9Catalog(f,now).blockers).toContain(blocker);
});
test('blocks external database access',()=>{const f=fixture();rows(f,'databases').push({...rows(f,'databases')[0],oid:99,datname:'postgres'});expect(normalizeCompositeC9Catalog(f,now).blockers).toContain('EXTERNAL_DATABASE_PRIVILEGE');});
test('blocks default ACL pending review',()=>{const f=fixture();rows(f,'defaults').push({oid:99});expect(normalizeCompositeC9Catalog(f,now).blockers).toContain('DEFAULT_ACL_REVIEW_REQUIRED');});
test('rejects string boolean',()=>{const f=fixture();rows(f,'databases')[0].connect='true';expect(()=>normalizeCompositeC9Catalog(f,now)).toThrow('COMPOSITE_C9_CATALOG_ROWS_INVALID');});
