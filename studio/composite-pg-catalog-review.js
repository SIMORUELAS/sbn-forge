'use strict';
const { assertCompositeCatalogCoverage } = require('./composite-pg-catalog-coverage');
const PostgresReader = require('../src/inspectors/postgresql/postgres-reader');
const { assertCompositeTestSession } = require('./composite-pg-test-boundary');
const { assertCompositeTestPrivileges } = require('./composite-pg-test-privileges');
const { createMultiReferentialManifest } = require('./multi-referential-manifest');
const { validateMultiDefinition } = require('./multi-definition-store');

// Caller supplies a fresh, dedicated checked-out client, not a pool.
async function reviewCompositePgCatalog(client, input) {
  const definition = validateMultiDefinition(input);
  if (definition.source.schema !== 'product_hub') {
    throw new Error('COMPOSITE_TEST_SCHEMA_DENIED');
  }
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await client.query('SET LOCAL search_path = pg_catalog');
    await assertCompositeTestSession(client);
    await assertCompositeTestPrivileges(client);
    const reader = new PostgresReader(client);
    await assertCompositeCatalogCoverage(client, reader, definition);
    const manifest = await createMultiReferentialManifest(definition, reader);
    if (!manifest.compositeReviewComplete) {
      throw new Error('COMPOSITE_CATALOG_REVIEW_INCOMPLETE');
    }
    await client.query('COMMIT');
    return { manifest, isolation: 'repeatable read', readOnly: true,
      certified: false, installationAuthorized: false, publicationAuthorized: false };
  } catch (error) {
    try { await client.query('ROLLBACK'); }
    catch { throw new Error('COMPOSITE_CATALOG_ROLLBACK_FAILED', { cause: error }); }
    throw error;
  }
}
module.exports = { reviewCompositePgCatalog };
