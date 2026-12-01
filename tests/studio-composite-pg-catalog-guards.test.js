'use strict';
const { assertCompositeTestPrivileges } = require('../studio/composite-pg-test-privileges');
const { assertCompositeCatalogCoverage } = require('../studio/composite-pg-catalog-coverage');

const privileges = { no_database_create: true, no_external_schema_create: true,
  test_schema_ready: true, marker_read_only: true, no_external_table_write: true,
  no_temporary_objects: true, no_external_sequence_write: true, no_custom_privileged_functions: true };
test('accepts complete effective privilege evidence', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [privileges] }) };
  expect(await assertCompositeTestPrivileges(client)).toMatchObject({
    privilegesVerified: true, schema: 'product_hub', installationAuthorized: false,
    publicationAuthorized: false
  });
});
test.each(Object.keys(privileges))('rejects missing or false privilege control %s', async key => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [{ ...privileges, [key]: false }] }) };
  await expect(assertCompositeTestPrivileges(client)).rejects.toThrow('COMPOSITE_TEST_PRIVILEGES_DENIED');
  client.query.mockResolvedValue({ rows: [{ ...privileges, [key]: null }] });
  await expect(assertCompositeTestPrivileges(client)).rejects.toThrow('COMPOSITE_TEST_PRIVILEGES_DENIED');
});
const definition = { source: { schema: 'product_hub' },
  tables: [{ name: 'products' }, { name: 'items' }],
  foreignKeyGroups: [{ name: 'items_product_fk', fromTable: 'items', toTable: 'products',
    columns: [{ fromColumn: 'organization_id', toColumn: 'organization_id' },
      { fromColumn: 'product_id', toColumn: 'id' }] }] };
function fixture() {
  const rows = [{ constraint_name: 'items_product_fk' }, { constraint_name: 'items_product_fk' }];
  return {
    reader: { readForeignKeys: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce(rows) },
    client: { query: jest.fn().mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ constraint_name: 'items_product_fk', enforced: true }] }) }
  };
}
test('checks every selected table including parents without outgoing foreign keys', async () => {
  const { reader, client } = fixture();
  await expect(assertCompositeCatalogCoverage(client, reader, definition)).resolves.toBeUndefined();
  expect(reader.readForeignKeys.mock.calls).toEqual([['product_hub', 'products'], ['product_hub', 'items']]);
  expect(client.query).toHaveBeenCalledTimes(2);
});
test('rejects undeclared parent foreign key before enforcement query', async () => {
  const { reader, client } = fixture();
  reader.readForeignKeys.mockReset().mockResolvedValue([{ constraint_name: 'unknown_fk' }]);
  await expect(assertCompositeCatalogCoverage(client, reader, definition))
    .rejects.toThrow('COMPOSITE_CATALOG_FOREIGN_KEY_COVERAGE_MISMATCH');
  expect(client.query).not.toHaveBeenCalled();
});
test.each([[[]], [[{ constraint_name: 'items_product_fk', enforced: false }]],
  [[{ constraint_name: 'items_product_fk', enforced: null }]],
  [[{ constraint_name: 'other_fk', enforced: true }]]])('rejects incomplete enforcement evidence %#', async rows => {
  const { reader, client } = fixture();
  client.query.mockReset().mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows });
  await expect(assertCompositeCatalogCoverage(client, reader, definition))
    .rejects.toThrow('COMPOSITE_CATALOG_ENFORCEMENT_DENIED');
});
