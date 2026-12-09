'use strict';
const crypto = require('node:crypto');
const { createCompositePgProvisioningPlan } = require('./composite-pg-provisioning-plan');
const { reviewCompositeC6NativeEvidence } = require('./composite-pg-c6-native-review');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const disabled = Object.freeze({ executable: false, provisioningAuthorized: false,
  databaseModified: false, certified: false, fixtureExecutionAuthorized: false,
  installationAuthorized: false, publicationAuthorized: false });

function createCompositeC7Contract() {
  const target = Object.freeze({ ...createCompositePgProvisioningPlan().target });
  const report = { kind: 'studio.composite.pg.c7.contract', version: 1, target,
    maintenanceDatabase: 'postgres', administrator: 'sbn_forge_admin',
    inventorySql: Object.freeze([
      'SELECT datname FROM pg_catalog.pg_database ORDER BY datname',
      'SELECT rolname FROM pg_catalog.pg_roles ORDER BY rolname'
    ]),
    steps: Object.freeze([
      Object.freeze({ database: 'postgres', transaction: false,
        sql: 'CREATE DATABASE sbn_forge_composite_test OWNER sbn_forge_admin TEMPLATE template0' }),
      Object.freeze({ database: target.database, transaction: true,
        sql: 'REVOKE CONNECT, CREATE, TEMPORARY ON DATABASE sbn_forge_composite_test FROM PUBLIC' }),
      Object.freeze({ database: target.database, transaction: true,
        sql: 'CREATE SCHEMA product_hub AUTHORIZATION sbn_forge_admin' })
    ]),
    existingResourcesForbidden: true, automaticDropAllowed: false,
    automaticRetryAllowed: false, ...disabled };
  return Object.freeze({ ...report, contractHash: digest(report) });
}

function reviewCompositeC7Inventory(inventory, now = Date.now()) {
  const contract = createCompositeC7Contract();
  if (!inventory || !Number.isSafeInteger(now) || !Number.isSafeInteger(inventory.observedAt) ||
      inventory.observedAt > now || now - inventory.observedAt > 60000 ||
      inventory.database !== contract.maintenanceDatabase || inventory.sessionUser !== contract.administrator ||
      inventory.currentUser !== contract.administrator ||
      ![inventory.databases, inventory.roles].every(list => Array.isArray(list) &&
        list.every(name => typeof name === 'string' && name.length > 0 && !name.includes('\u0000')) &&
        new Set(list).size === list.length)) {
    throw new Error('COMPOSITE_C7_INVENTORY_INVALID');
  }
  const blockers = [];
  if (!inventory.databases.includes('postgres') || !inventory.roles.includes(contract.administrator)) {
    blockers.push('MAINTENANCE_IDENTITY_MISSING');
  }
  if (inventory.databases.includes(contract.target.database)) { blockers.push('DATABASE_EXISTS'); }
  if (inventory.roles.includes(contract.target.role)) { blockers.push('RUNNER_ROLE_EXISTS'); }
  const report = { kind: 'studio.composite.pg.c7.inventory-review', version: 1,
    contractHash: contract.contractHash, inventoryHash: digest(inventory),
    declaredResourcesAbsent: blockers.length === 0, blockers: Object.freeze(blockers),
    independentEvidenceVerified: false, ...disabled };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}

function reviewCompositeC7Plan(context, options, native, inventory, now = Date.now()) {
  const identity = reviewCompositeC6NativeEvidence(context, { ...options, now }, native);
  const reviewed = reviewCompositeC7Inventory(inventory, now);
  if (!reviewed.declaredResourcesAbsent || inventory.observedAt < context.observation.observedAt ||
      inventory.systemIdentifier !== context.observation.systemIdentifier) {
    throw new Error('COMPOSITE_C7_ADMISSION_BLOCKED');
  }
  const contract = createCompositeC7Contract();
  const report = { kind: 'studio.composite.pg.c7.plan-review', version: 1,
    contractHash: contract.contractHash, identityReviewHash: identity.reviewHash,
    inventoryReviewHash: reviewed.reviewHash,
    expiresAt: Math.min(options.evidence.expiresAt, inventory.observedAt + 60000),
    blockers: Object.freeze(['INDEPENDENT_IDENTITY_REQUIRED', 'PROTECTED_RESERVATION_REQUIRED',
      'EXPLICIT_PROVISIONING_APPROVAL_REQUIRED', 'PHYSICAL_EXECUTOR_DISABLED']), ...disabled };
  return Object.freeze({ ...report, reviewHash: digest(report) });
}
module.exports = { createCompositeC7Contract, reviewCompositeC7Inventory, reviewCompositeC7Plan };
