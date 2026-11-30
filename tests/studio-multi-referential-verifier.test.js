'use strict';
const { verifyMultiReferentialEvidence } = require('../studio/multi-referential-verifier');
const col = name => ({ name, type: 'uuid', nullable: false });
function fixture() {
  const columns = [{ fromColumn: 'organization_id', toColumn: 'organization_id' },
    { fromColumn: 'product_id', toColumn: 'id' }];
  const input = { kind: 'studio.multitable.preview', version: 1, name: 'catalog',
    mode: 'READ_ONLY_PREVIEW', source: { profile: 'pg_test', schema: 'product_hub' },
    primaryTable: 'products', tables: [
      { name: 'products', columns: [col('id'), col('organization_id')], primaryKey: ['id'] },
      { name: 'items', columns: [col('id'), col('organization_id'), col('product_id')], primaryKey: ['id'] }
    ], relations: columns.map(pair => ({ fromTable: 'items', toTable: 'products', ...pair })),
    foreignKeyGroups: [{ name: 'fk_items_products', fromTable: 'items', toTable: 'products', columns }] };
  const rows = columns.map(pair => ({ constraint_name: 'fk_items_products',
    column_name: pair.fromColumn, referenced_column: pair.toColumn,
    referenced_schema: 'product_hub', referenced_table: 'products', validated: true,
    deferrable: false, initially_deferred: false, match_type: 's',
    update_rule: 'NO ACTION', delete_rule: 'RESTRICT' }));
  const metadata = Object.fromEntries(input.tables.map(table => [table.name,
    table.columns.map(column => ({ column_name: column.name, data_type: 'uuid',
      udt_name: 'uuid', is_nullable: 'NO' }))]));
  const reader = { readForeignKeys: jest.fn(async () => rows),
    readColumns: jest.fn(async (_schema, table) => metadata[table]),
    readPrimaryKey: jest.fn(async () => [{ column_name: 'id' }]),
    readUniqueConstraints: jest.fn(async () => [{ name: 'uq_org_id', columns: ['organization_id', 'id'] }]) };
  return { input, reader, rows, metadata };
}
test('matches catalog evidence without authorizing execution', async () => {
  const { input, reader } = fixture();
  const result = await verifyMultiReferentialEvidence(input, reader);
  expect(result.results[0]).toMatchObject({ status: 'catalog-match', targetKey: 'unique-constraint',
    tenantStatus: 'tenant-pair-present', typesMatch: true, mandatoryPairs: true, safeActions: true, certified: false });
  expect(reader.readForeignKeys).toHaveBeenCalledWith('product_hub', 'items');
  expect(result).toMatchObject({ generationAuthorized: false, installationAuthorized: false, publicationAuthorized: false });
});
test.each([
  ['missing constraint', f => f.rows.pop(), 'catalog-mismatch'],
  ['changed target', f => { f.rows[0].referenced_column = 'id'; }, 'catalog-mismatch'],
  ['changed order', f => f.rows.reverse(), 'catalog-mismatch'],
  ['unvalidated', f => { f.rows[0].validated = false; }, 'catalog-policy-denied'],
  ['deferred', f => { f.rows[0].deferrable = true; }, 'catalog-policy-denied'],
  ['missing evidence', f => { delete f.rows[0].validated; }, 'catalog-policy-denied'],
  ['cascade', f => { f.rows[0].update_rule = 'CASCADE'; }, 'catalog-policy-denied'],
  ['nullable organization', f => { f.metadata.items[1].is_nullable = 'YES'; }, 'catalog-policy-denied'],
  ['nullable product', f => { f.metadata.items[2].is_nullable = 'YES'; }, 'catalog-policy-denied'],
  ['type mismatch', f => { f.metadata.items[2].udt_name = 'text'; }, 'catalog-policy-denied'],
  ['missing unique key', f => f.reader.readUniqueConstraints.mockResolvedValue([]), 'catalog-policy-denied']
])('rejects %s', async (_name, mutate, status) => {
  const f = fixture();
  f.input.foreignKeyGroups[0].evidence = { validated: true, certified: true };
  mutate(f);
  const result = await verifyMultiReferentialEvidence(f.input, f.reader);
  expect(result.results[0]).toMatchObject({ status, certified: false });
  expect(result.installationAuthorized).toBe(false);
});
test('propagates catalog query failures instead of granting authority', async () => {
  const { input, reader } = fixture();
  reader.readForeignKeys.mockRejectedValue(new Error('connection lost'));
  await expect(verifyMultiReferentialEvidence(input, reader)).rejects.toThrow('connection lost');
});

const { createMultiReferentialManifest } = require('../studio/multi-referential-manifest');
function enabledFixture() {
  const f = fixture();
  for (const table of f.input.tables) {
    table.settings = { resourceEnabled: true, formEnabled: false, permissions: ['read'] };
  }
  return f;
}
test('manifest binds complete composite review without execution authority', async () => {
  const { input, reader } = enabledFixture();
  const manifest = await createMultiReferentialManifest(input, reader);
  expect(manifest).toMatchObject({ compositeReviewComplete: true, certified: false,
    executable: false, generationAuthorized: false, installationAuthorized: false,
    publicationAuthorized: false });
  for (const key of ['definitionHash', 'evidenceHash', 'manifestHash']) {
    expect(manifest[key]).toMatch(/^[a-f0-9]{64}$/);
  }
  expect(await createMultiReferentialManifest(input, reader)).toEqual(manifest);
  const { manifestHash, ...payload } = manifest;
  expect(require('node:crypto').createHash('sha256').update(JSON.stringify(payload)).digest('hex'))
    .toBe(manifestHash);
});
test('catalog mismatch changes evidence and manifest hashes but not definition hash', async () => {
  const { input, reader, rows } = enabledFixture();
  const before = await createMultiReferentialManifest(input, reader);
  rows.pop();
  const after = await createMultiReferentialManifest(input, reader);
  expect(after.compositeReviewComplete).toBe(false);
  expect(after.definitionHash).toBe(before.definitionHash);
  expect(after.evidenceHash).not.toBe(before.evidenceHash);
  expect(after.manifestHash).not.toBe(before.manifestHash);
  expect(after.generationAuthorized).toBe(false);
});
test('manifest rejects catalog read failure', async () => {
  const { input, reader } = enabledFixture();
  reader.readForeignKeys.mockRejectedValue(new Error('catalog unavailable'));
  await expect(createMultiReferentialManifest(input, reader)).rejects.toThrow('catalog unavailable');
});

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { generateMultiReferentialIsolatedReview } = require('../studio/multi-referential-isolated-review');

