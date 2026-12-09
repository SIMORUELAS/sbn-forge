'use strict';
const crypto=require('node:crypto');
const {createCompositeC9Contract}=require('./composite-pg-c9-contract');
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
function createCompositeC9InspectionContract(){
  const c=createCompositeC9Contract();
  const role=c.target.role;
  const queries=[
    ['identity','SELECT current_database() AS database, session_user AS session_user, current_user AS current_user, system_identifier::text FROM pg_catalog.pg_control_system()',[]],
    ['role','SELECT oid, rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit, rolcanlogin, rolpassword IS NULL AS password_absent FROM pg_catalog.pg_authid WHERE rolname=$1',[role]],
    ['memberships','SELECT m.roleid,m.member,m.grantor,m.admin_option FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.roleid OR r.oid=m.member WHERE r.rolname=$1',[role]],
    ['databases','SELECT d.oid,d.datname,d.datallowconn,pg_catalog.pg_get_userbyid(d.datdba) AS owner,pg_catalog.has_database_privilege($1,d.oid,\'CONNECT\') AS connect,pg_catalog.has_database_privilege($1,d.oid,\'CREATE\') AS create,pg_catalog.has_database_privilege($1,d.oid,\'TEMPORARY\') AS temporary FROM pg_catalog.pg_database d ORDER BY d.oid',[role]],
    ['schemas','SELECT n.oid,n.nspname,pg_catalog.pg_get_userbyid(n.nspowner) AS owner,pg_catalog.has_schema_privilege($1,n.oid,\'USAGE\') AS usage,pg_catalog.has_schema_privilege($1,n.oid,\'CREATE\') AS create FROM pg_catalog.pg_namespace n ORDER BY n.oid',[role]],
    ['relations','SELECT c.oid,n.nspname,c.relname,c.relkind,pg_catalog.pg_get_userbyid(c.relowner) AS owner,c.relacl FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace ORDER BY c.oid',[]],
    ['marker','SELECT c.oid,c.relkind,pg_catalog.pg_get_userbyid(c.relowner) AS owner,p.privilege,pg_catalog.has_table_privilege($1,c.oid,p.privilege) AS allowed,pg_catalog.has_table_privilege($1,c.oid,p.privilege || \' WITH GRANT OPTION\') AS grantable FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace CROSS JOIN unnest(ARRAY[\'SELECT\',\'INSERT\',\'UPDATE\',\'DELETE\',\'TRUNCATE\',\'REFERENCES\',\'TRIGGER\']) AS p(privilege) WHERE n.nspname=$2 AND c.relname=$3',[role,'public','sbn_forge_composite_test_authorization']],
    ['markerColumns','SELECT a.attnum,a.attname,p.privilege,pg_catalog.has_column_privilege($1,c.oid,a.attnum,p.privilege) AS allowed,pg_catalog.has_column_privilege($1,c.oid,a.attnum,p.privilege || \' WITH GRANT OPTION\') AS grantable FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid CROSS JOIN unnest(ARRAY[\'SELECT\',\'INSERT\',\'UPDATE\',\'REFERENCES\']) AS p(privilege) WHERE n.nspname=$2 AND c.relname=$3 AND a.attnum>0 AND NOT a.attisdropped',[role,'public','sbn_forge_composite_test_authorization']],
    ['defaults','SELECT oid,defaclrole,defaclnamespace,defaclobjtype,defaclacl FROM pg_catalog.pg_default_acl ORDER BY oid',[]],
    ['functions','SELECT p.oid,n.nspname,p.proname,p.prosecdef,pg_catalog.pg_get_userbyid(p.proowner) AS owner,pg_catalog.has_function_privilege($1,p.oid,\'EXECUTE\') AS executable,p.proacl,p.proconfig FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace ORDER BY p.oid',[role]]
  ].map(([id,sql,parameters])=>Object.freeze({id,sql,parameters:Object.freeze(parameters)}));
  const report={kind:'studio.composite.pg.c9.inspection-contract',version:1,privilegeContractHash:c.contractHash,
    queries:Object.freeze(queries),readOnlyTransactionRequired:true,repeatableReadRequired:true,
    independentAdministratorRequired:true,externalDatabaseInspectionRequired:true,
    executable:false,liveInspectionAuthorized:false,certified:false};
  return Object.freeze({...report,contractHash:digest(report)});
}
function reviewCompositeC9InspectionEnvelope(envelope,now=Date.now()){
  const c=createCompositeC9InspectionContract();
  if(!envelope || envelope.contractHash!==c.contractHash || !Number.isSafeInteger(now) ||
      !Number.isSafeInteger(envelope.observedAt) || envelope.observedAt>now || now-envelope.observedAt>60000 ||
      !Array.isArray(envelope.results) || envelope.results.length!==c.queries.length ||
      !c.queries.every((q,i)=>envelope.results[i]?.id===q.id && Array.isArray(envelope.results[i].rows))){
    throw new Error('COMPOSITE_C9_INSPECTION_ENVELOPE_INVALID');
  }
  const blockers=[];
  for(const id of ['identity','role']){
    if(envelope.results.find(r=>r.id===id).rows.length!==1){blockers.push('CARDINALITY_'+id);}
  }
  if(envelope.results.find(r=>r.id==='marker').rows.length!==7){blockers.push('MARKER_CARDINALITY');}
  for(const id of ['databases','schemas','relations','markerColumns','functions']){
    if(envelope.results.find(r=>r.id===id).rows.length===0){blockers.push('EMPTY_'+id);}
  }
  const report={kind:'studio.composite.pg.c9.inspection-envelope-review',version:1,contractHash:c.contractHash,
    evidenceHash:digest(envelope),blockers:Object.freeze(blockers),declaredCoverageMatched:blockers.length===0,
    rowSemanticsVerified:false,independentEvidenceVerified:false,effectivePrivilegesVerified:false,
    executable:false,liveInspectionAuthorized:false,credentialActivationAuthorized:false,certified:false};
  return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={createCompositeC9InspectionContract,reviewCompositeC9InspectionEnvelope};
