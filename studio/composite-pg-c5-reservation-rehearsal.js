'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Private synthetic workspace only. No caller-controlled filesystem paths.
async function rehearseCompositeC5Reservations({ authorizationIds, concurrent = true } = {}) {
  if (!Array.isArray(authorizationIds) || authorizationIds.length !== 2 ||
      authorizationIds.some(id => typeof id !== 'string' || !UUID.test(id)) ||
      typeof concurrent !== 'boolean') {
    throw new Error('COMPOSITE_C5_REHEARSAL_INVALID');
  }
  const ids = [...authorizationIds];
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sbn-forge-c5-rehearsal-'));
  const lock = path.join(directory, 'c5-cluster-55439.lock');
  async function writeExclusive(filename, payload) {
    const handle = await fs.open(filename, 'wx', 0o600);
    try {
      await handle.writeFile(JSON.stringify(payload), 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
  async function attempt(id) {
    try {
      await writeExclusive(lock, { synthetic: true, id });
    } catch (error) {
      if (error.code === 'EEXIST') {
        return 'RESOURCE_BUSY';
      }
      throw error;
    }
    try {
      try {
        await writeExclusive(path.join(directory, 'c5-' + id + '.json'), { synthetic: true, id });
      } catch (error) {
        if (error.code === 'EEXIST') {
          return 'ALREADY_CONSUMED';
        }
        throw error;
      }
      return 'SYNTHETIC_RESERVED';
    } finally {
      await fs.unlink(lock);
    }
  }
  try {
    let outcomes;
    if (concurrent) {
      const settled = await Promise.allSettled(ids.map(attempt));
      const failure = settled.find(result => result.status === 'rejected');
      if (failure) {
        throw failure.reason;
      }
      outcomes = settled.map(result => result.value);
    } else {
      outcomes = [await attempt(ids[0]), await attempt(ids[1])];
    }
    const records = (await fs.readdir(directory)).filter(name => name.endsWith('.json')).sort();
    const report = {
      kind: 'studio.composite.pg.c5-reservation-rehearsal', version: 1,
      synthetic: true, concurrent, outcomes: Object.freeze(outcomes),
      recordCount: records.length,
      recordHashes: Object.freeze(await Promise.all(records.map(async name =>
        crypto.createHash('sha256').update(await fs.readFile(path.join(directory, name))).digest('hex')))),
      protectedLedgerVerified: false, replayProtectionVerified: false,
      executable: false, clusterInitializationAuthorized: false, startupAuthorized: false,
      provisioningAuthorized: false, fixtureExecutionAuthorized: false,
      installationAuthorized: false, publicationAuthorized: false, certified: false
    };
    return Object.freeze(report);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

module.exports = { rehearseCompositeC5Reservations };
