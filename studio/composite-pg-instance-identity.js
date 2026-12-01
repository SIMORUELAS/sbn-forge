'use strict';

const crypto = require('node:crypto');

function validateSystemIdentifier(value) {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,19}$/.test(value) ||
      BigInt(value) > 18446744073709551615n) {
    throw new Error('COMPOSITE_INSTANCE_IDENTIFIER_INVALID');
  }
  return value;
}

async function inspectCompositeInstanceIdentity(client, expectedIdentifier) {
  const expected = validateSystemIdentifier(expectedIdentifier);
  const result = await client.query(`
    SELECT system_identifier::text AS system_identifier
    FROM pg_catalog.pg_control_system()
  `);
  if (result.rows?.length !== 1) {
    throw new Error('COMPOSITE_INSTANCE_IDENTITY_UNAVAILABLE');
  }
  const observed = validateSystemIdentifier(result.rows[0].system_identifier);
  if (observed !== expected) {
    throw new Error('COMPOSITE_INSTANCE_IDENTITY_MISMATCH');
  }
  return Object.freeze({
    kind: 'studio.composite.pg.instance-identity',
    version: 1,
    identifierHash: crypto.createHash('sha256').update(observed).digest('hex'),
    identifierMatched: true,
    independentReferenceVerified: false,
    disposableInstanceVerified: false,
    provisioningAuthorized: false,
    fixtureExecutionAuthorized: false,
    installationAuthorized: false,
    publicationAuthorized: false
  });
}

module.exports = { validateSystemIdentifier, inspectCompositeInstanceIdentity };
