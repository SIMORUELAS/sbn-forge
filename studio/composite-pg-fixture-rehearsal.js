'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { generateMultiCompositeIsolated } = require('./multi-composite-isolated-generation');
const { exerciseCompositeHttp } = require('./composite-pg-http-rehearsal');
const { Client } = require('pg');
const { readCompositeFixtureDefinition } = require('./composite-pg-fixture-definition');
const { assertCompositeCatalogCoverage } = require('./composite-pg-catalog-coverage');
const { createMultiReferentialManifest } = require('./multi-referential-manifest');
const PostgresReader = require('../src/inspectors/postgresql/postgres-reader');
const { requireCompositeTestTarget, assertCompositeTestSession } = require('./composite-pg-test-boundary');
const { assertCompositeTestPrivileges } = require('./composite-pg-test-privileges');
const { assertEmptyCompositeSchema } = require('./composite-pg-preflight');
const { createCompositePgProvisioningPlan } = require('./composite-pg-provisioning-plan');

const { assertCompositeFixtureExecutionAuthorized } = require('./composite-pg-execution-gate');

async function rehearseCompositePgFixture(options = {}) {
  const config = requireCompositeTestTarget(options);
  const plan = createCompositePgProvisioningPlan();
  if (options.fixtureApproval !== '1' || options.approvedPlanHash !== plan.planHash ||
      options.dedicatedInstanceConfirmed !== true || config.host !== '127.0.0.1') {
    throw new Error('COMPOSITE_FIXTURE_APPROVAL_REQUIRED');
  }
  assertCompositeFixtureExecutionAuthorized();
  const client = new Client({ ...config, options: '-c search_path=pg_catalog',
    application_name: 'sbn-forge-composite-fixture' });
  try {
    await client.connect();
    const lock = await client.query('SELECT pg_catalog.pg_try_advisory_lock($1, $2) AS acquired', [731904, 20261130]);
    if (lock.rows?.length !== 1 || lock.rows[0].acquired !== true) {
      throw new Error('COMPOSITE_FIXTURE_ALREADY_RUNNING');
    }
    // Session lock remains held through rollback and subsequent cleanup verification.
    let evidence;
    let executionError;
    let fixtureStarted = false;
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ WRITE');
    try {
      await client.query("SET LOCAL lock_timeout = '5s'");
      await assertCompositeTestPrivileges(client);
      await assertCompositeTestSession(client);
      await assertEmptyCompositeSchema(client);
      fixtureStarted = true;
      for (const sql of plan.fixtureSql) { await client.query(sql); }
      const reader = new PostgresReader(client);
      const definition = await readCompositeFixtureDefinition(reader);
      await assertCompositeCatalogCoverage(client, reader, definition);
      const manifest = await createMultiReferentialManifest(definition, reader);
      if (!manifest.compositeReviewComplete) {
        throw new Error('COMPOSITE_FIXTURE_CATALOG_MISMATCH');
      }
      const generated = await generateMultiCompositeIsolated(definition, reader);
      let artifacts;
      let httpEvidence;
      try {
        if (generated.manifestHash !== manifest.manifestHash ||
            generated.artifacts.length !== 14 ||
            JSON.stringify(generated.orderedTables) !== JSON.stringify(['products', 'items'])) {
          throw new Error('COMPOSITE_FIXTURE_GENERATION_MISMATCH');
        }
        artifacts = [];
        for (const artifact of generated.artifacts) {
          const bytes = await fs.readFile(path.join(generated.directory, artifact.path));
          if (bytes.length !== artifact.bytes) { throw new Error('COMPOSITE_FIXTURE_ARTIFACT_MISMATCH'); }
          artifacts.push({ ...artifact, sha256: crypto.createHash('sha256').update(bytes).digest('hex') });
        }
        httpEvidence = await exerciseCompositeHttp(client, generated);
      } finally {
        await fs.rm(generated.directory, { recursive: true, force: true });
      }
      evidence = { kind: 'studio.composite.pg.fixture-rehearsal', planHash: plan.planHash,
        tables: ['products', 'items'], columnCounts: definition.tables.map(table => table.columns.length),
        foreignKeyColumnCount: definition.foreignKeyGroups[0].columns.length,
        definitionHash: manifest.definitionHash, manifestHash: manifest.manifestHash,
        artifacts, httpEvidence, temporaryArtifactsRemoved: true, rollbackRequired: true,
        certified: false, installationAuthorized: false, publicationAuthorized: false };
    } catch (error) {
      executionError = error;
    } finally {
      try { await client.query('ROLLBACK'); }
      catch (error) { throw new Error('COMPOSITE_FIXTURE_ROLLBACK_FAILED', { cause: error }); }
    }
    if (executionError && !fixtureStarted) { throw executionError; }
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      await assertCompositeTestPrivileges(client);
      await assertCompositeTestSession(client);
      await assertEmptyCompositeSchema(client);
    } finally {
      await client.query('ROLLBACK');
    }
    if (executionError) { throw executionError; }
    const report = { ...evidence, version: 1,
      target: { database: config.database, role: config.user, schema: 'product_hub',
        dedicatedInstanceAttested: true, independentInstanceIdentityVerified: false },
      rollbackConfirmed: true, emptySchemaAfterRollback: true,
      cooperativeExclusiveLock: true };
    return { ...report, evidenceHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') };
  } finally {
    await client.end();
  }
}
module.exports = { rehearseCompositePgFixture };
