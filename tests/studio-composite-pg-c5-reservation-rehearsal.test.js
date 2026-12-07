'use strict';

const crypto = require('node:crypto');
const { rehearseCompositeC5Reservations } = require('../studio/composite-pg-c5-reservation-rehearsal');

test('concurrent attempts share an exclusive resource lock', async () => {
  const report = await rehearseCompositeC5Reservations({ authorizationIds: [crypto.randomUUID(), crypto.randomUUID()] });
  expect([...report.outcomes].sort()).toEqual(['RESOURCE_BUSY', 'SYNTHETIC_RESERVED']);
  expect(report.recordCount).toBe(1);
  expect(report.recordHashes[0]).toMatch(/^[a-f0-9]{64}$/);
  expect(report.startupAuthorized).toBe(false);
  expect(report.protectedLedgerVerified).toBe(false);
});

test('sequential duplicate authorization is rejected', async () => {
  const id = crypto.randomUUID();
  const report = await rehearseCompositeC5Reservations({ authorizationIds: [id, id], concurrent: false });
  expect(report.outcomes).toEqual(['SYNTHETIC_RESERVED', 'ALREADY_CONSUMED']);
  expect(report.recordCount).toBe(1);
  expect(report.replayProtectionVerified).toBe(false);
});

test('distinct sequential authorizations create separate records', async () => {
  const report = await rehearseCompositeC5Reservations({ authorizationIds: [crypto.randomUUID(), crypto.randomUUID()], concurrent: false });
  expect(report.outcomes).toEqual(['SYNTHETIC_RESERVED', 'SYNTHETIC_RESERVED']);
  expect(report.recordCount).toBe(2);
});

test('rejects path injection', async () => {
  await expect(rehearseCompositeC5Reservations({ authorizationIds: ['../outside', crypto.randomUUID()] }))
    .rejects.toThrow('COMPOSITE_C5_REHEARSAL_INVALID');
});

test('interrupted operation retains lock and consumed record until synthetic cleanup', async () => {
  const report = await rehearseCompositeC5Reservations({
    authorizationIds: [crypto.randomUUID(), crypto.randomUUID()],
    concurrent: false, interruptAfterConsumption: true
  });
  expect(report.outcomes).toEqual(['SYNTHETIC_INTERRUPTED', 'RESOURCE_BUSY']);
  expect(report.recordCount).toBe(1);
  expect(report.lockRetained).toBe(true);
  expect(report.startupAuthorized).toBe(false);
});
