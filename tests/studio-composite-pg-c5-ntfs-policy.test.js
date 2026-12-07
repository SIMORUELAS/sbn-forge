'use strict';

const { reviewCompositeC5NtfsAccess } = require('../studio/composite-pg-c5-ntfs-policy');
function fixture() {
  const accountSid = 'S-1-5-21-1-2-3-1001';
  return { accountSid, observations: ['', 'security', 'security\\trust', 'security\\ledger']
    .map(name => ({ name, accountSid, ownerSid: 'S-1-5-32-544', grantedMask: 0x120089 })) };
}
test('read-only declared masks never certify effective access', () => {
  const report = reviewCompositeC5NtfsAccess(fixture());
  expect(report.results.every(entry => !entry.mutationAccessObserved)).toBe(true);
  expect(report.effectiveAccessVerified).toBe(false);
  expect(report.startupAuthorized).toBe(false);
});
test.each([2, 4, 16, 64, 256, 0x10000, 0x40000, 0x80000, 0x40000000, 0x10000000])('flags mutation mask %i', mask => {
  const input = fixture();
  input.observations[3].grantedMask = mask;
  expect(reviewCompositeC5NtfsAccess(input).blockers).toContain('RUNNER_MUTATION_OR_OWNERSHIP_OBSERVED');
});
test('flags runner ownership', () => {
  const input = fixture();
  input.observations[0].ownerSid = input.accountSid;
  expect(reviewCompositeC5NtfsAccess(input).blockers).toContain('RUNNER_MUTATION_OR_OWNERSHIP_OBSERVED');
});
test('rejects incomplete observations', () => {
  const input = fixture();
  input.observations.pop();
  expect(() => reviewCompositeC5NtfsAccess(input)).toThrow('COMPOSITE_C5_NTFS_OBSERVATION_INVALID');
});
test('rejects another account', () => {
  const input = fixture();
  input.observations[0].accountSid = 'S-1-5-21-1-2-3-1002';
  expect(() => reviewCompositeC5NtfsAccess(input)).toThrow('COMPOSITE_C5_NTFS_OBSERVATION_INVALID');
});
