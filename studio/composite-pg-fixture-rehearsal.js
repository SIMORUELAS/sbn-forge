'use strict';
const { Client } = require('pg');
const PostgresReader = require('../src/inspectors/postgresql/postgres-reader');
const { requireCompositeTestTarget, assertCompositeTestSession } = require('./composite-pg-test-boundary');
const { assertCompositeTestPrivileges } = require('./composite-pg-test-privileges');
const { assertEmptyCompositeSchema } = require('./composite-pg-preflight');
const { createCompositePgProvisioningPlan } = require('./composite-pg-provisioning-plan');

async function rehearseCompositePgFixture(options = {}) {
  const config = requireCompositeTestTarget(options);
  const plan = createCompositePgProvisioningPlan();
  if (options.fixtureApproval !== '1' || options.approvedPlanHash !== plan.planHash ||
      options.dedicatedInstanceConfirmed !== true || config.host !== '127.0.0.1') {
    throw new Error('COMPOSITE_FIXTURE_APPROVAL_REQUIRED');
  }
  const client = new Client({ ...config, options: '-c search_path=pg_catalog',
    application_name: 'sbn-forge-composite-fixture' });
  try {
    await client.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ WRITE');
    try {
      await client.query("SET LOCAL lock_timeout = '5s'");
      await assertCompositeTestPrivileges(client);
      await assertCompositeTestSession(client);
      await assertEmptyCompositeSchema(client);
      for (const sql of plan.fixtureSql) await client.query(sql);
      const reader = new PostgresReader(client);
      const products = await reader.readColumns('product_hub', 'products');
      const items = await reader.readColumns('product_hub', 'items');
      const relations = await reader.readForeignKeys('product_hub', 'items');
      if (products.length !== 3 || items.length !== 4 || relations.length !== 2) {
        throw new Error('COMPOSITE_FIXTURE_CATALOG_MISMATCH');
      }
      return { kind: 'studio.composite.pg.fixture-rehearsal', planHash: plan.planHash,
        tables: ['products', 'items'], columnCounts: [products.length, items.length],
        foreignKeyColumnCount: relations.length, rollbackRequired: true,
        certified: false, installationAuthorized: false, publicationAuthorized: false };
    } finally {
      await client.query('ROLLBACK');
    }
  } finally {
    await client.end();
  }
}
module.exports = { rehearseCompositePgFixture };
