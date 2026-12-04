'use strict';

const { reviewCompositeC5Identity } = require('../studio/composite-pg-c5-identity-review');

function fixture() {
  const binaries = ['postgres.exe', 'initdb.exe', 'pg_ctl.exe', 'pg_controldata.exe', 'psql.exe', 'pg_isready.exe']
    .map(name => ({ name, bytes: 100, sha256: 'a'.repeat(64) }));
  const binDirectory = 'C:\\PostgreSQL\\15\\bin';
  return {
    input: {
      inventory: { binDirectory, binaries },
      reference: { binDirectory, binaries, release: '15.1', packageSha256: 'b'.repeat(64) },
      administrativeInventory: {
        rootDirectory: 'C:\\SBN_FORGE_TEST', accountExists: false, accountEnabled: null,
        dataExists: false, evidenceExists: false,
        directories: ['', 'logs', 'security', 'security\\trust', 'security\\ledger', 'evidence',
          'evidence\\environment', 'evidence\\identity', 'evidence\\provisioning', 'evidence\\certification']
          .map(name => ({ name, exists: false, reparsePoint: false, isDirectory: false }))
      },
      portObservation: { address: '127.0.0.1', port: 55439, inUse: false }
    },
    observation: {
      physicalIdentifier: '123456789', liveIdentifier: '123456789',
      liveDataDirectory: 'C:\\SBN_FORGE_TEST\\data', address: '127.0.0.1', port: 55439,
      windowsAccount: 'SBNForgePgTest', postmasterPid: 1234, listenerPid: 1234
    }
  };
}

test('correlates declared identity without certifying or granting privileges', () => {
  const { input, observation } = fixture();
  observation.independentEvidenceVerified = true;
  const result = reviewCompositeC5Identity(input, observation);
  expect(result.declaredObservationsMatched).toBe(true);
  expect(result.independentEvidenceVerified).toBe(false);
  expect(result.certified).toBe(false);
  expect(result.provisioningAuthorized).toBe(false);
  expect(result.reviewHash).toBe(reviewCompositeC5Identity(input, observation).reviewHash);
  expect(result).not.toHaveProperty('physicalIdentifier');
});

test.each([
  ['liveDataDirectory', 'C:\\Other\\data'], ['address', '0.0.0.0'], ['port', 5432],
  ['windowsAccount', 'Administrator'], ['listenerPid', 1235], ['postmasterPid', 0]
])('rejects mismatched %s', (key, value) => {
  const { input, observation } = fixture();
  observation[key] = value;
  expect(() => reviewCompositeC5Identity(input, observation)).toThrow('COMPOSITE_C5_IDENTITY_OBSERVATION_MISMATCH');
});

test('rejects mismatched physical and live identifiers', () => {
  const { input, observation } = fixture();
  observation.liveIdentifier = '987654321';
  expect(() => reviewCompositeC5Identity(input, observation)).toThrow('COMPOSITE_PHYSICAL_LIVE_IDENTITY_MISMATCH');
});
