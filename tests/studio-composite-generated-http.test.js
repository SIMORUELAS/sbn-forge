'use strict';
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const runner = path.join(__dirname, 'support', 'studio-composite-generated-fastify-runner.cjs');
function run(...args) {
  return JSON.parse(execFileSync(process.execPath, [runner, ...args], {
    encoding: 'utf8', timeout: 30000
  }).trim());
}

test('generated composite APIs deny anonymous and unauthorized operations', () => {
  expect(run()).toEqual({ resources: 2, generatedFiles: 14, operations: 10,
    missingJwtRejected: 10, unauthorizedRejected: 10, queries: 0 });
}, 40000);

test('generated composite APIs parameterize authorized CRUD and sanitize conflicts', () => {
  expect(run('--authorized')).toEqual({ authorized: 10, conflicts: 3, deniedQueries: 0, queries: 13 });
}, 40000);

test('generated composite APIs scope inaccessible records to authenticated organization', () => {
  expect(run('--tenant-boundary')).toEqual({ rejected: 6, deniedQueries: 0, queries: 8 });
}, 40000);
