'use strict';
const { createCompositeC8Contract, reviewCompositeC8Inventory, reviewCompositeC8Role } = require('../studio/composite-pg-c8-contract');
const now = 100000;
const inventory = () => ({ observedAt: now, database: 'sbn_forge_composite_test',
  sessionUser: 'sbn_forge_admin', currentUser: 'sbn_forge_admin', roles: ['sbn_forge_admin'],
  systemIdentifier: '123456789', databaseOwner: 'sbn_forge_admin', schemaOwner: 'sbn_forge_admin',
  schema: 'product_hub', publicDatabasePrivilegesRevoked: true });
const role = () => ({ role: 'sbn_forge_composite_runner', attributes: { ...createCompositeC8Contract().attributes },
  memberships: [], members: [], passwordAbsent: true });
test('fixed quarantined role has no login or password', () => {
  const c = createCompositeC8Contract();
  expect(c.createSql).toContain('NOLOGIN');
  expect(c.createSql).toContain('PASSWORD NULL');
  expect(c.executable).toBe(false);
});
test('declared inventory match does not authorize creation', () => {
  expect(reviewCompositeC8Inventory(inventory(), now)).toMatchObject({declaredStateMatched:true, provisioningAuthorized:false});
});
test('existing runner blocks creation', () => {
  const i = inventory(); i.roles.push('sbn_forge_composite_runner');
  expect(reviewCompositeC8Inventory(i,now).blockers).toContain('RUNNER_ROLE_EXISTS');
});
test.each(['databaseOwner','schemaOwner','schema','publicDatabasePrivilegesRevoked'])('rejects C7 state mismatch %s', field => {
  const i = inventory(); i[field] = 'invalid';
  expect(reviewCompositeC8Inventory(i,now).blockers).toContain('C7_DECLARED_STATE_MISMATCH');
});
test.each([['observedAt',39999],['observedAt',100001],['database','postgres'],['currentUser','postgres'],['roles',['a','a']]])('rejects invalid inventory %s', (field,value) => {
  const i = inventory(); i[field] = value;
  expect(() => reviewCompositeC8Inventory(i,now)).toThrow('COMPOSITE_C8_INVENTORY_INVALID');
});
test('matching role remains non authorizing', () => {
  expect(reviewCompositeC8Role(role())).toMatchObject({declaredRoleMatched:true, credentialActivationAuthorized:false});
});
test.each(['superuser','createdb','createrole','replication','bypassrls','inherit','login'])('rejects elevated attribute %s', field => {
  const r = role(); r.attributes[field] = true;
  expect(() => reviewCompositeC8Role(r)).toThrow('COMPOSITE_C8_ROLE_STATE_MISMATCH');
});
test.each(['memberships','members'])('rejects role relationship %s', field => {
  const r = role(); r[field].push('other');
  expect(() => reviewCompositeC8Role(r)).toThrow('COMPOSITE_C8_ROLE_STATE_MISMATCH');
});
test('rejects password presence', () => {
  const r = role(); r.passwordAbsent = false;
  expect(() => reviewCompositeC8Role(r)).toThrow('COMPOSITE_C8_ROLE_STATE_MISMATCH');
});
