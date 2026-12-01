'use strict';

const crypto = require('node:crypto');
const { createCompositePgProvisioningPlan } = require('./composite-pg-provisioning-plan');
const { createCompositeInitializationContract } = require('./composite-pg-initialization-contract');

function createCompositeAdministrativeResourcePlan() {
  const provisioning = createCompositePgProvisioningPlan();
  const initialization = createCompositeInitializationContract();
  const plan = {
    kind: 'studio.composite.pg.administrative-resource-plan',
    version: 1,
    provisioningPlanHash: provisioning.planHash,
    initializationContractHash: initialization.contractHash,
    target: provisioning.target,
    trustStorage: {
      outsideRepositoryRequired: true,
      administratorControlledAclRequired: true,
      independentlyPinnedSignerFingerprintRequired: true,
      runnerWriteAccessForbidden: true,
      privateKeyInRunnerForbidden: true,
      sharedProtectedReservationLedgerRequired: true
    },
    resources: [
      { name: provisioning.target.database, type: 'database', owner: 'independent-administrator', existingResourcePolicy: 'reject' },
      { name: provisioning.target.role, type: 'login-role', existingResourcePolicy: 'reject',
        attributes: { superuser: false, createdb: false, createrole: false, replication: false, bypassrls: false, inherit: false },
        memberships: [] },
      { name: provisioning.target.schema, type: 'schema', owner: 'independent-administrator', runnerPrivileges: ['USAGE', 'CREATE'] },
      { name: provisioning.marker.schema + '.' + provisioning.marker.table, type: 'authorization-marker',
        owner: 'independent-administrator', runnerPrivileges: ['SELECT'], runnerWriteForbidden: true }
    ],
    privilegePolicy: {
      publicDatabasePrivilegesToRevoke: ['CONNECT', 'CREATE', 'TEMPORARY'],
      runnerDatabasePrivileges: ['CONNECT'],
      runnerPublicSchemaPrivileges: ['USAGE'],
      externalSchemaCreateForbidden: true,
      externalObjectWriteForbidden: true,
      externalDatabaseAccessMustBeReviewed: true,
      effectivePrivilegeVerificationRequired: true,
      identityInspectionPermissionRequiresSeparateReview: true
    },
    executable: false,
    trustStorageVerified: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false,
    installationAuthorized: false,
    publicationAuthorized: false
  };
  return Object.freeze({ ...plan,
    administrativePlanHash: crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex') });
}

module.exports = { createCompositeAdministrativeResourcePlan };
