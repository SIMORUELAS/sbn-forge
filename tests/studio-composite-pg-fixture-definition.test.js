'use strict';
const { readCompositeFixtureDefinition } = require('../studio/composite-pg-fixture-definition');

function fixture() {
  const columns = names => names.map(name => ({
    column_name: name, data_type: name === 'name' ? 'text' : 'uuid',
    udt_name: name === 'name' ? 'text' : 'uuid', is_nullable: 'NO',
    column_default: null, is_identity: 'NO'
  }));
  const tables = {
    products: { columns: columns(['id', 'organization_id', 'name']),
      primary: [{ column_name: 'id' }],
      unique: [{ name: 'products_org_id_unique', columns: ['organization_id', 'id'] }] },
    items: { columns: columns(['id', 'organization_id', 'product_id', 'name']),
      primary: [{ column_name: 'id' }], unique: [] }
  };
  const reader = {
    readColumns: jest.fn(async (_schema, table) => tables[table].columns),
    readPrimaryKey: jest.fn(async (_schema, table) => tables[table].primary),
    readUniqueConstraints: jest.fn(async (_schema, table) => tables[table].unique)
  };
  return { tables, reader };
}
test('maps both tables and ordered tenant-paired foreign key', async () => {
  const { reader } = fixture();
  const result = await readCompositeFixtureDefinition(reader);
  expect(result.source.schema).toBe('product_hub');
  expect(result.tables.map(table => table.name)).toEqual(['products', 'items']);
  expect(result.tables.map(table => table.columns.length)).toEqual([3, 4]);
  expect(result.foreignKeyGroups).toEqual([{
    name: 'items_product_fk', fromTable: 'items', toTable: 'products',
    columns: [{ fromColumn: 'organization_id', toColumn: 'organization_id' },
      { fromColumn: 'product_id', toColumn: 'id' }]
  }]);
  for (const method of ['readColumns', 'readPrimaryKey', 'readUniqueConstraints']) {
    expect(reader[method].mock.calls).toEqual([['product_hub', 'products'], ['product_hub', 'items']]);
  }
});
test.each([
  ['missing column', t => t.items.columns.pop()],
  ['extra column', t => t.products.columns.push({ ...t.products.columns[0] })],
  ['wrong order', t => t.items.columns.reverse()],
  ['wrong name', t => { t.items.columns[2].column_name = 'other_id'; }],
  ['wrong type', t => { t.products.columns[1].data_type = 'text'; }],
  ['wrong underlying type', t => { t.items.columns[2].udt_name = 'text'; }],
  ['nullable tenant', t => { t.products.columns[1].is_nullable = 'YES'; }],
  ['unexpected default', t => { t.products.columns[0].column_default = 'gen_random_uuid()'; }],
  ['identity column', t => { t.items.columns[0].is_identity = 'YES'; }],
  ['missing primary key', t => { t.items.primary = []; }],
  ['wrong primary key', t => { t.products.primary[0].column_name = 'organization_id'; }],
  ['composite primary key', t => t.items.primary.push({ column_name: 'organization_id' })],
  ['missing unique constraint', t => { t.products.unique = []; }],
  ['wrong unique name', t => { t.products.unique[0].name = 'other'; }],
  ['wrong unique order', t => t.products.unique[0].columns.reverse()],
  ['unexpected item unique constraint', t => t.items.unique.push(t.products.unique[0])]
])('rejects %s', async (_label, mutate) => {
  const { tables, reader } = fixture();
  mutate(tables);
  await expect(readCompositeFixtureDefinition(reader)).rejects.toThrow('COMPOSITE_FIXTURE_CATALOG_MISMATCH');
});
test('propagates catalog query failure', async () => {
  const { reader } = fixture();
  reader.readColumns.mockRejectedValueOnce(new Error('catalog unavailable'));
  await expect(readCompositeFixtureDefinition(reader)).rejects.toThrow('catalog unavailable');
});
