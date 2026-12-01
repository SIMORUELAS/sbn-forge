'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');

const BINARIES = Object.freeze(['postgres.exe', 'initdb.exe', 'pg_ctl.exe',
  'pg_controldata.exe', 'psql.exe', 'pg_isready.exe']);

async function reviewCompositeLocalEnvironment({ binDirectory, dataDirectory, port } = {}) {
  if (process.platform !== 'win32' || typeof binDirectory !== 'string' ||
      typeof dataDirectory !== 'string' || !/^[A-Za-z]:[\\/]/.test(binDirectory) ||
      !/^[A-Za-z]:[\\/]/.test(dataDirectory) ||
      !Number.isInteger(port) || port < 1024 || port > 65535 || port === 5432) {
    throw new Error('COMPOSITE_LOCAL_ENVIRONMENT_INVALID');
  }
  const bin = await fs.realpath(binDirectory);
  const parent = await fs.realpath(path.dirname(dataDirectory));
  const target = path.join(parent, path.basename(dataDirectory));
  if (target.toLowerCase() === bin.toLowerCase() ||
      target.toLowerCase().startsWith(bin.toLowerCase() + path.sep) ||
      bin.toLowerCase().startsWith(target.toLowerCase() + path.sep)) {
    throw new Error('COMPOSITE_LOCAL_DIRECTORY_OVERLAP');
  }
  const binaries = [];
  for (const name of BINARIES) {
    const filename = path.join(bin, name);
    const stat = await fs.lstat(filename);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error('COMPOSITE_LOCAL_BINARY_INVALID');
    }
    binaries.push({ name, bytes: stat.size,
      sha256: crypto.createHash('sha256').update(await fs.readFile(filename)).digest('hex') });
  }
  try {
    await fs.lstat(target);
    throw new Error('COMPOSITE_LOCAL_DATA_DIRECTORY_EXISTS');
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () => {
      server.close(error => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  });
  const report = {
    kind: 'studio.composite.pg.local-environment-review', version: 1,
    binaries, port, bindAddress: '127.0.0.1',
    dataDirectoryAbsentAtInspection: true,
    portAvailableAtInspection: true,
    binaryAuthenticityVerified: false,
    portReserved: false,
    directoryReserved: false,
    clusterInitializationAuthorized: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false,
    installationAuthorized: false,
    publicationAuthorized: false
  };
  return Object.freeze({ ...report,
    reviewHash: crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex') });
}

module.exports = { reviewCompositeLocalEnvironment };
