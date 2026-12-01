'use strict';
const crypto = require('node:crypto');
jest.mock('pg', () => ({ Client: jest.fn() }));
jest.mock('../studio/composite-pg-test-privileges', () => ({ assertCompositeTestPrivileges: jest.fn() }));
jest.mock('../studio/composite-pg-test-boundary', () => ({
  requireCompositeTestTarget: jest.fn(), assertCompositeTestSession: jest.fn()
}));
const { Client } = require('pg');
const { requireCompositeTestTarget, assertCompositeTestSession } = require('../studio/composite-pg-test-boundary');
const { assertCompositeTestPrivileges } = require('../studio/composite-pg-test-privileges');
const { createCompositePgProvisioningPlan } = require('../studio/composite-pg-provisioning-plan');
const { assertEmptyCompositeSchema, preflightCompositePg } = require('../studio/composite-pg-preflight');

let client;
beforeEach(() => {
  jest.resetAllMocks();
  client = { connect: jest.fn(), end: jest.fn(), query: jest.fn().mockResolvedValue({ rows: [{ empty_schema: true }] }) };
  Client.mockImplementation(() => client);
  requireCompositeTestTarget.mockReturnValue({ host: '127.0.0.1' });
  assertCompositeTestSession.mockResolvedValue({ sessionVerified: true });
});
test('plan is deterministic and independently hashable', () => {
  const { planHash, ...plan } = createCompositePgProvisioningPlan();
  expect(planHash).toBe(crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex'));
  expect(createCompositePgProvisioningPlan().planHash).toBe(planHash);
});
test('plan grants no execution or publication authority', () => {
  expect(createCompositePgProvisioningPlan()).toMatchObject({
    executable: false, provisioningAuthorized: false, databaseModified: false,
    certified: false, installationAuthorized: false, publicationAuthorized: false,
    marker: { independentAuthorizationRequired: true },
    executionPolicy: { syntheticDataOnly: true, transactionRollbackRequired: true, credentialsIncluded: false }
  });
});
test('fixture uses ordered composite foreign key and restrictive actions', () => {
  const { fixtureSql } = createCompositePgProvisioningPlan();
  expect(fixtureSql).toHaveLength(2);
  expect(fixtureSql[0]).toContain('UNIQUE (organization_id, id)');
  expect(fixtureSql[1]).toContain('FOREIGN KEY (organization_id, product_id) REFERENCES product_hub.products (organization_id, id)');
  expect(fixtureSql[1]).toContain('ON UPDATE RESTRICT ON DELETE RESTRICT NOT DEFERRABLE');
});
test.each([[], [{ empty_schema: false }], [{ empty_schema: 'true' }], [{ empty_schema: true }, { empty_schema: true }]])('rejects invalid schema evidence %#', async (...args) => {
  // Jest expands array rows into positional arguments; collect them back.
  client.query.mockResolvedValueOnce({ rows: args });
  await expect(assertEmptyCompositeSchema(client)).rejects.toThrow('COMPOSITE_TEST_SCHEMA_NOT_EMPTY');
});
test('preflight is read-only and closes dedicated connection', async () => {
  expect(await preflightCompositePg({})).toMatchObject({ readOnly: true, databaseModified: false,
    fixtureExecutionAuthorized: false, emptySchemaVerified: true, certified: false });
  expect(client.query.mock.calls[0]).toEqual(['BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY']);
  expect(client.query.mock.calls[2]).toEqual(['ROLLBACK']);
  expect(assertCompositeTestPrivileges).toHaveBeenCalledWith(client);
  expect(assertCompositeTestSession).toHaveBeenCalledWith(client);
  expect(client.end).toHaveBeenCalledTimes(1);
});
test.each(['target', 'connection', 'privileges', 'session', 'schema'])('fails closed at %s', async gate => {
  if (gate === 'target') { requireCompositeTestTarget.mockImplementation(() => { throw new Error('denied'); }); }
  if (gate === 'connection') { client.connect.mockRejectedValueOnce(new Error('denied')); }
  if (gate === 'privileges') { assertCompositeTestPrivileges.mockRejectedValueOnce(new Error('denied')); }
  if (gate === 'session') { assertCompositeTestSession.mockRejectedValueOnce(new Error('denied')); }
  if (gate === 'schema') { client.query.mockResolvedValue({ rows: [{ empty_schema: false }] }); }
  await expect(preflightCompositePg({})).rejects.toThrow();
  if (gate === 'target') { expect(Client).not.toHaveBeenCalled(); }
  else { expect(client.end).toHaveBeenCalledTimes(1); }
  expect(client.query.mock.calls.some(([sql]) => /CREATE TABLE|COMMIT/.test(sql))).toBe(false);
});
