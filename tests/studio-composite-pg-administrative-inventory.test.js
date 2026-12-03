'use strict';

const crypto = require('node:crypto');
const { reviewCompositeAdministrativeInventory } = require('../studio/composite-pg-administrative-inventory');
const { reviewCompositeAdministrativeEvidence } = require('../studio/composite-pg-administrative-evidence-review');

const names = ['', 'logs', 'security', 'security\\trust', 'security\\ledger',
  'evidence', 'evidence\\environment', 'evidence\\identity', 'evidence\\provisioning', 'evidence\\certification'];
function inventory(present = true) {
  return { rootDirectory: 'C:\\SBN_FORGE_TEST', accountExists: present,
    accountEnabled: present ? false : null, dataExists: false, evidenceExists: present,
    directories: names.map(name => ({ name, exists: present, isDirectory: present, reparsePoint: false })) };
}
function evidence(patch = {}) {
  const document = { kind: 'studio.composite.pg.windows-administrative-preparation', version: 1,
    rootDirectory: 'C:\\SBN_FORGE_TEST', proposedDataDirectory: 'C:\\SBN_FORGE_TEST\\data',
    runnerAccount: 'SBNForgePgTest', runnerEnabled: false, proposedPort: 55439,
    bindAddress: '127.0.0.1', administratorElevated: true, explicitAclPolicyVerified: true,
    dataDirectoryCreated: false, clusterInitialized: false, clusterInitializationAuthorized: false,
    provisioningAuthorized: false, fixtureExecutionAuthorized: false, installationAuthorized: false,
    publicationAuthorized: false, certified: false, ...patch };
  const value = JSON.stringify(document);
  return { inventory: inventory(), evidence: value,
    expectedEvidenceHash: crypto.createHash('sha256').update(value).digest('hex') };
}
test('classifies absent resources without authorization', () => {
  expect(reviewCompositeAdministrativeInventory(inventory(false))).toMatchObject({
    state: 'absent', resourceCreationAuthorized: false, clusterInitializationAuthorized: false });
});
test('classifies incomplete resources', () => {
  expect(reviewCompositeAdministrativeInventory({ ...inventory(), evidenceExists: false }).state).toBe('partial');
});
test.each([{ dataExists: true }, { accountEnabled: true }])('blocks unsafe inventory %#', patch => {
  expect(reviewCompositeAdministrativeInventory({ ...inventory(), ...patch }).state).toBe('blocked');
});
test('blocks reparse points', () => {
  const input = inventory();
  input.directories[0].reparsePoint = true;
  expect(reviewCompositeAdministrativeInventory(input).state).toBe('blocked');
});
test('rejects duplicate directory entries', () => {
  const input = inventory();
  input.directories[1] = input.directories[0];
  expect(() => reviewCompositeAdministrativeInventory(input)).toThrow('COMPOSITE_ADMIN_INVENTORY_INVALID');
});
test('binds evidence without granting authorization', () => {
  const report = reviewCompositeAdministrativeEvidence(evidence());
  expect(report).toMatchObject({ evidenceHashMatched: true, declaredScopeMatched: true,
    independentEvidenceVerified: false, effectiveAccessVerified: false,
    clusterInitializationAuthorized: false, fixtureExecutionAuthorized: false, certified: false });
  const { reviewHash, ...payload } = report;
  expect(reviewHash).toBe(crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
});
test('rejects altered evidence', () => {
  const input = evidence();
  input.evidence += ' ';
  expect(() => reviewCompositeAdministrativeEvidence(input)).toThrow('COMPOSITE_ADMIN_EVIDENCE_HASH_MISMATCH');
});
test.each([{ proposedPort: 5432 }, { runnerEnabled: true }, { fixtureExecutionAuthorized: true },
  { clusterInitialized: true }, { certified: true }, { bindAddress: '0.0.0.0' }])('rejects scope mismatch %#', patch => {
  expect(() => reviewCompositeAdministrativeEvidence(evidence(patch))).toThrow('COMPOSITE_ADMIN_EVIDENCE_SCOPE_MISMATCH');
});
test('rejects evidence for incomplete resources', () => {
  expect(() => reviewCompositeAdministrativeEvidence({ ...evidence(), inventory: inventory(false) }))
    .toThrow('COMPOSITE_ADMIN_RESOURCES_NOT_READY');
});
