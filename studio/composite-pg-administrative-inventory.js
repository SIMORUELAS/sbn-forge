'use strict';

const crypto = require('node:crypto');
const { createCompositeAdministrativeResourcePlan } = require('./composite-pg-administrative-resource-plan');
const { validateWindowsDirectory } = require('./composite-pg-local-environment-review');

const ROOT = 'C:\\SBN_FORGE_TEST';
const DIRECTORIES = Object.freeze(['', 'logs', 'security', 'security\\trust',
  'security\\ledger', 'evidence', 'evidence\\environment', 'evidence\\identity',
  'evidence\\provisioning', 'evidence\\certification']);

function reviewCompositeAdministrativeInventory(input = {}) {
  const { rootDirectory, accountExists, accountEnabled, directories, dataExists, evidenceExists } = input;
  if (validateWindowsDirectory(rootDirectory) !== ROOT ||
      [accountExists, dataExists, evidenceExists].some(value => typeof value !== 'boolean') ||
      (accountExists ? typeof accountEnabled !== 'boolean' : accountEnabled !== null) ||
      !Array.isArray(directories) || directories.length !== DIRECTORIES.length ||
      DIRECTORIES.some(name => directories.filter(entry => entry && entry.name === name &&
        typeof entry.exists === 'boolean' && typeof entry.reparsePoint === 'boolean' &&
        typeof entry.isDirectory === 'boolean').length !== 1)) {
    throw new Error('COMPOSITE_ADMIN_INVENTORY_INVALID');
  }
  const unsafe = dataExists || accountEnabled === true ||
    directories.some(entry => entry.reparsePoint || (entry.exists && !entry.isDirectory));
  const present = directories.filter(entry => entry.exists).length;
  const state = unsafe ? 'blocked' :
    !accountExists && present === 0 && !evidenceExists ? 'absent' :
      accountExists && present === DIRECTORIES.length && evidenceExists ? 'review-required' : 'partial';
  const report = {
    kind: 'studio.composite.pg.administrative-inventory-review', version: 1,
    administrativePlanHash: createCompositeAdministrativeResourcePlan().administrativePlanHash,
    rootDirectory, accountExists, accountEnabled, dataExists, evidenceExists,
    directories: DIRECTORIES.map(name => {
      const entry = directories.find(item => item.name === name);
      return { name, exists: entry.exists, reparsePoint: entry.reparsePoint, isDirectory: entry.isDirectory };
    }),
    state, independentEvidenceVerified: false, effectiveAccessVerified: false,
    resourceCreationAuthorized: false, clusterInitializationAuthorized: false,
    provisioningAuthorized: false, fixtureExecutionAuthorized: false,
    installationAuthorized: false, publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { reviewCompositeAdministrativeInventory };
