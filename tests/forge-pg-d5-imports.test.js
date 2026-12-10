'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { readPeImports, inventoryPeDependencies } = require('../scripts/forge-pg-d5-imports');

function fixture(normal, delayed) {
  const bytes = Buffer.alloc(0x600);
  const pe = 0x80;
  const optional = pe + 24;
  const section = optional + 240;
  bytes.writeUInt16LE(0x5a4d, 0);
  bytes.writeUInt32LE(pe, 60);
  bytes.writeUInt32LE(0x4550, pe);
  bytes.writeUInt16LE(0x8664, pe + 4);
  bytes.writeUInt16LE(1, pe + 6);
  bytes.writeUInt16LE(240, pe + 20);
  bytes.writeUInt16LE(0x20b, optional);
  bytes.writeUInt32LE(16, optional + 108);
  bytes.writeUInt32LE(0x1000, section + 12);
  bytes.writeUInt32LE(0x400, section + 16);
  bytes.writeUInt32LE(0x200, section + 20);
  if (normal) {
    bytes.writeUInt32LE(0x1000, optional + 120);
    bytes.writeUInt32LE(40, optional + 124);
    bytes.writeUInt32LE(0x1100, 0x20c);
    bytes.write(normal, 0x300);
  }
  if (delayed) {
    bytes.writeUInt32LE(0x1040, optional + 112 + 13 * 8);
    bytes.writeUInt32LE(64, optional + 116 + 13 * 8);
    bytes.writeUInt32LE(1, 0x240);
    bytes.writeUInt32LE(0x1180, 0x244);
    bytes.write(delayed, 0x380);
  }
  return bytes;
}

test('reports direct and delay imports without loading binaries', () => {
  expect(readPeImports(fixture('LOCAL.DLL', 'System.dll'))).toEqual({
    imports: ['local.dll'], delayImports: ['system.dll']
  });
  expect(readPeImports(fixture())).toEqual({ imports: [], delayImports: [] });
});

test.each([
  ['non-AMD64 file', bytes => bytes.writeUInt16LE(0x14c, 0x84)],
  ['out-of-range name', bytes => bytes.writeUInt32LE(0xffffffff, 0x20c)],
  ['unterminated descriptor table', bytes => bytes.writeUInt32LE(1, 0x214)],
  ['legacy delay VA', bytes => bytes.writeUInt32LE(0, 0x240)]
])('rejects %s', (_description, mutate) => {
  const bytes = fixture('local.dll', 'system.dll');
  mutate(bytes);
  expect(() => readPeImports(bytes)).toThrow('Invalid AMD64 PE import data');
});

test('rejects a path-qualified DLL import', () => {
  expect(() => readPeImports(fixture('other\\local.dll'))).toThrow('Invalid AMD64 PE import data');
});

test('reports transitive bundled and external imports and binds the inspected bytes to D2', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-d5-pe-'));
  try {
    const files = [
      ['postgres.exe', fixture('local.dll')],
      ['local.dll', fixture('leaf.dll', 'system.dll')],
      ['leaf.dll', fixture('other.dll')]
    ].map(([name, bytes]) => {
      fs.writeFileSync(path.join(directory, name), bytes);
      return { name, machine: 'AMD64', bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
    });
    const inventory = { files };
    expect(inventoryPeDependencies(directory, inventory)).toMatchObject({
      externalImports: ['other.dll', 'system.dll'], runtimeResolutionVerified: false
    });
    const altered = path.join(directory, 'leaf.dll');
    fs.writeFileSync(altered, fixture('elsex.dll'));
    expect(() => inventoryPeDependencies(directory, inventory)).toThrow('Binary changed after inventory: leaf.dll');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
