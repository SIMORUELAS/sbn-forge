'use strict';
const { requireCompositeTestTarget, assertCompositeTestSession } = require('../studio/composite-pg-test-boundary');
const database = 'sbn_forge_composite_test';
const role = 'sbn_forge_composite_runner';
const databaseUrl = 'postgresql://' + role + ':test-secret@127.0.0.1:5432/' + database;
const config = { databaseUrl, expectedDatabase: database, approval: '1' };

test('builds explicit local connection configuration without opening a connection', () => {
  expect(requireCompositeTestTarget(config)).toEqual({
    host: '127.0.0.1', port: 5432, database, user: role, password: 'test-secret',
    ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 10000
  });
});

test.each([
  { databaseUrl: 'invalid' },
  { databaseUrl: databaseUrl.replace('127.0.0.1', 'remote.example') },
  { databaseUrl: databaseUrl.replace(database, 'sbn_portal_test') },
  { databaseUrl: databaseUrl.replace(role, 'postgres') },
  { databaseUrl: databaseUrl.replace(':test-secret', '') },
  { databaseUrl: databaseUrl + '?options=-c%20role=postgres' },
  { databaseUrl: databaseUrl + '?host=remote.example' },
  { databaseUrl: databaseUrl + '#fragment' },
  { databaseUrl: databaseUrl.replace('postgresql:', 'https:') },
  { expectedDatabase: 'other_test' },
  { approval: '0' }
])('rejects unsafe target configuration %#', overrides => {
  expect(() => requireCompositeTestTarget({ ...config, ...overrides })).toThrow(/COMPOSITE_TEST_/);
});

const authorized = { database_name: database, role_name: role, session_role: role,
  restricted_role: true, no_role_memberships: true, not_database_owner: true, authorized: true };
test('accepts independently marked restricted session without writing SQL', async () => {
  const client = { query: jest.fn(async () => ({ rows: [authorized] })) };
  expect(await assertCompositeTestSession(client)).toEqual({ database, role,
    sessionVerified: true, installationAuthorized: false, publicationAuthorized: false });
  expect(client.query).toHaveBeenCalledTimes(1);
  expect(client.query.mock.calls[0][0].trim()).toMatch(/^SELECT /);
});

test.each([
  { database_name: 'other_test' }, { role_name: 'postgres' },
  { session_role: 'postgres' }, { restricted_role: false },
  { no_role_memberships: false }, { not_database_owner: false },
  { authorized: false }, { authorized: null }
])('rejects unsafe live session evidence %#', async overrides => {
  const client = { query: jest.fn(async () => ({ rows: [{ ...authorized, ...overrides }] })) };
  await expect(assertCompositeTestSession(client)).rejects.toThrow('COMPOSITE_TEST_SESSION_DENIED');
});

test('rejects absent marker evidence and propagates database errors', async () => {
  const client = { query: jest.fn().mockResolvedValueOnce({ rows: [] })
    .mockRejectedValueOnce(new Error('marker missing')) };
  await expect(assertCompositeTestSession(client)).rejects.toThrow('COMPOSITE_TEST_SESSION_DENIED');
  await expect(assertCompositeTestSession(client)).rejects.toThrow('marker missing');
});
