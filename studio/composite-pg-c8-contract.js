'use strict';
const crypto = require('node:crypto');
const { createCompositeAdministrativeResourcePlan } = require('./composite-pg-administrative-resource-plan');
const { createCompositeC7Contract } = require('./composite-pg-c7-plan');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const disabled = Object.freeze({ executable: false, provisioningAuthorized: false, roleCreated: false,
  credentialActivationAuthorized: false, fixtureExecutionAuthorized: false,
  installationAuthorized: false, publicationAuthorized: false, certified: false });

function createCompositeC8Contract() {
  const admin = createCompositeAdministrativeResourcePlan();
  const role = admin.resources.find(r => r.type === 'login-role');
  const report = { kind: 'studio.composite.pg.c8.contract', version: 1,
    administrativePlanHash: admin.administrativePlanHash, c7ContractHash: createCompositeC7Contract().contractHash,
    target: Object.freeze({ ...admin.target }), attributes: Object.freeze({ ...role.attributes, login: false }),
    memberships: Object.freeze([]),
    createSql: 'CREATE ROLE sbn_forge_composite_runner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT PASSWORD NULL',
    inventorySql: Object.freeze([
      'SELECT rolname FROM pg_catalog.pg_roles ORDER BY rolname',
      'SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit, rolcanlogin FROM pg_catalog.pg_roles WHERE rolname = $1',
      'SELECT roleid, member, grantor, admin_option FROM pg_catalog.pg_auth_members'
    ]),
    credentialPolicy: Object.freeze({ authentication: 'scram-sha-256', plaintextInPlanForbidden: true,
      passwordVerifierInEvidenceForbidden: true, activationRequiresSeparateApproval: true,
      loginDisabledUntilPrivilegeVerification: true }),
    existingRoleForbidden: true, automaticDropAllowed: false, automaticRetryAllowed: false, ...disabled };
  return Object.freeze({ ...report, contractHash: digest(report) });
}

function reviewCompositeC8Inventory(inventory, now = Date.now()) {
  const c = createCompositeC8Contract();
  if (!inventory || !Number.isSafeInteger(now) || !Number.isSafeInteger(inventory.observedAt) ||
      inventory.observedAt > now || now - inventory.observedAt > 60000 ||
      inventory.database !== c.target.database || inventory.sessionUser !== 'sbn_forge_admin' ||
      inventory.currentUser !== 'sbn_forge_admin' ||
      !Array.isArray(inventory.roles) || !inventory.roles.every(r => typeof r === 'string' && r.length > 0) ||
      new Set(inventory.roles).size !== inventory.roles.length ||
      typeof inventory.systemIdentifier !== 'string' || !/^[1-9][0-9]{0,19}$/.test(inventory.systemIdentifier)) {
    throw new Error('COMPOSITE_C8_INVENTORY_INVALID');
  }
  const blockers = [];
  if (!inventory.roles.includes('sbn_forge_admin')) { blockers.push('ADMINISTRATOR_MISSING'); }
  if (inventory.roles.includes(c.target.role)) { blockers.push('RUNNER_ROLE_EXISTS'); }
  if (inventory.databaseOwner !== 'sbn_forge_admin' || inventory.schemaOwner !== 'sbn_forge_admin' ||
      inventory.schema !== c.target.schema || inventory.publicDatabasePrivilegesRevoked !== true) {
    blockers.push('C7_DECLARED_STATE_MISMATCH');
  }
  const report = { kind: 'studio.composite.pg.c8.inventory-review', version: 1,
    contractHash: c.contractHash, inventoryHash: digest(inventory),
    declaredStateMatched: blockers.length === 0, blockers: Object.freeze(blockers),
    independentEvidenceVerified: false, ...disabled };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}

function reviewCompositeC8Role(observation) {
  const c = createCompositeC8Contract();
  if (!observation || observation.role !== c.target.role ||
      !Object.entries(c.attributes).every(([key,value]) => observation.attributes?.[key] === value) ||
      !Array.isArray(observation.memberships) || observation.memberships.length !== 0 ||
      !Array.isArray(observation.members) || observation.members.length !== 0 ||
      observation.passwordAbsent !== true) {
    throw new Error('COMPOSITE_C8_ROLE_STATE_MISMATCH');
  }
  const report = { kind: 'studio.composite.pg.c8.role-review', version: 1,
    contractHash: c.contractHash, observationHash: digest(observation), declaredRoleMatched: true,
    independentEvidenceVerified: false, effectivePrivilegesVerified: false, ...disabled };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}
module.exports = { createCompositeC8Contract, reviewCompositeC8Inventory, reviewCompositeC8Role };
