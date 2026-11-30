'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { generateApi, generateIsolatedCompositeApi } = require('../src/generators/backend/api-generator');
const { prepareIsolatedCompositeContext } = require('../src/core/isolated-composite-context');

function definition() {
  return { schema: 'product_hub', table: 'items', columns: [
    { name: 'id', type: 'uuid', primaryKey: true, nullable: false },
    { name: 'organization_id', type: 'uuid', nullable: false },
    { name: 'product_id', type: 'uuid', nullable: false }
  ], compositeRelations: [{ name: 'fk_items_products', targetSchema: 'product_hub',
    targetTable: 'products', columns: [
      { fromColumn: 'organization_id', toColumn: 'organization_id' },
      { fromColumn: 'product_id', toColumn: 'id' }
    ] }] };
}

let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-composite-test-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

test('generates seven isolated API artifacts and preserves ordered composite relations', async () => {
  const input = definition();
  const result = await generateIsolatedCompositeApi(input, { tempRoot: root });
  expect(result.files).toHaveLength(7);
  expect(result).toMatchObject({ certified: false, installationAuthorized: false,
    publicationAuthorized: false, databaseModified: false });
  const manifest = JSON.parse(await fs.readFile(result.manifestPath, 'utf8'));
  expect(manifest.definition.compositeRelations).toEqual(input.compositeRelations);
  expect(manifest.security).toMatchObject({ requireJwt: true, requireOrganizationScope: true });
  expect(manifest).toMatchObject({ isolatedComposite: true, installationAuthorized: false });
  const routes = result.files.find(file => file.key === 'routes');
  const register = require(routes.absolutePath);
  const query = jest.fn();
  await expect(register({}, { database: { query } })).rejects.toThrow('ISOLATED_COMPOSITE_TEST_ONLY');
  await expect(register({}, { database: { query }, isolatedCompositeTestOnly: true }))
    .rejects.toThrow('TENANT_ORGANIZATION_SCOPE_REQUIRED');
  expect(query).not.toHaveBeenCalled();
});

test('ordinary API generation rejects isolated candidate context', async () => {
  await expect(generateApi(prepareIsolatedCompositeContext(definition()), { output: root }))
    .rejects.toThrow('contexto no ejecutable');
  expect(await fs.readdir(root)).toEqual([]);
});

test.each([
  ['nullable tenant', d => { d.columns[1].nullable = true; }],
  ['nonwritable tenant', d => { d.columns[1].writable = false; }],
  ['generated tenant', d => { d.columns[1].generated = true; }],
  ['tenant primary key', d => { d.columns[1].primaryKey = true; }],
  ['nullable relation', d => { d.columns[2].nullable = true; }],
  ['different schema', d => { d.compositeRelations[0].targetSchema = 'other'; }],
  ['missing tenant pair', d => { d.compositeRelations[0].columns[0].toColumn = 'other_id'; }],
  ['unsafe schema', d => { d.schema = 'invalid-schema'; }]
])('rejects %s without writing files', async (_label, mutate) => {
  const input = definition();
  mutate(input);
  await expect(generateIsolatedCompositeApi(input, { tempRoot: root })).rejects.toThrow();
  expect(await fs.readdir(root)).toEqual([]);
});
