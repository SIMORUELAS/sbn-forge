'use strict';
jest.mock('fastify', () => jest.fn());
jest.mock('@fastify/jwt', () => jest.fn());
jest.mock('node:fs/promises', () => ({ readFile: jest.fn() }));
const path = require('node:path');
const directory = path.resolve('forge-test');
jest.doMock(path.join(directory, 'products.routes.js'), () => jest.fn(), { virtual: true });
jest.doMock(path.join(directory, 'items.routes.js'), () => jest.fn(), { virtual: true });
const fastify = require('fastify');
const fs = require('node:fs/promises');
const { exerciseCompositeHttp } = require('../studio/composite-pg-http-rehearsal');

let app, client, generated, records, org, otherOrg, options, conflictStatus;
const response = (statusCode, body) => ({ statusCode, json: () => body });
beforeEach(() => {
  jest.resetAllMocks();
  records = new Map();
  options = {};
  org = undefined;
  otherOrg = undefined;
  conflictStatus = 409;
  generated = { directory, artifacts: ['products', 'items'].map(table => ({
    table, path: table + '.routes.js'
  })) };
  fs.readFile.mockImplementation(async filename => "const base = '/" + path.basename(filename).split('.')[0] + "'");
  client = { query: jest.fn(async (sql, values) => {
    if (sql.startsWith('SELECT')) {
      const row = records.get(values[0]);
      return { rows: row ? [{ name: row.name, organization_id: row.organization_id }] : [] };
    }
    return { rows: [] };
  }) };
  app = { register: jest.fn(async (_plugin, config) => {
    if (config.database) { options = config; }
  }), ready: jest.fn(), close: jest.fn(), jwt: { sign: jest.fn(payload => {
    if (!org) { org = payload.organization_id; }
    else { otherOrg = payload.organization_id; }
    return payload.organization_id;
  }) }, inject: jest.fn(async request => {
    if (!request.headers) { return response(401); }
    if (!await options.authorizeOperation()) { return response(403); }
    const tenant = request.headers.authorization.slice(7);
    const [, table, id] = request.url.split('/');
    const row = records.get(id);
    if (request.method === 'POST') {
      if (tenant === otherOrg) { return response(conflictStatus, { code: 'FOREIGN_KEY_VIOLATION' }); }
      records.set(request.payload.id, { ...request.payload, table });
      return response(201, request.payload);
    }
    if (!id) { return response(200, { data: [...records.values()].filter(r => r.table === table && r.organization_id === tenant) }); }
    if (!row || row.organization_id !== tenant) { return response(404); }
    if (request.method === 'PATCH') { Object.assign(row, request.payload); }
    if (request.method === 'DELETE') { records.delete(id); return response(204); }
    return response(200, row);
  }) };
  fastify.mockReturnValue(app);
});
test('executes all HTTP scenarios and recovers the savepoint', async () => {
  const result = await exerciseCompositeHttp(client, generated);
  expect(result).toMatchObject({ crudPassed: 10, tenantRejected: 8, foreignKeyConflicts: 1,
    missingJwtRejected: 2, unauthorizedRejected: 2, deniedQueries: 0, certified: false });
  expect(app.inject).toHaveBeenCalledTimes(23);
  expect(client.query.mock.calls.map(([sql]) => sql)).toEqual(expect.arrayContaining([
    'SAVEPOINT composite_fk_conflict', 'ROLLBACK TO SAVEPOINT composite_fk_conflict',
    'RELEASE SAVEPOINT composite_fk_conflict'
  ]));
  expect(records.size).toBe(0);
  expect(app.close).toHaveBeenCalledTimes(1);
});
test('recovers savepoint even when conflict response is incorrect', async () => {
  conflictStatus = 500;
  await expect(exerciseCompositeHttp(client, generated)).rejects.toThrow();
  expect(client.query.mock.calls.slice(-2)).toEqual([
    ['ROLLBACK TO SAVEPOINT composite_fk_conflict'], ['RELEASE SAVEPOINT composite_fk_conflict']
  ]);
  expect(app.close).toHaveBeenCalledTimes(1);
});
test('rejects missing route artifact and closes app', async () => {
  generated.artifacts.pop();
  await expect(exerciseCompositeHttp(client, generated)).rejects.toThrow();
  expect(app.close).toHaveBeenCalledTimes(1);
});
test('rejects unexpected authentication response', async () => {
  app.inject.mockResolvedValueOnce(response(200));
  await expect(exerciseCompositeHttp(client, generated)).rejects.toThrow();
  expect(app.close).toHaveBeenCalledTimes(1);
});
