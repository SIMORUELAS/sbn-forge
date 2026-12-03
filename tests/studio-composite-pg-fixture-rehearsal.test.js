'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
jest.mock('../studio/composite-pg-execution-gate', () => ({ assertCompositeFixtureExecutionAuthorized: jest.fn() }));
jest.mock('pg', () => ({ Client: jest.fn() }));
jest.mock('../studio/composite-pg-test-boundary', () => ({
  requireCompositeTestTarget: jest.fn(), assertCompositeTestSession: jest.fn()
}));
jest.mock('../studio/composite-pg-test-privileges', () => ({ assertCompositeTestPrivileges: jest.fn() }));
jest.mock('../studio/composite-pg-preflight', () => ({ assertEmptyCompositeSchema: jest.fn() }));
jest.mock('../studio/composite-pg-fixture-definition', () => ({ readCompositeFixtureDefinition: jest.fn() }));
jest.mock('../studio/composite-pg-catalog-coverage', () => ({ assertCompositeCatalogCoverage: jest.fn() }));
jest.mock('../studio/multi-referential-manifest', () => ({ createMultiReferentialManifest: jest.fn() }));
jest.mock('../studio/multi-composite-isolated-generation', () => ({ generateMultiCompositeIsolated: jest.fn() }));
jest.mock('../studio/composite-pg-http-rehearsal', () => ({ exerciseCompositeHttp: jest.fn() }));
const { Client } = require('pg');
const { assertCompositeFixtureExecutionAuthorized } = require('../studio/composite-pg-execution-gate');
const { requireCompositeTestTarget, assertCompositeTestSession } = require('../studio/composite-pg-test-boundary');
const { assertCompositeTestPrivileges } = require('../studio/composite-pg-test-privileges');
const { assertEmptyCompositeSchema } = require('../studio/composite-pg-preflight');
const { readCompositeFixtureDefinition } = require('../studio/composite-pg-fixture-definition');
const { assertCompositeCatalogCoverage } = require('../studio/composite-pg-catalog-coverage');
const { createMultiReferentialManifest } = require('../studio/multi-referential-manifest');
const { generateMultiCompositeIsolated } = require('../studio/multi-composite-isolated-generation');
const { exerciseCompositeHttp } = require('../studio/composite-pg-http-rehearsal');
const { createCompositePgProvisioningPlan } = require('../studio/composite-pg-provisioning-plan');
const { rehearseCompositePgFixture } = require('../studio/composite-pg-fixture-rehearsal');
const plan = createCompositePgProvisioningPlan();
const options = { fixtureApproval: '1', approvedPlanHash: plan.planHash, dedicatedInstanceConfirmed: true };
const readOnly = 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY';
let client, directory, generated;
beforeEach(async () => {
  jest.resetAllMocks();
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-fixture-unit-'));
  generated = { directory, manifestHash: 'manifest', orderedTables: ['products', 'items'], artifacts: [] };
  for (let i = 0; i < 14; i++) {
    const filename = 'artifact-' + i;
    await fs.writeFile(path.join(directory, filename), 'test');
    generated.artifacts.push({ path: filename, bytes: 4, table: i < 7 ? 'products' : 'items' });
  }
  client = { connect: jest.fn(), end: jest.fn(), query: jest.fn().mockResolvedValue({ rows: [{ acquired: true }] }) };
  Client.mockImplementation(() => client);
  requireCompositeTestTarget.mockReturnValue({ host: '127.0.0.1' });
  readCompositeFixtureDefinition.mockResolvedValue({ tables: [{ columns: [1, 2, 3] }, { columns: [1, 2, 3, 4] }], foreignKeyGroups: [{ columns: [1, 2] }] });
  createMultiReferentialManifest.mockResolvedValue({ compositeReviewComplete: true, manifestHash: 'manifest', definitionHash: 'definition' });
  generateMultiCompositeIsolated.mockResolvedValue(generated);
  exerciseCompositeHttp.mockResolvedValue({ crudPassed: 10 });
});
afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });
const sqlCalls = () => client.query.mock.calls.map(([sql]) => sql);
test('returns evidence only after rollback and fresh cleanup inspection', async () => {
  const result = await rehearseCompositePgFixture(options);
  expect(result).toMatchObject({ rollbackConfirmed: true, emptySchemaAfterRollback: true,
    cooperativeExclusiveLock: true, temporaryArtifactsRemoved: true, certified: false,
    installationAuthorized: false, publicationAuthorized: false, httpEvidence: { crudPassed: 10 } });
  expect(result.artifacts).toHaveLength(14);
  expect(result.artifacts[0].sha256).toBe(crypto.createHash('sha256').update('test').digest('hex'));
  expect(sqlCalls().slice(-3)).toEqual(['ROLLBACK', readOnly, 'ROLLBACK']);
  expect(assertEmptyCompositeSchema).toHaveBeenCalledTimes(2);
  expect(exerciseCompositeHttp).toHaveBeenCalledWith(client, generated);
  await expect(fs.stat(directory)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(client.end).toHaveBeenCalledTimes(1);
});
test.each([{ fixtureApproval: '0' }, { approvedPlanHash: 'wrong' }, { dedicatedInstanceConfirmed: false }])('rejects invalid approval %#', async patch => {
  await expect(rehearseCompositePgFixture({ ...options, ...patch })).rejects.toThrow('COMPOSITE_FIXTURE_APPROVAL_REQUIRED');
  expect(Client).not.toHaveBeenCalled();
});
test('blocks connection when independent authorization is unavailable', async () => {
  assertCompositeFixtureExecutionAuthorized.mockImplementationOnce(() => {
    throw new Error('COMPOSITE_FIXTURE_INDEPENDENT_AUTHORIZATION_REQUIRED');
  });
  await expect(rehearseCompositePgFixture(options)).rejects.toThrow('COMPOSITE_FIXTURE_INDEPENDENT_AUTHORIZATION_REQUIRED');
  expect(Client).not.toHaveBeenCalled();
});

test('real gate rejects even caller-supplied approval', () => {
  const gate = jest.requireActual('../studio/composite-pg-execution-gate');
  expect(() => gate.assertCompositeFixtureExecutionAuthorized(options))
    .toThrow('COMPOSITE_FIXTURE_INDEPENDENT_AUTHORIZATION_REQUIRED');
});

test('rejects competing lock before transaction', async () => {
  client.query.mockResolvedValueOnce({ rows: [{ acquired: false }] });
  await expect(rehearseCompositePgFixture(options)).rejects.toThrow('COMPOSITE_FIXTURE_ALREADY_RUNNING');
  expect(client.query).toHaveBeenCalledTimes(1);
  expect(client.end).toHaveBeenCalledTimes(1);
});
test.each([assertCompositeTestPrivileges, assertCompositeTestSession, assertEmptyCompositeSchema])('rejects pre-DDL gate %#', async gate => {
  gate.mockRejectedValueOnce(new Error('denied'));
  await expect(rehearseCompositePgFixture(options)).rejects.toThrow('denied');
  expect(sqlCalls().some(sql => sql.startsWith('CREATE TABLE'))).toBe(false);
  expect(sqlCalls().at(-1)).toBe('ROLLBACK');
  expect(client.end).toHaveBeenCalledTimes(1);
});
test.each([readCompositeFixtureDefinition, assertCompositeCatalogCoverage, createMultiReferentialManifest, generateMultiCompositeIsolated, exerciseCompositeHttp])('checks cleanup after failed execution gate %#', async gate => {
  gate.mockRejectedValueOnce(new Error('execution failed'));
  await expect(rehearseCompositePgFixture(options)).rejects.toThrow('execution failed');
  expect(sqlCalls().slice(-3)).toEqual(['ROLLBACK', readOnly, 'ROLLBACK']);
  expect(assertEmptyCompositeSchema).toHaveBeenCalledTimes(2);
  expect(client.end).toHaveBeenCalledTimes(1);
  if (gate === exerciseCompositeHttp) { await expect(fs.stat(directory)).rejects.toMatchObject({ code: 'ENOENT' }); }
});
test('rejects inconsistent generation evidence and removes files', async () => {
  generated.manifestHash = 'wrong';
  await expect(rehearseCompositePgFixture(options)).rejects.toThrow('COMPOSITE_FIXTURE_GENERATION_MISMATCH');
  expect(exerciseCompositeHttp).not.toHaveBeenCalled();
  await expect(fs.stat(directory)).rejects.toMatchObject({ code: 'ENOENT' });
});
test('rejects artifact size mismatch', async () => {
  generated.artifacts[0].bytes = 99;
  await expect(rehearseCompositePgFixture(options)).rejects.toThrow('COMPOSITE_FIXTURE_ARTIFACT_MISMATCH');
  expect(exerciseCompositeHttp).not.toHaveBeenCalled();
});
test('rejects residual schema after rollback', async () => {
  assertEmptyCompositeSchema.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('residual objects'));
  await expect(rehearseCompositePgFixture(options)).rejects.toThrow('residual objects');
  expect(client.end).toHaveBeenCalledTimes(1);
});
test('fails closed if rollback fails', async () => {
  client.query.mockImplementation(async sql => {
    if (sql === 'ROLLBACK') { throw new Error('connection lost'); }
    return { rows: [{ acquired: true }] };
  });
  await expect(rehearseCompositePgFixture(options)).rejects.toThrow('COMPOSITE_FIXTURE_ROLLBACK_FAILED');
  expect(sqlCalls()).not.toContain(readOnly);
  expect(client.end).toHaveBeenCalledTimes(1);
});
