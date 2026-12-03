'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const { reviewCompositeLocalEnvironment, validateWindowsDirectory } = require('../studio/composite-pg-local-environment-review');

test.each([5432, 0, 65536, '55439'])('rejects invalid port %p', async port => {
  await expect(reviewCompositeLocalEnvironment({
    binDirectory: 'C:\\forge\\bin', dataDirectory: 'C:\\forge\\data', port
  })).rejects.toThrow('COMPOSITE_LOCAL_ENVIRONMENT_INVALID');
});

test.each([
  'C:\\forge\\..\\data', 'C:\\forge\\data.', 'C:\\forge\\data ',
  'C:\\forge\\data:stream', 'C:\\forge\\NUL.txt', 'C:\\forge\\COM1',
  'C:\\forge\\\\data', 'C:/forge/data', '\\\\server\\share'
])('rejects ambiguous Windows path %p', value => {
  expect(() => validateWindowsDirectory(value)).toThrow('COMPOSITE_LOCAL_PATH_INVALID');
});

test('accepts ordinary absolute Windows path', () => {
  expect(validateWindowsDirectory('C:\\Program Files\\PostgreSQL\\15\\bin'))
    .toBe('C:\\Program Files\\PostgreSQL\\15\\bin');
});

const windowsDescribe = process.platform === 'win32' ? describe : describe.skip;
windowsDescribe('Windows local environment inventory', () => {
  let root;
  let options;
  let server;
  const names = ['postgres.exe', 'initdb.exe', 'pg_ctl.exe', 'pg_controldata.exe', 'psql.exe', 'pg_isready.exe'];

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-pg-inventory-'));
    const binDirectory = path.join(root, 'bin');
    await fs.mkdir(binDirectory);
    for (const name of names) {
      await fs.writeFile(path.join(binDirectory, name), name);
    }
    server = net.createServer();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    options = { binDirectory, dataDirectory: path.join(root, 'data'), port: server.address().port };
  });

  async function releasePort() {
    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close(error => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
    }
  }

  afterEach(async () => {
    await releasePort();
    await fs.rm(root, { recursive: true, force: true });
  });

  test('rejects occupied port', async () => {
    await expect(reviewCompositeLocalEnvironment(options)).rejects.toMatchObject({ code: 'EADDRINUSE' });
  });

  test('rejects existing data directory', async () => {
    await fs.mkdir(options.dataDirectory);
    await expect(reviewCompositeLocalEnvironment(options)).rejects.toThrow('COMPOSITE_LOCAL_DATA_DIRECTORY_EXISTS');
  });

  test('rejects overlapping directories', async () => {
    await expect(reviewCompositeLocalEnvironment({ ...options, dataDirectory: path.join(options.binDirectory, 'data') }))
      .rejects.toThrow('COMPOSITE_LOCAL_DIRECTORY_OVERLAP');
  });

  test('rejects missing binary', async () => {
    await fs.unlink(path.join(options.binDirectory, names[0]));
    await expect(reviewCompositeLocalEnvironment(options)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  test('inventories files without executing them or creating data directory', async () => {
    await releasePort();
    const report = await reviewCompositeLocalEnvironment(options);
    expect(report.version).toBe(2);
    expect(report.binDirectory).toBe(await fs.realpath(options.binDirectory));
    expect(report.dataDirectory).toBe(path.join(await fs.realpath(root), 'data'));
    const { reviewHash, ...payload } = report;
    expect(reviewHash).toBe(crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'));
    expect(report.binaries).toHaveLength(6);
    expect(report.binaries[0].sha256).toBe(crypto.createHash('sha256').update(names[0]).digest('hex'));
    expect(report.portReserved).toBe(false);
    expect(report.binaryAuthenticityVerified).toBe(false);
    expect(report.clusterInitializationAuthorized).toBe(false);
    await expect(fs.lstat(options.dataDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
