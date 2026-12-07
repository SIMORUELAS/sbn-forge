'use strict';

const { reviewCompositeC5PhysicalInventory } = require('../studio/composite-pg-c5-physical-review');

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

const now = Date.parse('2026-12-07T12:00:00Z');
function physical() {
  const { reference, ...input } = fixture();
  const evidence = {
    ...input, kind: 'studio.composite.pg.c5.physical-inventory', version: 1,
    observedAtUtc: new Date(now).toISOString(),
    aclEvidence: input.administrativeInventory.directories.map(entry => ({
      name: entry.name, owner: 'Administrators', sddl: 'O:BAD:P(A;;FA;;;BA)', inheritanceProtected: true
    }))
  };
  evidence.inventory.binaries = evidence.inventory.binaries.map(binary => ({
    ...binary, signatureStatus: 'Valid', signerThumbprint: 'a'.repeat(40)
  }));
  return { evidence, reference };
}

test('complete evidence cannot grant execution even with caller flags', () => {
  const { evidence, reference } = physical();
  evidence.effectiveAccessVerified = true;
  const report = reviewCompositeC5PhysicalInventory(evidence, reference, now);
  expect(report.aclCount).toBe(10);
  expect(report.effectiveAccessVerified).toBe(false);
  expect(report.clusterInitializationAuthorized).toBe(false);
  expect(report.blockers).toContain('PHYSICAL_EVIDENCE_PROVENANCE_REQUIRED');
});

test.each([-300001, 1])('rejects stale or future observation %i', offset => {
  const { evidence, reference } = physical();
  evidence.observedAtUtc = new Date(now + offset).toISOString();
  expect(() => reviewCompositeC5PhysicalInventory(evidence, reference, now))
    .toThrow('COMPOSITE_C5_PHYSICAL_EVIDENCE_STALE');
});

test('rejects missing ACL', () => {
  const { evidence, reference } = physical();
  evidence.aclEvidence.pop();
  expect(() => reviewCompositeC5PhysicalInventory(evidence, reference, now))
    .toThrow('COMPOSITE_C5_ACL_EVIDENCE_INCOMPLETE');
});

test('rejects duplicate ACL', () => {
  const { evidence, reference } = physical();
  evidence.aclEvidence[1] = evidence.aclEvidence[0];
  expect(() => reviewCompositeC5PhysicalInventory(evidence, reference, now))
    .toThrow('COMPOSITE_C5_ACL_EVIDENCE_INCOMPLETE');
});

test('flags unsigned binary and inherited security directory', () => {
  const { evidence, reference } = physical();
  evidence.inventory.binaries[0].signatureStatus = 'NotSigned';
  evidence.inventory.binaries[0].signerThumbprint = null;
  evidence.aclEvidence.find(entry => entry.name === 'security').inheritanceProtected = false;
  expect(reviewCompositeC5PhysicalInventory(evidence, reference, now).blockers)
    .toEqual(expect.arrayContaining(['BINARY_SIGNATURE_REVIEW_REQUIRED',
      'PROTECTED_DIRECTORY_INHERITANCE_REVIEW_REQUIRED']));
});
