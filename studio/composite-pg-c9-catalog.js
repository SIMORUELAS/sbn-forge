'use strict';
const crypto=require('node:crypto');
const {reviewCompositeC9InspectionEnvelope}=require('./composite-pg-c9-inspection');
const {createCompositeC9Contract}=require('./composite-pg-c9-contract');
const {reviewCompositeC8Role}=require('./composite-pg-c8-contract');
const {validateSystemIdentifier}=require('./composite-pg-instance-identity');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const invalid=()=>{throw new Error('COMPOSITE_C9_CATALOG_ROWS_INVALID');};
function unique(rows,key){
  const keys=rows.map(key);
  if(keys.some(k=>k===undefined || k===null) || new Set(keys).size!==keys.length){invalid();}
}
function bool(v){if(typeof v!=='boolean'){invalid();}return v;}
function name(v){if(typeof v!=='string'||!v.length||v.includes('\u0000')){invalid();}return v;}
function oid(v){if(!Number.isInteger(v)||v<=0||v>4294967295){invalid();}return v;}
function normalizeCompositeC9Catalog(envelope,now=Date.now()){
  const coverage=reviewCompositeC9InspectionEnvelope(envelope,now);
  if(!coverage.declaredCoverageMatched){invalid();}
  const rows=Object.fromEntries(envelope.results.map(r=>[r.id,r.rows]));
  const c=createCompositeC9Contract();
  const identity=rows.identity[0],r=rows.role[0];
  if(identity.database!==c.target.database||identity.session_user!=='sbn_forge_admin'||identity.current_user!=='sbn_forge_admin'){invalid();}
  validateSystemIdentifier(identity.system_identifier);
  oid(r.oid);
  const role=reviewCompositeC8Role({role:r.rolname,attributes:{superuser:bool(r.rolsuper),createdb:bool(r.rolcreatedb),
    createrole:bool(r.rolcreaterole),replication:bool(r.rolreplication),bypassrls:bool(r.rolbypassrls),
    inherit:bool(r.rolinherit),login:bool(r.rolcanlogin)},memberships:rows.memberships,members:[],passwordAbsent:bool(r.password_absent)});
  const blockers=[];
  for(const id of ['databases','schemas','relations','defaults','functions']){unique(rows[id],x=>oid(x.oid));}
  unique(rows.databases,x=>name(x.datname));unique(rows.schemas,x=>name(x.nspname));
  const db=rows.databases.find(x=>x.datname===c.target.database);
  const hub=rows.schemas.find(x=>x.nspname===c.target.schema);
  const pub=rows.schemas.find(x=>x.nspname==='public');
  if(!db||!hub||!pub){invalid();}
  for(const x of rows.databases){
    name(x.owner);bool(x.datallowconn);bool(x.connect);bool(x.create);bool(x.temporary);
    if(x.datname!==c.target.database&&(x.connect||x.create||x.temporary)){blockers.push('EXTERNAL_DATABASE_PRIVILEGE');}
    if(x.owner===c.target.role){blockers.push('UNEXPECTED_DATABASE_OWNER');}
  }
  for(const x of rows.schemas){
    name(x.owner);bool(x.usage);bool(x.create);
    if(x.nspname!==c.target.schema&&x.create){blockers.push('EXTERNAL_SCHEMA_CREATE');}
    if(x.owner===c.target.role){blockers.push('UNEXPECTED_SCHEMA_OWNER');}
  }
  if(db.owner!=='sbn_forge_admin'||hub.owner!=='sbn_forge_admin'||!db.datallowconn){blockers.push('TARGET_OWNER_OR_STATE');}
  const marker=rows.relations.filter(x=>x.nspname==='public'&&x.relname==='sbn_forge_composite_test_authorization');
  if(marker.length!==1||marker[0].relkind!=='r'||marker[0].owner!=='sbn_forge_admin'){invalid();}
  unique(rows.marker,x=>name(x.privilege));
  const actual={database:{CONNECT:db.connect,CREATE:db.create,TEMPORARY:db.temporary},
    productHub:{USAGE:hub.usage,CREATE:hub.create},publicSchema:{USAGE:pub.usage,CREATE:pub.create},marker:{}};
  for(const x of rows.marker){
    if(x.oid!==marker[0].oid||x.relkind!=='r'||x.owner!==marker[0].owner||!Object.hasOwn(c.policy.marker,x.privilege)){invalid();}
    actual.marker[x.privilege]=bool(x.allowed);
    if(bool(x.grantable)){blockers.push('MARKER_GRANT_OPTION');}
  }
  const columns=new Map();
  for(const x of rows.markerColumns){
    const n=oid(x.attnum);name(x.attname);
    if(!['SELECT','INSERT','UPDATE','REFERENCES'].includes(x.privilege)){invalid();}
    if(!columns.has(n)){columns.set(n,{name:x.attname,privileges:new Set()});}
    const col=columns.get(n);
    if(col.name!==x.attname||col.privileges.has(x.privilege)){invalid();}
    col.privileges.add(x.privilege);
    if(bool(x.allowed)!==(x.privilege==='SELECT')||bool(x.grantable)){blockers.push('MARKER_COLUMN_PRIVILEGE');}
  }
  if([...columns.values()].some(x=>x.privileges.size!==4)){invalid();}
  unique([...columns.values()],x=>x.name);
  for(const [scope,expected] of Object.entries(c.policy)){
    if(!Object.entries(expected).every(([k,v])=>actual[scope][k]===v)){blockers.push('PRIVILEGE_MISMATCH_'+scope);}
  }
  for(const x of rows.relations){
    name(x.nspname);name(x.relname);name(x.owner);name(x.relkind);
    if(x.owner===c.target.role){blockers.push('UNEXPECTED_RELATION_OWNER');}
  }
  for(const x of rows.functions){
    name(x.nspname);name(x.proname);name(x.owner);
    const definer=bool(x.prosecdef),executable=bool(x.executable);
    if(definer&&executable){blockers.push('EXECUTABLE_SECURITY_DEFINER_REVIEW_REQUIRED');}
    if(x.owner===c.target.role){blockers.push('UNEXPECTED_FUNCTION_OWNER');}
  }
  if(rows.defaults.length){blockers.push('DEFAULT_ACL_REVIEW_REQUIRED');}
  const report={kind:'studio.composite.pg.c9.catalog-review',version:1,coverageReviewHash:coverage.reviewHash,
    roleReviewHash:role.reviewHash,identifierHash:crypto.createHash('sha256').update(identity.system_identifier).digest('hex'),
    declaredSubsetMatched:blockers.length===0,blockers:Object.freeze([...new Set(blockers)]),
    remainingChecks:Object.freeze(['EXTERNAL_OBJECT_AND_SEQUENCE_PRIVILEGES','DATABASE_AND_SCHEMA_GRANT_OPTIONS','MARKER_SCHEMA_AND_CONTENT','CROSS_DATABASE_COVERAGE','INDEPENDENT_EVIDENCE']),
    effectivePrivilegesVerified:false,independentEvidenceVerified:false,executable:false,credentialActivationAuthorized:false,certified:false};
  return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={normalizeCompositeC9Catalog};
