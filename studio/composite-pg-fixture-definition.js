'use strict';
const { validateMultiDefinition } = require('./multi-definition-store');

async function readCompositeFixtureDefinition(reader) {
  const expected = { products: ['id', 'organization_id', 'name'],
    items: ['id', 'organization_id', 'product_id', 'name'] };
  const tables = [];
  for (const [name, names] of Object.entries(expected)) {
    const rows = await reader.readColumns('product_hub', name);
    const primary = await reader.readPrimaryKey('product_hub', name);
    const unique = await reader.readUniqueConstraints('product_hub', name);
    if (rows.length !== names.length || rows.some((row, index) => {
      const type = names[index] === 'name' ? 'text' : 'uuid';
      return row.column_name !== names[index] || row.data_type !== type ||
        row.udt_name !== type || row.is_nullable !== 'NO' ||
        row.column_default !== null || row.is_identity !== 'NO';
    }) || primary.length !== 1 || primary[0].column_name !== 'id' ||
      (name === 'products' ? unique.length !== 1 ||
        unique[0].name !== 'products_org_id_unique' ||
        JSON.stringify(unique[0].columns) !== JSON.stringify(['organization_id', 'id']) :
        unique.length !== 0)) {
      throw new Error('COMPOSITE_FIXTURE_CATALOG_MISMATCH');
    }
    tables.push({ name, columns: rows.map(row => ({
      name: row.column_name, type: row.data_type, nullable: false,
      defaultValue: null, maxLength: null, precision: null, scale: null,
      identity: false, identityGeneration: null
    })), primaryKey: primary.map(row => row.column_name), uniqueConstraints: unique,
    settings: { resourceEnabled: true, formEnabled: false,
      permissions: ['read', 'create', 'update', 'delete'] } });
  }
  const columns = [{ fromColumn: 'organization_id', toColumn: 'organization_id' },
    { fromColumn: 'product_id', toColumn: 'id' }];
  return validateMultiDefinition({ kind: 'studio.multitable.preview', version: 1,
    name: 'composite_fixture', mode: 'READ_ONLY_PREVIEW',
    source: { profile: 'pg_test', schema: 'product_hub' }, primaryTable: 'products',
    tables, relations: columns.map(pair => ({ fromTable: 'items', toTable: 'products', ...pair })),
    foreignKeyGroups: [{ name: 'items_product_fk', fromTable: 'items', toTable: 'products', columns }] });
}
module.exports = { readCompositeFixtureDefinition };
