'use strict';

const crypto = require('node:crypto');
const { createCompositeAdministrativeResourcePlan } = require('./composite-pg-administrative-resource-plan');

const targets = Object.freeze(['', 'security', 'security\\trust', 'security\\ledger']);
// FILE_WRITE_DATA, APPEND_DATA, WRITE_EA, DELETE_CHILD, WRITE_ATTRIBUTES,
// DELETE, WRITE_DAC, WRITE_OWNER, GENERIC_WRITE, GENERIC_ALL.
const mutationMask = 0x500d0156;
function reviewCompositeC5NtfsAccess({ accountSid, observations } = {}) {
  if (typeof accountSid !== 'string' || !/^S-1-5-21-\d+-\d+-\d+-\d+$/.test(accountSid) ||
      !Array.isArray(observations) || observations.length !== targets.length ||
      targets.some(name => observations.filter(entry => entry && entry.name === name &&
        entry.accountSid === accountSid && Number.isSafeInteger(entry.grantedMask) &&
        entry.grantedMask >= 0 && entry.grantedMask <= 0xffffffff &&
        typeof entry.ownerSid === 'string' && /^S-\d+(?:-\d+)+$/.test(entry.ownerSid)).length !== 1)) {
    throw new Error('COMPOSITE_C5_NTFS_OBSERVATION_INVALID');
  }
  const results = targets.map(name => {
    const entry = observations.find(item => item.name === name);
    return Object.freeze({ name, mutationAccessObserved: (entry.grantedMask & mutationMask) !== 0,
      runnerOwnershipObserved: entry.ownerSid === accountSid });
  });
  const blockers = ['INDEPENDENT_EFFECTIVE_ACCESS_EVIDENCE_REQUIRED',
    'ANCESTOR_AND_DESCENDANT_ACCESS_REVIEW_REQUIRED', 'TOKEN_PRIVILEGES_REVIEW_REQUIRED'];
  if (results.some(entry => entry.mutationAccessObserved || entry.runnerOwnershipObserved)) {
    blockers.push('RUNNER_MUTATION_OR_OWNERSHIP_OBSERVED');
  }
  const report = {
    kind: 'studio.composite.pg.c5.ntfs-policy-review', version: 1,
    administrativePlanHash: createCompositeAdministrativeResourcePlan().administrativePlanHash,
    accountSid, results: Object.freeze(results), blockers: Object.freeze(blockers),
    effectiveAccessVerified: false, protectedLedgerVerified: false,
    executable: false, clusterInitializationAuthorized: false, startupAuthorized: false,
    provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { reviewCompositeC5NtfsAccess };
