'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { reviewCompositeC7Approval, persistCompositeC7Reservation } = require('./composite-pg-c7-approval');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const scenarios = Object.freeze({
  success: ['ACKNOWLEDGED', 'COMMITTED'],
  creationFailure: ['REJECTED', 'NOT_STARTED'],
  creationUnknown: ['UNKNOWN', 'NOT_STARTED'],
  schemaFailure: ['ACKNOWLEDGED', 'ROLLED_BACK'],
  schemaUnknown: ['ACKNOWLEDGED', 'UNKNOWN'],
  interruption: ['ACKNOWLEDGED', 'NOT_STARTED']
});
async function simulateCompositeC7Provisioning(context, options, native, inventory, authorization, scenario) {
  if (typeof scenario !== 'string' || !Object.hasOwn(scenarios, scenario)) {
    throw new Error('COMPOSITE_C7_SCENARIO_INVALID');
  }
  const approval = reviewCompositeC7Approval(context, options, native, inventory, authorization);
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'forge-c7-simulation-')));
  try {
    const receipt = await persistCompositeC7Reservation(dir, approval);
    const [creation, configuration] = scenarios[scenario];
    const report = { kind: 'studio.composite.pg.c7.simulation', version: 1, synthetic: true,
      approvalReviewHash: approval.reviewHash, reservationHash: receipt.recordHash,
      scenario, creation, configuration,
      status: scenario === 'success' ? 'SYNTHETIC_SUCCESS' : 'RECONCILIATION_REQUIRED',
      databaseMayExist: creation !== 'REJECTED', lockRetainedInSimulation: receipt.lockRetained,
      authorizationConsumedInSimulation: receipt.consumptionRecorded,
      automaticRetryAllowed: false, automaticDropAllowed: false, lockReleaseAllowed: false,
      independentEvidenceVerified: false, executable: false, provisioningAuthorized: false,
      databaseModified: false, certified: false, fixtureExecutionAuthorized: false,
      installationAuthorized: false, publicationAuthorized: false };
    return Object.freeze({ ...report, reviewHash: digest(report) });
  } finally {
    // Only the private synthetic workspace is removed; no physical ledger is touched.
    await fs.rm(dir, { recursive: true, force: true });
  }
}
module.exports = { simulateCompositeC7Provisioning };
