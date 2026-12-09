'use strict';
const { createCompositeC7Contract, reviewCompositeC7Inventory } = require('../studio/composite-pg-c7-plan');
const now = 100000;
const inventory = () => ({ observedAt: now, database: 'postgres', sessionUser: 'sbn_forge_admin',
  currentUser: 'sbn_forge_admin', databases: ['postgres','template0','template1'], roles: ['sbn_forge_admin'] });
test('fixed target and nontransactional database creation', () => {
  const c = createCompositeC7Contract();
  expect(c.target.database).toBe('sbn_forge_composite_test');
  expect(c.steps[0].transaction).toBe(false);
  expect(c.steps.slice(1).every(s => s.transaction)).toBe(true);
  expect(c.executable).toBe(false);
  expect(c.automaticDropAllowed).toBe(false);
});
test('absent declared resources do not authorize execution', () => {
  const r = reviewCompositeC7Inventory(inventory(), now);
  expect(r.declaredResourcesAbsent).toBe(true);
  expect(r.provisioningAuthorized).toBe(false);
});
test.each([['databases','sbn_forge_composite_test','DATABASE_EXISTS'],
  ['roles','sbn_forge_composite_runner','RUNNER_ROLE_EXISTS']])('rejects existing %s', (field,name,blocker) => {
  const i = inventory(); i[field].push(name);
  expect(reviewCompositeC7Inventory(i, now).blockers).toContain(blocker);
});
test.each([['observedAt',39999],['observedAt',100001],['database','other'],
  ['sessionUser','postgres'],['currentUser','postgres'],['roles',['a','a']],['databases',null]])('rejects invalid inventory %s', (field,value) => {
  const i = inventory(); i[field] = value;
  expect(() => reviewCompositeC7Inventory(i, now)).toThrow('COMPOSITE_C7_INVENTORY_INVALID');
});
test('missing administrator blocks review', () => {
  const i = inventory(); i.roles = [];
  expect(reviewCompositeC7Inventory(i, now).blockers).toContain('MAINTENANCE_IDENTITY_MISSING');
});
