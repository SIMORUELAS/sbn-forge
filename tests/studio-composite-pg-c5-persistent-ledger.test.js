'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { persistReservation } = require('../studio/composite-pg-c5-persistent-ledger');
let directory;
const id = '12345678-1234-4234-8234-123456789abc';
const plan = () => ({ authorizationId: id, operation: 'initialize',
  reservationPlanHash: 'a'.repeat(64), expiresAt: Date.now() + 60000 });
beforeEach(async () => { directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'forge-c5-ledger-'))); });
afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });
test('persists consumption and retains exclusive lock', async () => {
  const receipt = await persistReservation(directory, plan());
  expect(receipt.consumptionRecorded).toBe(true);
  expect(receipt.startupAuthorized).toBe(false);
  expect(await fs.readdir(directory)).toHaveLength(2);
  await expect(persistReservation(directory, plan())).rejects.toMatchObject({ code: 'EEXIST' });
});
test('concurrent requests cannot both acquire lock', async () => {
  const results = await Promise.allSettled([persistReservation(directory, plan()), persistReservation(directory, plan())]);
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
});
test('expired approval retains lock without consumption', async () => {
  await expect(persistReservation(directory, { ...plan(), expiresAt: 0 })).rejects.toThrow('COMPOSITE_C5_LEDGER_APPROVAL_EXPIRED');
  expect(await fs.readdir(directory)).toEqual(['c5-cluster-55439.lock']);
});
test('existing consumption is never overwritten', async () => {
  const file = path.join(directory, 'c5-' + id + '.json');
  await fs.writeFile(file, 'original');
  await expect(persistReservation(directory, plan())).rejects.toMatchObject({ code: 'EEXIST' });
  expect(await fs.readFile(file, 'utf8')).toBe('original');
  expect(await fs.readdir(directory)).toHaveLength(2);
});
test('rejects path injection in authorization id', async () => {
  await expect(persistReservation(directory, { ...plan(), authorizationId: '../bad' })).rejects.toThrow('COMPOSITE_C5_LEDGER_ID_INVALID');
  expect(await fs.readdir(directory)).toHaveLength(0);
});
