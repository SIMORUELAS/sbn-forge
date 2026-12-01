'use strict';
jest.mock('../studio/multi-definition-store', () => ({ validateMultiDefinition: jest.fn(input => input) }));
jest.mock('../studio/composite-pg-test-boundary', () => ({ assertCompositeTestSession: jest.fn() }));
jest.mock('../studio/composite-pg-test-privileges', () => ({ assertCompositeTestPrivileges: jest.fn() }));
jest.mock('../studio/composite-pg-catalog-coverage', () => ({ assertCompositeCatalogCoverage: jest.fn() }));
jest.mock('../studio/multi-referential-manifest', () => ({ createMultiReferentialManifest: jest.fn() }));
const { reviewCompositePgCatalog } = require('../studio/composite-pg-catalog-review');
const { assertCompositeTestSession } = require('../studio/composite-pg-test-boundary');
const { assertCompositeTestPrivileges } = require('../studio/composite-pg-test-privileges');
const { assertCompositeCatalogCoverage } = require('../studio/composite-pg-catalog-coverage');
const { createMultiReferentialManifest } = require('../studio/multi-referential-manifest');
const input = { source: { schema: 'product_hub' } };
const begin = 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY';
const searchPath = 'SET LOCAL search_path = pg_catalog';
let client;
beforeEach(() => {
  jest.resetAllMocks();
  require('../studio/multi-definition-store').validateMultiDefinition.mockImplementation(value => value);
  client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
  createMultiReferentialManifest.mockResolvedValue({ compositeReviewComplete: true });
});
test('reviews all gates on the same client before commit', async () => {
  const result = await reviewCompositePgCatalog(client, input);
  expect(result).toMatchObject({ readOnly: true, certified: false,
    installationAuthorized: false, publicationAuthorized: false });
  expect(client.query.mock.calls).toEqual([[begin], [searchPath], ['COMMIT']]);
  expect(assertCompositeTestSession).toHaveBeenCalledWith(client);
  expect(assertCompositeTestPrivileges).toHaveBeenCalledWith(client);
  const reader = assertCompositeCatalogCoverage.mock.calls[0][1];
  expect(reader.datasource).toBe(client);
  expect(createMultiReferentialManifest).toHaveBeenCalledWith(input, reader);
  const order = [client.query.mock.invocationCallOrder[1],
    assertCompositeTestSession.mock.invocationCallOrder[0],
    assertCompositeTestPrivileges.mock.invocationCallOrder[0],
    assertCompositeCatalogCoverage.mock.invocationCallOrder[0],
    createMultiReferentialManifest.mock.invocationCallOrder[0],
    client.query.mock.invocationCallOrder[2]];
  expect(order).toEqual([...order].sort((a, b) => a - b));
});
test('rejects external schema before any SQL', async () => {
  await expect(reviewCompositePgCatalog(client, { source: { schema: 'public' } }))
    .rejects.toThrow('COMPOSITE_TEST_SCHEMA_DENIED');
  expect(client.query).not.toHaveBeenCalled();
});
test.each([assertCompositeTestSession, assertCompositeTestPrivileges,
  assertCompositeCatalogCoverage, createMultiReferentialManifest])('rolls back failed gate %#', async gate => {
  gate.mockRejectedValueOnce(new Error('denied'));
  await expect(reviewCompositePgCatalog(client, input)).rejects.toThrow('denied');
  expect(client.query.mock.calls).toEqual([[begin], [searchPath], ['ROLLBACK']]);
});
test('rolls back incomplete manifest', async () => {
  createMultiReferentialManifest.mockResolvedValueOnce({ compositeReviewComplete: false });
  await expect(reviewCompositePgCatalog(client, input)).rejects.toThrow('COMPOSITE_CATALOG_REVIEW_INCOMPLETE');
  expect(client.query.mock.calls).toEqual([[begin], [searchPath], ['ROLLBACK']]);
});
test('signals rollback failure for connection disposal', async () => {
  assertCompositeTestSession.mockRejectedValueOnce(new Error('denied'));
  client.query.mockResolvedValueOnce({}).mockResolvedValueOnce({})
    .mockRejectedValueOnce(new Error('connection lost'));
  await expect(reviewCompositePgCatalog(client, input)).rejects.toThrow('COMPOSITE_CATALOG_ROLLBACK_FAILED');
});
