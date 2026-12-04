'use strict';

const crypto = require('node:crypto');
const { validateWindowsDirectory } = require('./composite-pg-local-environment-review');
const { createCompositeInitializationContract } = require('./composite-pg-initialization-contract');

const names = Object.freeze(['postgres.exe', 'initdb.exe', 'pg_ctl.exe',
  'pg_controldata.exe', 'psql.exe', 'pg_isready.exe']);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

// A caller-supplied reference is not an independent trust anchor.
function reviewCompositeBinaryReference({ inventory, reference } = {}) {
  if (!inventory || !reference || !Array.isArray(inventory.binaries) ||
      !Array.isArray(reference.binaries) || !digest(reference.packageSha256) ||
      typeof reference.release !== 'string' || !/^15\.\d+$/.test(reference.release)) {
    throw new Error('COMPOSITE_BINARY_REFERENCE_INVALID');
  }
  const directory = validateWindowsDirectory(inventory.binDirectory);
  if (directory.toLowerCase() !== validateWindowsDirectory(reference.binDirectory).toLowerCase()) {
    throw new Error('COMPOSITE_BINARY_DIRECTORY_MISMATCH');
  }
  for (const entries of [inventory.binaries, reference.binaries]) {
    if (entries.length !== names.length || names.some(name =>
      entries.filter(entry => entry && entry.name === name && digest(entry.sha256) &&
        Number.isSafeInteger(entry.bytes) && entry.bytes > 0).length !== 1)) {
      throw new Error('COMPOSITE_BINARY_REFERENCE_INVALID');
    }
  }
  const binaries = names.map(name => {
    const observed = inventory.binaries.find(entry => entry.name === name);
    const expected = reference.binaries.find(entry => entry.name === name);
    if (observed.sha256 !== expected.sha256 || observed.bytes !== expected.bytes) {
      throw new Error('COMPOSITE_BINARY_REFERENCE_MISMATCH');
    }
    return Object.freeze({ name, sha256: observed.sha256, bytes: observed.bytes });
  });
  const report = {
    kind: 'studio.composite.pg.binary-reference-review', version: 1,
    binDirectory: directory, release: reference.release, packageSha256: reference.packageSha256,
    binaries: Object.freeze(binaries), referenceMatched: true,
    initializationContractHash: createCompositeInitializationContract().contractHash,
    independentTrustAnchorVerified: false, packageAuthenticityVerified: false,
    binaryAuthenticityVerified: false, patchLevelVerified: false,
    clusterInitializationAuthorized: false, provisioningAuthorized: false,
    fixtureExecutionAuthorized: false, installationAuthorized: false, publicationAuthorized: false,
    certified: false
  };
  return Object.freeze({ ...report, reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}
module.exports = { reviewCompositeBinaryReference };
