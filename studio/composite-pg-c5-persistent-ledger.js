'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { reviewCompositeC5ScopedApproval } = require('./composite-pg-c5-scoped-approval');

// Internal persistence primitive. Never launches a process or grants execution.
async function persistReservation(directory, plan) {
  const id = plan.authorizationId;
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    throw new Error('COMPOSITE_C5_LEDGER_ID_INVALID');
  }
  if (!['prepare', 'initialize', 'startup'].includes(plan.operation) ||
      typeof plan.reservationPlanHash !== 'string' || !/^[a-f0-9]{64}$/.test(plan.reservationPlanHash) ||
      !Number.isSafeInteger(plan.expiresAt)) {
    throw new Error('COMPOSITE_C5_LEDGER_PLAN_INVALID');
  }
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(directory) !== directory) {
    throw new Error('COMPOSITE_C5_LEDGER_PATH_INVALID');
  }
  const record = { version: 1, authorizationId: id, operation: plan.operation,
    reservationPlanHash: plan.reservationPlanHash, recordedAtUtc: new Date().toISOString() };
  async function write(name) {
    const handle = await fs.open(path.join(directory, name), 'wx', 0o600);
    try {
      await handle.writeFile(JSON.stringify(record), 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
  // Any failure after lock creation leaves the lock for manual reconciliation.
  await write('c5-cluster-55439.lock');
  if (Date.now() >= plan.expiresAt) {
    throw new Error('COMPOSITE_C5_LEDGER_APPROVAL_EXPIRED');
  }
  await write('c5-' + id + '.json');
  return Object.freeze({ kind: 'studio.composite.pg.c5.ledger-receipt', version: 1,
    recordHash: crypto.createHash('sha256').update(JSON.stringify(record)).digest('hex'),
    authorizationId: id, lockRetained: true, consumptionRecorded: true,
    protectedLedgerVerified: false, replayProtectionVerified: false,
    executable: false, clusterInitializationAuthorized: false, startupAuthorized: false,
    provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false });
}

// Physical entry point remains disabled until independent ACL and approval integration.
async function reserveCompositeC5Physical(operation, input, options) {
  reviewCompositeC5ScopedApproval(operation, input, options);
  throw new Error('COMPOSITE_C5_PHYSICAL_LEDGER_DISABLED');
}
module.exports = { persistReservation, reserveCompositeC5Physical };
