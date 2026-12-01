'use strict';
const { Client } = require('pg');
const { requireCompositeTestTarget, assertCompositeTestSession } = require('./composite-pg-test-boundary');
const { assertCompositeTestPrivileges } = require('./composite-pg-test-privileges');

const { inspectCompositeInstanceIdentity } = require('./composite-pg-instance-identity');

async function assertEmptyCompositeSchema(client) {
  const result = await client.query(`
    SELECT EXISTS (
      SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'product_hub'
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'product_hub'
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'product_hub'
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_type t
      JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'product_hub'
    ) AS empty_schema
  `);
  if (result.rows?.length !== 1 || result.rows[0].empty_schema !== true) {
    throw new Error('COMPOSITE_TEST_SCHEMA_NOT_EMPTY');
  }
}

async function preflightCompositePg(options) {
  const config = requireCompositeTestTarget(options);
  const client = new Client({ ...config, options: '-c search_path=pg_catalog',
    application_name: 'sbn-forge-composite-preflight' });
  try {
    await client.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await assertCompositeTestPrivileges(client);
    const session = await assertCompositeTestSession(client);
    await assertEmptyCompositeSchema(client);
    const identity = options.expectedIdentifier === undefined ? null :
      await inspectCompositeInstanceIdentity(client, options.expectedIdentifier);
    await client.query('ROLLBACK');
    return { ...session, ...(identity ? { sessionIdentifierHash: identity.identifierHash } : {}), privilegesVerified: true, emptySchemaVerified: true,
      readOnly: true, databaseModified: false, certified: false,
      fixtureExecutionAuthorized: false };
  } finally {
    // A dedicated connection is never returned to a pool; disconnect aborts open transactions.
    await client.end();
  }
}
module.exports = { assertEmptyCompositeSchema, preflightCompositePg };
