'use strict';
const {createCompositeC9Contract,reviewCompositeC9Privileges}=require('../studio/composite-pg-c9-contract');
const {createCompositeC8Contract}=require('../studio/composite-pg-c8-contract');
const now=100000;
function fixture(){
  const c=createCompositeC9Contract();
  return {observedAt:now,database:c.target.database,sessionUser:'sbn_forge_admin',currentUser:'sbn_forge_admin',
    systemIdentifier:'123456789',role:{role:c.target.role,attributes:{...createCompositeC8Contract().attributes},
      memberships:[],members:[],passwordAbsent:true},
    privileges:JSON.parse(JSON.stringify(c.policy)),databaseOwner:'sbn_forge_admin',schemaOwner:'sbn_forge_admin',
    markerOwner:'sbn_forge_admin',externalDatabaseConnect:[],externalSchemaCreate:[],externalObjectWrite:[],
    unexpectedOwnership:[],grantOptions:[],unsafeDefaultPrivileges:[],unsafeSecurityDefiner:[],markerColumnWrite:[],
    inventoryComplete:true};
}
test('fixed SQL contract is transactional and non executable',()=>{
  const c=createCompositeC9Contract();
  expect(c).toMatchObject({transactionRequired:true,markerMustPreexist:true,executable:false,automaticExternalMutationAllowed:false});
  expect(c.sql).toHaveLength(10);
});
test('matching declared privileges do not establish effective verification',()=>{
  expect(reviewCompositeC9Privileges(fixture(),now)).toMatchObject({declaredPrivilegesMatched:true,effectivePrivilegesVerified:false,credentialActivationAuthorized:false});
});
test.each(Object.entries(createCompositeC9Contract().policy).flatMap(([scope,values])=>Object.keys(values).map(key=>[scope,key])))('rejects privilege change %s %s',(scope,key)=>{
  const f=fixture(); f.privileges[scope][key]=!f.privileges[scope][key];
  expect(reviewCompositeC9Privileges(f,now).blockers).toContain('PRIVILEGE_MISMATCH_'+scope);
});
test.each(['databaseOwner','schemaOwner','markerOwner'])('rejects ownership %s',field=>{
  const f=fixture();f[field]='other';
  expect(reviewCompositeC9Privileges(f,now).blockers).toContain('OWNER_MISMATCH_'+field);
});
test.each(['externalDatabaseConnect','externalSchemaCreate','externalObjectWrite','unexpectedOwnership','grantOptions','unsafeDefaultPrivileges','unsafeSecurityDefiner','markerColumnWrite'])('rejects unsafe or missing inventory %s',field=>{
  const f=fixture();f[field]=['unexpected'];
  expect(reviewCompositeC9Privileges(f,now).blockers).toContain('UNSAFE_OR_UNREVIEWED_'+field);
  delete f[field];
  expect(reviewCompositeC9Privileges(f,now).declaredPrivilegesMatched).toBe(false);
});
test('incomplete inventory blocks match',()=>{
  const f=fixture();f.inventoryComplete=false;
  expect(reviewCompositeC9Privileges(f,now).blockers).toContain('INVENTORY_INCOMPLETE');
});
test.each([['observedAt',39999],['observedAt',100001],['database','postgres'],['currentUser','postgres']])('rejects invalid observation %s',(field,value)=>{
  const f=fixture();f[field]=value;
  expect(()=>reviewCompositeC9Privileges(f,now)).toThrow('COMPOSITE_C9_OBSERVATION_INVALID');
});
test('rejects login enabled role',()=>{
  const f=fixture();f.role.attributes.login=true;
  expect(()=>reviewCompositeC9Privileges(f,now)).toThrow('COMPOSITE_C8_ROLE_STATE_MISMATCH');
});
