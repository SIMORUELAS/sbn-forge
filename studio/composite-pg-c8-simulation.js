'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { reviewCompositeC8Approval, persistCompositeC8Reservation } = require('./composite-pg-c8-approval');
const { createCompositeC8Contract, reviewCompositeC8Role } = require('./composite-pg-c8-contract');
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const scenarios = Object.freeze(['success','rejected','unknown','interrupted','unsafeRole']);

async function simulateCompositeC8RoleCreation(history, inventory, authorization, scenario) {
  if (!scenarios.includes(scenario)) { throw new Error('COMPOSITE_C8_SCENARIO_INVALID'); }
  const approval = reviewCompositeC8Approval(history, inventory, authorization);
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'forge-c8-simulation-')));
  try {
    const receipt = await persistCompositeC8Reservation(dir, approval);
    const contract = createCompositeC8Contract();
    let roleReviewHash = null;
    let roleState = 'UNVERIFIED';
    if (scenario === 'success' || scenario === 'unsafeRole') {
      const observation = { role: contract.target.role, attributes: { ...contract.attributes },
        memberships: [], members: [], passwordAbsent: true };
      if (scenario === 'unsafeRole') { observation.attributes.login = true; }
      try {
        roleReviewHash = reviewCompositeC8Role(observation).reviewHash;
        roleState = 'DECLARED_QUARANTINED';
      } catch (error) {
        if (error.message !== 'COMPOSITE_C8_ROLE_STATE_MISMATCH') { throw error; }
        roleState = 'UNSAFE';
      }
    }
    const report = { kind: 'studio.composite.pg.c8.simulation', version: 1, synthetic: true,
      approvalReviewHash: approval.reviewHash, reservationHash: receipt.recordHash, scenario, roleState, roleReviewHash,
      status: roleState === 'DECLARED_QUARANTINED' ? 'SYNTHETIC_SUCCESS' : 'RECONCILIATION_REQUIRED',
      roleMayExist: scenario !== 'rejected', lockRetainedInSimulation: receipt.lockRetained,
      authorizationConsumedInSimulation: receipt.consumptionRecorded, automaticRetryAllowed: false,
      automaticDropAllowed: false, lockReleaseAllowed: false, independentEvidenceVerified: false,
      executable: false, provisioningAuthorized: false, roleCreated: false, credentialActivationAuthorized: false,
      fixtureExecutionAuthorized: false, installationAuthorized: false, publicationAuthorized: false, certified: false };
    return Object.freeze({ ...report, reviewHash: digest(report) });
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
}
module.exports = { simulateCompositeC8RoleCreation };
