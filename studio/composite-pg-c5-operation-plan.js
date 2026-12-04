'use strict';

const crypto = require('node:crypto');
const path = require('node:path').win32;
const { reviewCompositeC5Preflight } = require('./composite-pg-c5-preflight');
const { validateWindowsDirectory } = require('./composite-pg-local-environment-review');

// Descriptors only: no child process, shell, filesystem mutation or authorization.
function createCompositeC5OperationPlan(input) {
  const review = reviewCompositeC5Preflight(input);
  const bin = validateWindowsDirectory(input.inventory.binDirectory);
  const root = 'C:\\SBN_FORGE_TEST';
  const data = path.join(root, 'data');
  const normalizedBin = bin.toLowerCase();
  if (normalizedBin === root.toLowerCase() ||
      normalizedBin.startsWith(root.toLowerCase() + '\\') ||
      root.toLowerCase().startsWith(normalizedBin + '\\')) {
    throw new Error('COMPOSITE_C5_DIRECTORY_OVERLAP');
  }
  const descriptor = (name, args) => Object.freeze({
    executable: path.join(bin, name), args: Object.freeze(args), shell: false
  });
  const plan = {
    kind: 'studio.composite.pg.c5-operation-plan', version: 1,
    preflightHash: review.reviewHash,
    initialization: descriptor('initdb.exe', ['-D', data, '-U', 'sbn_forge_admin',
      '--auth=scram-sha-256', '--pwprompt']),
    startup: descriptor('pg_ctl.exe', ['-D', data, '-l', path.join(root, 'logs', 'postgres.log'),
      '-o', '-h 127.0.0.1 -p 55439', '-w', '-t', '60', 'start']),
    physicalIdentity: descriptor('pg_controldata.exe', [data]),
    requiredWindowsAccount: 'SBNForgePgTest',
    blockers: review.blockers,
    freshInspectionRequired: true,
    protectedReservationRequired: true,
    independentApprovalRequired: true,
    executable: false, clusterInitializationAuthorized: false,
    startupAuthorized: false, provisioningAuthorized: false,
    fixtureExecutionAuthorized: false, installationAuthorized: false,
    publicationAuthorized: false, certified: false
  };
  return Object.freeze({ ...plan, planHash: crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex') });
}

module.exports = { createCompositeC5OperationPlan };
