'use strict';
const crypto = require('node:crypto');
const { createCompositeC8Contract, reviewCompositeC8Role } = require('./composite-pg-c8-contract');
const { validateSystemIdentifier } = require('./composite-pg-instance-identity');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const disabled = Object.freeze({ executable:false, provisioningAuthorized:false, privilegesModified:false,
  credentialActivationAuthorized:false, effectivePrivilegesVerified:false, certified:false,
  fixtureExecutionAuthorized:false, installationAuthorized:false, publicationAuthorized:false });
const policy = Object.freeze({
  database: Object.freeze({CONNECT:true,CREATE:false,TEMPORARY:false}),
  productHub: Object.freeze({USAGE:true,CREATE:true}),
  publicSchema: Object.freeze({USAGE:true,CREATE:false}),
  marker: Object.freeze({SELECT:true,INSERT:false,UPDATE:false,DELETE:false,TRUNCATE:false,REFERENCES:false,TRIGGER:false})
});
function createCompositeC9Contract() {
  const prior = createCompositeC8Contract();
  const report = {kind:'studio.composite.pg.c9.contract',version:1,c8ContractHash:prior.contractHash,
    target:prior.target, policy, marker:'public.sbn_forge_composite_test_authorization',
    sql:Object.freeze([
      'REVOKE ALL PRIVILEGES ON DATABASE sbn_forge_composite_test FROM PUBLIC',
      'REVOKE ALL PRIVILEGES ON DATABASE sbn_forge_composite_test FROM sbn_forge_composite_runner',
      'GRANT CONNECT ON DATABASE sbn_forge_composite_test TO sbn_forge_composite_runner',
      'REVOKE CREATE ON SCHEMA public FROM PUBLIC',
      'REVOKE ALL PRIVILEGES ON SCHEMA public FROM sbn_forge_composite_runner',
      'GRANT USAGE ON SCHEMA public TO sbn_forge_composite_runner',
      'REVOKE ALL PRIVILEGES ON SCHEMA product_hub FROM PUBLIC, sbn_forge_composite_runner',
      'GRANT USAGE, CREATE ON SCHEMA product_hub TO sbn_forge_composite_runner',
      'REVOKE ALL PRIVILEGES ON TABLE public.sbn_forge_composite_test_authorization FROM PUBLIC, sbn_forge_composite_runner',
      'GRANT SELECT ON TABLE public.sbn_forge_composite_test_authorization TO sbn_forge_composite_runner'
    ]), transactionRequired:true, markerMustPreexist:true, markerOwner:'sbn_forge_admin',
    externalDatabaseReviewRequired:true, automaticExternalMutationAllowed:false,
    automaticRetryAllowed:false, ...disabled};
  return Object.freeze({...report,contractHash:digest(report)});
}
function reviewCompositeC9Privileges(observation, now=Date.now()) {
  const contract=createCompositeC9Contract();
  if (!observation || !Number.isSafeInteger(now) || !Number.isSafeInteger(observation.observedAt) ||
      observation.observedAt>now || now-observation.observedAt>60000 ||
      observation.database!==contract.target.database || observation.sessionUser!=='sbn_forge_admin' ||
      observation.currentUser!=='sbn_forge_admin') { throw new Error('COMPOSITE_C9_OBSERVATION_INVALID'); }
  validateSystemIdentifier(observation.systemIdentifier);
  const role=reviewCompositeC8Role(observation.role);
  const blockers=[];
  for (const [scope,expected] of Object.entries(policy)) {
    const actual=observation.privileges?.[scope];
    if (!actual || Object.keys(actual).length!==Object.keys(expected).length ||
        !Object.entries(expected).every(([k,v])=>actual[k]===v)) { blockers.push('PRIVILEGE_MISMATCH_'+scope); }
  }
  for (const field of ['databaseOwner','schemaOwner','markerOwner']) {
    if (observation[field]!=='sbn_forge_admin') { blockers.push('OWNER_MISMATCH_'+field); }
  }
  for (const field of ['externalDatabaseConnect','externalSchemaCreate','externalObjectWrite','unexpectedOwnership',
    'grantOptions','unsafeDefaultPrivileges','unsafeSecurityDefiner','markerColumnWrite']) {
    if (!Array.isArray(observation[field]) || observation[field].length!==0) { blockers.push('UNSAFE_OR_UNREVIEWED_'+field); }
  }
  if (observation.inventoryComplete!==true) { blockers.push('INVENTORY_INCOMPLETE'); }
  const report={kind:'studio.composite.pg.c9.privilege-review',version:1,contractHash:contract.contractHash,
    roleReviewHash:role.reviewHash,observationHash:digest(observation),declaredPrivilegesMatched:blockers.length===0,
    blockers:Object.freeze(blockers),independentEvidenceVerified:false,...disabled};
  return Object.freeze({...report,reviewHash:digest(report)});
}
module.exports={createCompositeC9Contract,reviewCompositeC9Privileges};