test('isolated review writes only the diagnostic manifest and SQL reference', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-review-test-'));
  try {
    const { input, reader } = enabledFixture();
    const result = await generateMultiReferentialIsolatedReview(input, reader, { tempRoot: root });
    expect(result).toMatchObject({ executable: false, certified: false, databaseModified: false,
      generationAuthorized: false, installationAuthorized: false, publicationAuthorized: false });
    expect(await fs.readdir(result.directory)).toEqual(['referential-review.json', 'referential-sql-review.json']);
    const bytes = await fs.readFile(path.join(result.directory, 'referential-review.json'));
    const sqlBytes = await fs.readFile(path.join(result.directory, 'referential-sql-review.json'));
    expect(result.artifacts).toEqual([{ path: 'referential-review.json', bytes: bytes.length },
      { path: 'referential-sql-review.json', bytes: sqlBytes.length }]);
    const sqlReview = JSON.parse(sqlBytes.toString('utf8'));
    expect(sqlReview).toMatchObject({ manifestHash: result.manifestHash, executable: false, certified: false });
    expect(sqlReview.references[0].sqlReference).toBe('FOREIGN KEY ("organization_id", "product_id") REFERENCES "product_hub"."products" ("organization_id", "id")');
    expect(reader.readForeignKeys).toHaveBeenCalledTimes(1);
    const manifest = JSON.parse(bytes.toString('utf8'));
    expect(manifest).toEqual(await createMultiReferentialManifest(input, reader));
    expect(result.manifestHash).toBe(manifest.manifestHash);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test.each(['mismatch', 'connection failure'])('isolated review leaves no files on %s', async failure => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-review-test-'));
  try {
    const { input, reader, rows } = enabledFixture();
    if (failure === 'mismatch') { rows.pop(); }
    else { reader.readForeignKeys.mockRejectedValue(new Error('catalog unavailable')); }
    await expect(generateMultiReferentialIsolatedReview(input, reader, { tempRoot: root })).rejects.toThrow();
    expect(await fs.readdir(root)).toEqual([]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});


const { generateMultiCompositeIsolated } = require('../studio/multi-composite-isolated-generation');

function compositePackageFixture() {
  const f = enabledFixture();
  for (const table of f.input.tables) {
    for (const column of table.columns) {
      Object.assign(column, { defaultValue: null, maxLength: null, precision: null,
        scale: null, identity: false, identityGeneration: null });
    }
  }
  return f;
}


test('composes parent and dependent APIs with shared referential evidence', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-package-test-'));
  try {
    const { input, reader } = compositePackageFixture();
    const result = await generateMultiCompositeIsolated(input, reader, { tempRoot: root });
    expect(result.orderedTables).toEqual(['products', 'items']);
    expect(result.artifacts).toHaveLength(14);
    expect(result).toMatchObject({ certified: false, databaseModified: false,
      installationAuthorized: false, publicationAuthorized: false });
    const evidence = JSON.parse(await fs.readFile(path.join(result.directory, 'referential-review.json'), 'utf8'));
    expect(evidence.manifestHash).toBe(result.manifestHash);
    for (const table of result.orderedTables) {
      const files = result.artifacts.filter(file => file.table === table);
      expect(files).toHaveLength(7);
      const entry = files.find(file => file.path.endsWith('sbn-forge.manifest.json'));
      const manifest = JSON.parse(await fs.readFile(path.join(result.directory, entry.path), 'utf8'));
      expect(manifest.security).toMatchObject({ requireJwt: true, requireOrganizationScope: true });
      expect(manifest.isolatedComposite).toBe(true);
      expect(manifest.definition.compositeRelations).toHaveLength(table === 'items' ? 1 : 0);
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test.each(['catalog mismatch', 'reader failure', 'disabled parent', 'nullable tenant'])(
  'composite package rejects %s without leaving files', async failure => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-package-test-'));
    try {
      const { input, reader, rows } = compositePackageFixture();
      if (failure === 'catalog mismatch') { rows.pop(); }
      if (failure === 'reader failure') { reader.readForeignKeys.mockRejectedValue(new Error('offline')); }
      if (failure === 'disabled parent') { input.tables[0].settings.resourceEnabled = false; }
      if (failure === 'nullable tenant') { input.tables[0].columns[1].nullable = true; }
      const expected = failure === 'reader failure' ? 'offline' :
        failure === 'catalog mismatch' ? 'Revisión referencial compuesta incompleta' :
          failure === 'disabled parent' ? 'Composición referencial aislada incompatible' :
            'organization_id UUID obligatorio y asignable requerido';
      await expect(generateMultiCompositeIsolated(input, reader, { tempRoot: root })).rejects.toThrow(expected);
      expect(await fs.readdir(root)).toEqual([]);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
