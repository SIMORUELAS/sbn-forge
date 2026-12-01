'use strict';

const crypto = require('node:crypto');
const { createCompositePgProvisioningPlan } = require('./composite-pg-provisioning-plan');

function createCompositeDisposableEnvironmentPlan() {
  const provisioning = createCompositePgProvisioningPlan();
  const plan = {
    kind: 'studio.composite.pg.disposable-environment-plan',
    version: 1,
    provisioningPlanHash: provisioning.planHash,
    target: provisioning.target,
    environment: {
      platform: 'win32',
      bindAddress: '127.0.0.1',
      dedicatedPortRequired: true,
      freshDataDirectoryRequired: true,
      existingClusterReuseForbidden: true,
      syntheticDataOnly: true
    },
    stages: [
      'Inventory local PostgreSQL binaries without executing provisioning',
      'Select a new dedicated data directory and unused loopback port',
      'Require explicit administrator approval before initdb',
      'Initialize a fresh cluster with password authentication',
      'Verify process ownership, data directory and listening port independently',
      'Compare pg_controldata identifier with live administrative SQL identity',
      'Establish independently protected trust policy and authorization ledger',
      'Review provisioning plan before creating database and restricted runner',
      'Verify restricted runner privileges and empty fixture schema',
      'Require separate authorization for transactional fixture execution'
    ],
    cleanupPolicy: {
      automaticDeletionAuthorized: false,
      existingResourcesDeletionForbidden: true,
      explicitCleanupApprovalRequired: true
    },
    executable: false,
    clusterInitializationAuthorized: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false,
    installationAuthorized: false,
    publicationAuthorized: false,
    certified: false
  };
  return Object.freeze({
    ...plan,
    environmentPlanHash: crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex')
  });
}

module.exports = { createCompositeDisposableEnvironmentPlan };
