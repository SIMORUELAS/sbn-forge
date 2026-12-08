'use strict';
const crypto = require('node:crypto');
const { reviewCompositeAdministrativeInventory } = require('./composite-pg-administrative-inventory');

function planCompositeC5AdministrativePreparation(inventory) {
  const review = reviewCompositeAdministrativeInventory(inventory);
  // Never repair, adopt or overwrite partially existing resources automatically.
  const actions = review.state === 'absent' ? [
    { type: 'create-disabled-local-account', name: 'SBNForgePgTest' },
    ...review.directories.map(entry => ({ type: 'create-protected-directory', name: entry.name })),
    { type: 'record-administrative-evidence', name: 'windows-administrative-preparation.json' }
  ] : [];
  const report = {
    kind: 'studio.composite.pg.c5.administrative-preparation-plan', version: 1,
    inventoryHash: review.reviewHash, administrativePlanHash: review.administrativePlanHash,
    state: review.state, rootDirectory: review.rootDirectory,
    actions: Object.freeze(actions.map(action => Object.freeze(action))),
    blockers: Object.freeze([
      'EXPLICIT_ADMINISTRATIVE_APPROVAL_REQUIRED', 'FRESH_INVENTORY_REQUIRED',
      'INDEPENDENT_ACL_POLICY_REQUIRED',
      ...(review.state === 'absent' ? [] : ['EXISTING_RESOURCES_REQUIRE_INDEPENDENT_REVIEW'])
    ]),
    dataDirectoryCreationAllowed: false, accountEnableAllowed: false,
    executable: false, resourceCreationAuthorized: false,
    clusterInitializationAuthorized: false, startupAuthorized: false,
    provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, planHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}
module.exports = { planCompositeC5AdministrativePreparation };
