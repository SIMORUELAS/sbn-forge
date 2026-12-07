'use strict';

const { reviewCompositeC5Startup } = require('../studio/composite-pg-c5-startup-review');
const { createCompositeC5OperationPlan } = require('../studio/composite-pg-c5-operation-plan');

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

function states() {
  const input = fixture();
  const initialization = { planHash: createCompositeC5OperationPlan(input).planHash,
    exitCode: 0, dataDirectoryCreated: true, systemIdentifier: '123456789' };
  const observation = { dataExists: true, reparsePoint: false, portInUse: false,
    postmasterPresent: false, pgVersion: '15', clusterState: 'shut down',
    dataDirectory: 'C:\\SBN_FORGE_TEST\\data', systemIdentifier: '123456789' };
  return { input, initialization, observation };
}

test('post-init state matches without granting startup', () => {
  const { input, initialization, observation } = states();
  const report = reviewCompositeC5Startup(input, initialization, observation);
  expect(report.declaredStateMatched).toBe(true);
  expect(report.startupAuthorized).toBe(false);
  expect(report.freshInitializationVerified).toBe(false);
});

test.each([
  { dataExists: false }, { reparsePoint: true }, { portInUse: true },
  { postmasterPresent: true }, { pgVersion: '16' }, { clusterState: 'in production' },
  { systemIdentifier: '123456790' }, { dataDirectory: 'C:\\Other\\data' }
])('rejects unsafe post-init observation %j', change => {
  const { input, initialization, observation } = states();
  expect(() => reviewCompositeC5Startup(input, initialization, { ...observation, ...change }))
    .toThrow('COMPOSITE_C5_STARTUP_STATE_INVALID');
});

test('rejects preexisting data at initial inspection', () => {
  const { input, initialization, observation } = states();
  input.administrativeInventory.dataExists = true;
  expect(() => reviewCompositeC5Startup(input, initialization, observation))
    .toThrow('COMPOSITE_C5_INITIAL_STATE_BLOCKED');
});

test('rejects mismatched initialization plan', () => {
  const { input, initialization, observation } = states();
  initialization.planHash = 'a'.repeat(64);
  expect(() => reviewCompositeC5Startup(input, initialization, observation))
    .toThrow('COMPOSITE_C5_STARTUP_STATE_INVALID');
});
