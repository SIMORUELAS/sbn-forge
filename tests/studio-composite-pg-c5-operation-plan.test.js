'use strict';

const { createCompositeC5OperationPlan } = require('../studio/composite-pg-c5-operation-plan');

function fixture(binDirectory = 'C:\\PostgreSQL\\15\\bin') {
  const binaries = ['postgres.exe', 'initdb.exe', 'pg_ctl.exe', 'pg_controldata.exe', 'psql.exe', 'pg_isready.exe']
    .map(name => ({ name, bytes: 100, sha256: 'a'.repeat(64) }));
  return {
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
  };
}

test('creates fixed isolated descriptors without authorizing execution', () => {
  const plan = createCompositeC5OperationPlan(fixture());
  expect(plan.initialization.args).toEqual(['-D', 'C:\\SBN_FORGE_TEST\\data', '-U', 'sbn_forge_admin',
    '--auth=scram-sha-256', '--pwprompt']);
  expect(plan.startup.args).toContain('-h 127.0.0.1 -p 55439');
  expect(plan.startup.shell).toBe(false);
  expect(plan.executable).toBe(false);
  expect(plan.startupAuthorized).toBe(false);
  expect(Object.isFrozen(plan.startup.args)).toBe(true);
});

test('rejects binaries inside the isolated root', () => {
  expect(() => createCompositeC5OperationPlan(fixture('C:\\SBN_FORGE_TEST\\bin')))
    .toThrow('COMPOSITE_C5_DIRECTORY_OVERLAP');
});

test('ignores caller supplied commands and authorization', () => {
  const input = fixture();
  input.startup = { args: ['register'] };
  input.startupAuthorized = true;
  const plan = createCompositeC5OperationPlan(input);
  expect(plan.startup.args).not.toContain('register');
  expect(plan.startupAuthorized).toBe(false);
  expect(plan.planHash).toBe(createCompositeC5OperationPlan(fixture()).planHash);
});

test('retains occupied port and existing data blockers', () => {
  const input = fixture();
  input.portObservation.inUse = true;
  input.administrativeInventory.dataExists = true;
  const plan = createCompositeC5OperationPlan(input);
  expect(plan.blockers).toEqual(expect.arrayContaining(['DEDICATED_PORT_OCCUPIED', 'EXISTING_DATA_DIRECTORY']));
  expect(plan.clusterInitializationAuthorized).toBe(false);
});
