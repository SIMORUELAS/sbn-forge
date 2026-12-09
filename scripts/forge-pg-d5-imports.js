'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function readPeImports(bytes) {
  const invalid = () => { throw new Error('Invalid AMD64 PE import data'); };
  function check(offset, size) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset + size > bytes.length) {
      invalid();
    }
  }
  const u16 = offset => { check(offset, 2); return bytes.readUInt16LE(offset); };
  const u32 = offset => { check(offset, 4); return bytes.readUInt32LE(offset); };
  const pe = u32(60);
  if (u16(0) !== 0x5a4d || pe < 64 || u32(pe) !== 0x4550 || u16(pe + 4) !== 0x8664) {
    invalid();
  }
  const sectionCount = u16(pe + 6);
  const optionalSize = u16(pe + 20);
  const optional = pe + 24;
  check(optional, optionalSize + sectionCount * 40);
  if (!sectionCount || sectionCount > 96 || optionalSize < 112 || u16(optional) !== 0x20b) {
    invalid();
  }
  const directoryCount = u32(optional + 108);
  if (directoryCount > Math.floor((optionalSize - 112) / 8)) {
    invalid();
  }
  const sections = Array.from({ length: sectionCount }, (_, index) => {
    const row = optional + optionalSize + index * 40;
    const section = { rva: u32(row + 12), size: u32(row + 16), raw: u32(row + 20) };
    if (section.size) {
      check(section.raw, section.size);
    }
    return section;
  });
  function resolve(rva, size) {
    const candidates = sections.filter(s => rva >= s.rva && rva - s.rva < s.size);
    if (candidates.length !== 1 || rva - candidates[0].rva + size > candidates[0].size) {
      invalid();
    }
    const section = candidates[0];
    const offset = section.raw + rva - section.rva;
    return { offset, end: section.raw + section.size };
  }
  function imports(index, stride, nameField) {
    if (directoryCount <= index) {
      return [];
    }
    const entry = optional + 112 + index * 8;
    const rva = u32(entry);
    const size = u32(entry + 4);
    if (!rva && !size) {
      return [];
    }
    if (!rva || size < stride || size > 4096 * stride) {
      invalid();
    }
    const { offset } = resolve(rva, size);
    const names = new Set();
    for (let row = offset; row + stride <= offset + size; row += stride) {
      if (bytes.subarray(row, row + stride).every(value => value === 0)) {
        return [...names].sort();
      }
      // AMD64 delay descriptors must use RVAs. Legacy VA descriptors are unsupported.
      if (index === 13 && u32(row) !== 1) {
        invalid();
      }
      const name = resolve(u32(row + nameField), 1);
      const tail = bytes.subarray(name.offset, Math.min(name.end, name.offset + 129));
      const terminator = tail.indexOf(0);
      const dll = terminator > 0 ? tail.toString('latin1', 0, terminator) : '';
      if (!/^[a-z0-9_.-]+\.dll$/i.test(dll)) {
        invalid();
      }
      names.add(dll.toLowerCase());
    }
    invalid();
  }
  return { imports: imports(1, 20, 12), delayImports: imports(13, 32, 4) };
}

function inventoryPeDependencies(directory, inventory) {
  const bundled = new Map();
  for (const record of inventory.files) {
    if (!/^[a-z0-9_.-]+\.(exe|dll)$/i.test(record.name) || record.machine !== 'AMD64' ||
        !Number.isSafeInteger(record.bytes) || record.bytes < 64 || record.bytes > 128 * 1024 * 1024) {
      throw new Error('Unexpected binary inventory entry');
    }
    const name = record.name.toLowerCase();
    if (bundled.has(name)) {
      throw new Error('Duplicate binary inventory entry');
    }
    const file = path.join(directory, record.name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size !== record.bytes) {
      throw new Error('Binary changed after inventory: ' + name);
    }
    const bytes = fs.readFileSync(file);
    if (bytes.length !== record.bytes || crypto.createHash('sha256').update(bytes).digest('hex') !== record.sha256) {
      throw new Error('Binary changed after inventory: ' + name);
    }
    bundled.set(name, readPeImports(bytes));
  }
  // Scanning every inventoried DLL also covers dependencies of bundled DLLs loaded dynamically.
  // Windows API sets, system DLLs, forwarded exports and paths chosen at runtime require separate evidence.
  const external = new Set();
  const files = [...bundled].map(([name, { imports, delayImports }]) => {
    for (const dependency of [...imports, ...delayImports]) {
      if (!bundled.has(dependency)) {
        external.add(dependency);
      }
    }
    return { name, imports, delayImports };
  });
  return { files, externalImports: [...external].sort(), runtimeResolutionVerified: false };
}

if (require.main === module) {
  const [directory, inventoryPath] = process.argv.slice(2);
  const inventory = JSON.parse(fs.readFileSync(inventoryPath, 'utf8'));
  process.stdout.write(JSON.stringify(inventoryPeDependencies(directory, inventory)));
}

module.exports = { readPeImports, inventoryPeDependencies };
