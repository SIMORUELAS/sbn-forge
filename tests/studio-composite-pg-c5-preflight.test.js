'use strict';

const { reviewCompositeC5Preflight } = require('../studio/composite-pg-c5-preflight');

function fixture() {
  const binaries = ['postgres.exe', 'initdb.exe', 'pg_ctl.exe', 'pg_controldata.exe', 'psql.exe', 'pg_isready.exe']
    .map(name => ({ name, bytes: 100, sha256: 'a'.repeat(64) }));
  const binDirectory = 'C:\\PostgreSQL\\15\\bin';
  return {
    inventory: { binDirectory, binaries },
    reference: { binDirectory, binaries: binaries.map(entry => ({ ...entry })), release: '15.1', packageSha256: 'b'.repeat(64) },
    administrativeInventory: {
      rootDirectory: 'C:\\SBN_FORGE_TEST', accountExists: true, accountEnabled: false,
      dataExists: false, evidenceExists: true,
      directories: ['', 'logs', 'security', 'security\\trust', 'security\\ledger', 'evidence',
        'evidence\\environment', 'evidence\\identity', 'evidence\\provisioning', 'evidence\\certification']
        .map(name => ({ name, exists: true, reparsePoint: false, isDirectory: true }))
    },
    portObservation: { address: '127.0.0.1', port: 55439, inUse: false }
  };
}

test('matching evidence cannot authorize any operation', () => {
  const input = fixture();
  input.clusterInitializationAuthorized = true;
  const result = reviewCompositeC5Preflight(input);
  expect(result.blockers).toContain('INDEPENDENT_BINARY_TRUST_REQUIRED');
  for (const key of Object.keys(result).filter(key => key.endsWith('Authorized'))) {
    expect(result[key]).toBe(false);
  }
  expect(result.executable).toBe(false);
  expect(result.certified).toBe(false);
  expect(result.reviewHash).toBe(reviewCompositeC5Preflight(input).reviewHash);
});

test('existing data and occupied port are explicit blockers', () => {
  const input = fixture();
  input.administrativeInventory.dataExists = true;
  input.portObservation.inUse = true;
  const result = reviewCompositeC5Preflight(input);
  expect(result.blockers).toEqual(expect.arrayContaining(['EXISTING_DATA_DIRECTORY', 'DEDICATED_PORT_OCCUPIED']));
});

test('rejects a different port', () => {
  const input = fixture();
  input.portObservation.port = 5432;
  expect(() => reviewCompositeC5Preflight(input)).toThrow('COMPOSITE_C5_PORT_OBSERVATION_INVALID');
});

test('rejects binary mismatch', () => {
  const input = fixture();
  input.reference.binaries[0].sha256 = 'c'.repeat(64);
  expect(() => reviewCompositeC5Preflight(input)).toThrow('COMPOSITE_BINARY_REFERENCE_MISMATCH');
});

test('reparse point prevents administrative readiness', () => {
  const input = fixture();
  input.administrativeInventory.directories[0].reparsePoint = true;
  expect(reviewCompositeC5Preflight(input).blockers).toContain('ADMINISTRATIVE_RESOURCES_NOT_READY');
});
