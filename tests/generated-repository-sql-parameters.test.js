'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Handlebars = require('handlebars');

const template = fs.readFileSync(
  path.join(__dirname, '../src/templates/backend/repository.hbs'),
  'utf8'
);

function repository() {
  const rendered = Handlebars.compile(template)({
    schema: 'simo_ai',
    table: 'ai_agent_role_assignments',
    database: { schema: 'simo_ai', table: 'ai_agent_role_assignments' },
    primaryKeyInfo: {
      columns: [
        { name: 'agent_id', generated: false },
        { name: 'role_id', generated: false }
      ]
    },
    columns: [{ name: 'agent_id' }, { name: 'role_id' }],
    writableColumns: [],
    listFilters: [{ name: 'agent_id' }],
    columnMap: {},
    capabilities: { softDelete: true, optimisticLock: false }
  });
  const module = { exports: {} };
  vm.runInNewContext(rendered, { module, exports: module.exports });
  return module.exports;
}

describe('generated PostgreSQL parameter bindings', () => {
  const agentId = '11111111-1111-4111-8111-111111111111';

  test('list with UUID filter binds WHERE, LIMIT and OFFSET in order', async () => {
    const repo = repository();
    const calls = [];
    repo.configure({
      query: async (sql, params) => {
        calls.push({ sql, params });
        return { rows: [], rowCount: 0 };
      }
    });
    await repo.list({ agent_id: agentId, limit: 10, offset: 20 });
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toMatch(/agent_id\s*=\s*\$1/);
    expect(calls[0].sql).toMatch(/LIMIT\s+\$2/);
    expect(calls[0].sql).toMatch(/OFFSET\s+\$3/);
    expect(Array.from(calls[0].params)).toEqual([agentId, 10, 20]);
  });

  test('list without filter binds only LIMIT and OFFSET', async () => {
    const repo = repository();
    let captured;
    repo.configure({
      query: async (sql, params) => {
        captured = { sql, params };
        return { rows: [], rowCount: 0 };
      }
    });
    await repo.list({ limit: 5, offset: 0 });
    expect(captured.sql).toMatch(/LIMIT\s+\$1/);
    expect(captured.sql).toMatch(/OFFSET\s+\$2/);
    expect(Array.from(captured.params)).toEqual([5, 0]);
  });

  test('composite UUID and SMALLINT key binds both values', async () => {
    const repo = repository();
    let captured;
    repo.configure({
      query: async (sql, params) => {
        captured = { sql, params };
        return { rows: [], rowCount: 0 };
      }
    });
    await repo.getById({ agent_id: agentId, role_id: 3 });
    expect(captured.sql).toMatch(/agent_id\s*=\s*\$1/);
    expect(captured.sql).toMatch(/role_id\s*=\s*\$2/);
    expect(Array.from(captured.params)).toEqual([agentId, 3]);
  });

  test('create binds both primary keys and preserves conflict target', async () => {
    const repo = repository();
    let captured;
    repo.configure({
      query: async (sql, params) => {
        captured = { sql, params };
        return { rows: [{ agent_id: agentId, role_id: 3 }], rowCount: 1 };
      }
    });
    await repo.create({ agent_id: agentId, role_id: 3 });
    expect(captured.sql).toMatch(/VALUES\s*\(\$1,\s*\$2\)/);
    expect(captured.sql).toMatch(/ON CONFLICT\s*\(agent_id, role_id\)/);
    expect(Array.from(captured.params)).toEqual([agentId, 3]);
  });

  test('soft delete binds both primary keys', async () => {
    const repo = repository();
    let captured;
    repo.configure({
      query: async (sql, params) => {
        captured = { sql, params };
        return { rows: [{}], rowCount: 1 };
      }
    });
    expect(await repo.remove({ agent_id: agentId, role_id: 3 })).toBe(true);
    expect(captured.sql).toMatch(/agent_id\s*=\s*\$1/);
    expect(captured.sql).toMatch(/role_id\s*=\s*\$2/);
    expect(Array.from(captured.params)).toEqual([agentId, 3]);
  });
});

function scopedRepository() {
  const rendered = Handlebars.compile(template)({
    schema: 'product_hub', table: 'items',
    primaryKeyInfo: { columns: [{ name: 'id', generated: false }] },
    columns: ['id', 'organization_id', 'product_id'].map(name => ({ name })),
    writableColumns: ['organization_id', 'product_id'].map(name => ({ name })),
    columnMap: {}, capabilities: {}, security: { requireOrganizationScope: true }
  });
  const module = { exports: {} };
  vm.runInNewContext(rendered, { module, exports: module.exports });
  return module.exports;
}
test.each([{}, { tenantColumn: 'product_id' }])('mandatory scope rejects unsafe configuration %j', options => {
  const repo = scopedRepository();
  const query = jest.fn();
  expect(() => repo.configure({ query }, options)).toThrow('TENANT_ORGANIZATION_SCOPE_REQUIRED');
  expect(query).not.toHaveBeenCalled();
});
test('mandatory scope rejects all CRUD without organization before querying', async () => {
  const repo = scopedRepository();
  const query = jest.fn();
  repo.configure({ query }, { tenantColumn: 'organization_id' });
  for (const invoke of [
    () => repo.list(), () => repo.getById('id'), () => repo.create({ product_id: 'p' }),
    () => repo.update('id', { product_id: 'p' }), () => repo.remove('id')
  ]) {
    await expect(invoke()).rejects.toMatchObject({ code: 'TENANT_SCOPE_REQUIRED', statusCode: 403 });
  }
  expect(query).not.toHaveBeenCalled();
});
test('mandatory scope binds authenticated organization on insert and prevents reassignment', async () => {
  const repo = scopedRepository();
  const query = jest.fn(async () => ({ rows: [{}], rowCount: 1 }));
  repo.configure({ query }, { tenantColumn: 'organization_id' });
  const context = { organizationId: 'trusted-org' };
  await repo.create({ organization_id: 'foreign-org', product_id: 'p' }, context);
  expect(Array.from(query.mock.calls[0][1])).toEqual(['trusted-org', 'p']);
  await repo.update('id', { organization_id: 'foreign-org', product_id: 'p2' }, context);
  const [sql, values] = query.mock.calls[1];
  expect(sql).toMatch(/SET product_id = \$1/);
  expect(sql).toMatch(/AND organization_id = \$3/);
  expect(Array.from(values)).toEqual(['p2', 'id', 'trusted-org']);
});
