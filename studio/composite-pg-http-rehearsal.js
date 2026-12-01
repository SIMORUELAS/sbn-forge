'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');

async function exerciseCompositeHttp(client, generated) {
  const app = require('fastify')({ logger: false });
  const org = crypto.randomUUID();
  const ids = { products: crypto.randomUUID(), items: crypto.randomUUID() };
  let queries = 0;
  let allow = false;
  const database = { async query(sql, values) {
    queries++;
    return client.query(sql, values);
  } };
  const bases = {};
  const otherOrg = crypto.randomUUID();
  try {
    await app.register(require('@fastify/jwt'), { secret: crypto.randomBytes(32).toString('hex') });
    for (const table of ['products', 'items']) {
      const artifact = generated.artifacts.find(item => item.table === table && item.path.endsWith('.routes.js'));
      assert.ok(artifact);
      const filename = path.join(generated.directory, artifact.path);
      const source = await fs.readFile(filename, 'utf8');
      bases[table] = source.match(/const base\s*=\s*'([^']+)'/)?.[1];
      assert.ok(bases[table]);
      await app.register(require(filename), { isolatedCompositeTestOnly: true, database,
        tenantColumn: 'organization_id', requireTenantIsolation: true, requireCrudPermissions: true,
        authorizeOperation: async () => allow });
    }
    await app.ready();
    const token = app.jwt.sign({ id: crypto.randomUUID(), organization_id: org });
    const headers = { authorization: 'Bearer ' + token };
    for (const table of ['products', 'items']) {
      assert.equal((await app.inject({ method: 'GET', url: bases[table] })).statusCode, 401);
      assert.equal((await app.inject({ method: 'GET', url: bases[table], headers })).statusCode, 403);
    }
    assert.equal(queries, 0);
    allow = true;
    let crudPassed = 0;
    async function request(method, url, status, payload) {
      const response = await app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
      assert.equal(response.statusCode, status, method + ' ' + url);
      crudPassed++;
      return status === 204 ? null : response.json();
    }
    for (const table of ['products', 'items']) {
      const base = bases[table];
      const payload = { id: ids[table], organization_id: org, name: 'synthetic',
        ...(table === 'items' ? { product_id: ids.products } : {}) };
      const created = await request('POST', base, 201, payload);
      assert.equal(created.id, ids[table]);
      assert.equal(created.organization_id, org);
      const listed = await request('GET', base, 200);
      assert.equal(listed.data.length, 1);
      assert.equal(listed.data[0].id, ids[table]);
      const fetched = await request('GET', base + '/' + ids[table], 200);
      assert.equal(fetched.id, ids[table]);
      const updated = await request('PATCH', base + '/' + ids[table], 200, { name: 'updated' });
      assert.equal(updated.name, 'updated');
      const persisted = await client.query('SELECT name, organization_id FROM product_hub.' + table + ' WHERE id = $1', [ids[table]]);
      assert.deepEqual(persisted.rows, [{ name: 'updated', organization_id: org }]);
    }
    const otherHeaders = { authorization: 'Bearer ' + app.jwt.sign({
      id: crypto.randomUUID(), organization_id: otherOrg }) };
    let tenantRejected = 0;
    for (const table of ['products', 'items']) {
      const base = bases[table];
      const list = await app.inject({ method: 'GET', url: base, headers: otherHeaders });
      assert.equal(list.statusCode, 200);
      assert.deepEqual(list.json().data, []);
      tenantRejected++;
      for (const method of ['GET', 'PATCH', 'DELETE']) {
        const response = await app.inject({ method, url: base + '/' + ids[table],
          headers: otherHeaders, ...(method === 'PATCH' ? { payload: { name: 'forbidden' } } : {}) });
        assert.equal(response.statusCode, 404);
        tenantRejected++;
      }
      const unchanged = await client.query('SELECT name, organization_id FROM product_hub.' + table + ' WHERE id = $1', [ids[table]]);
      assert.deepEqual(unchanged.rows, [{ name: 'updated', organization_id: org }]);
    }
    await client.query('SAVEPOINT composite_fk_conflict');
    try {
      const response = await app.inject({ method: 'POST', url: bases.items, headers: otherHeaders,
        payload: { id: crypto.randomUUID(), organization_id: otherOrg, product_id: ids.products, name: 'forbidden' } });
      assert.equal(response.statusCode, 409);
      assert.equal(response.json().code, 'FOREIGN_KEY_VIOLATION');
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT composite_fk_conflict');
      await client.query('RELEASE SAVEPOINT composite_fk_conflict');
    }
    for (const table of ['items', 'products']) {
      await request('DELETE', bases[table] + '/' + ids[table], 204);
      const remaining = await client.query('SELECT id FROM product_hub.' + table + ' WHERE id = $1', [ids[table]]);
      assert.equal(remaining.rows.length, 0);
    }
    return { crudPassed, tenantRejected, foreignKeyConflicts: 1, missingJwtRejected: 2, unauthorizedRejected: 2,
      deniedQueries: 0, repositoryQueries: queries, certified: false };
  } finally {
    await app.close();
  }
}
module.exports = { exerciseCompositeHttp };
