'use strict';
const {createCompositeC9InspectionContract}=require('../studio/composite-pg-c9-inspection');
const {createCompositeC9Contract}=require('../studio/composite-pg-c9-contract');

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

const crypto=require('node:crypto');
const {createCompositeC9ExtendedContract,reviewCompositeC9ExtendedCatalog}=require('../studio/composite-pg-c9-extended');
function setup(){
 const base=fixture(),c=createCompositeC9ExtendedContract();
 const matrix=(ids,privileges,allowed)=>ids.flatMap(oid=>privileges.map(privilege=>({oid,privilege,grantable:false,...(allowed?{allowed:privilege==='SELECT'}:{})})));
 const data={databaseGrantOptions:matrix([1],['CONNECT','CREATE','TEMPORARY'],false),
 schemaGrantOptions:matrix([2,3],['USAGE','CREATE'],false),
 tablePrivileges:matrix([4],['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'],true),
 sequencePrivileges:[],columnInventory:[{oid:4,attnum:1}],
 columnPrivileges:matrix([4],['SELECT','INSERT','UPDATE','REFERENCES'],true).map(r=>({...r,attnum:1}))};
 return {base,extended:{contractHash:c.contractHash,baseEvidenceHash:crypto.createHash('sha256').update(JSON.stringify(base)).digest('hex'),
 observedAt:now,results:c.queries.map(q=>({id:q.id,rows:data[q.id]}))}};
}
const review=x=>reviewCompositeC9ExtendedCatalog(x.base,x.extended,now);
const rows=(x,id)=>x.extended.results.find(r=>r.id===id).rows;
test('six read-only descriptors',()=>{expect(createCompositeC9ExtendedContract().queries).toHaveLength(6);expect(createCompositeC9ExtendedContract().executable).toBe(false);});
test('matching matrices do not certify effective privileges',()=>{expect(review(setup())).toMatchObject({declaredMatricesMatched:true,effectivePrivilegesVerified:false,sameSnapshotVerified:false});});
test.each(['databaseGrantOptions','schemaGrantOptions','tablePrivileges','columnPrivileges','columnInventory'])('rejects missing row %s',id=>{const x=setup();rows(x,id).pop();expect(()=>review(x)).toThrow('COMPOSITE_C9_EXTENDED_ROWS_INVALID');});
test.each(['databaseGrantOptions','schemaGrantOptions','tablePrivileges','columnPrivileges','columnInventory'])('rejects duplicate row %s',id=>{const x=setup();rows(x,id).push({...rows(x,id)[0]});expect(()=>review(x)).toThrow('COMPOSITE_C9_EXTENDED_ROWS_INVALID');});
test.each(['databaseGrantOptions','schemaGrantOptions'])('blocks grant option %s',id=>{const x=setup();rows(x,id)[0].grantable=true;expect(review(x).blockers).toContain('GRANT_OPTION_'+id);});
test('rejects contradictory marker permissions',()=>{const x=setup();rows(x,'tablePrivileges')[0].allowed=false;expect(()=>review(x)).toThrow('COMPOSITE_C9_EXTENDED_ROWS_INVALID');});
test('rejects substituted base hash',()=>{const x=setup();x.extended.baseEvidenceHash='bad';expect(()=>review(x)).toThrow('COMPOSITE_C9_EXTENDED_ROWS_INVALID');});
