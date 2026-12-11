'use strict';

const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { networkInterfaces } = require('node:os');
const { Socket } = require('node:net');
const { randomBytes, generateKeyPairSync, createHash, sign } = require('node:crypto');
const { Client } = require('pg');
const { createRemoteLabProfile, inspectRemoteSession, sessionSql } = require('../studio/composite-pg-remote-lab');

const database = 'sbn_forge_composite_test';
const user = 'sbn_forge_composite_runner';
const evidence = { status: 'failed', connections: [], privileges: null, hba: null };

async function withClient(options, callback) {
  const client = new Client({ connectionTimeoutMillis: 4000, ...options });
  try {
    await client.connect();
    return await callback(client);
  } finally {
    await client.end();
  }
}

class LoopbackSocket extends Socket {
  constructor(source) {
    super();
    this.source = source;
  }

  connect(port, _host) {
    return super.connect({ port, host: '127.0.0.1', localAddress: this.source });
  }
}

async function connection(name, options, expected, callback = async () => {}) {
  let error;
  await withClient(options, callback).catch(failure => { error = failure; });
  const matched = expected ? error?.code === expected : !error;
  evidence.connections.push({ name, expected: expected ?? 'accepted', actual: error?.code ?? (error ? 'error' : 'accepted'), matched });
  // Keep database errors free of connection material or fixture passwords.
  if (!matched) {
    assert.fail('Unexpected connection outcome: ' + name + ' (' + (error?.code ?? error?.name ?? 'accepted') + ')');
  }
}

async function certify() {
  assert.equal(readFileSync('/proc/1/comm', 'utf8').trim(), 'postgres');
  assert(Object.values(networkInterfaces()).flat().every(address => address.internal));
  assert.match(process.env.FORGE_DISPOSABLE_IDENTIFIER ?? '', /^\d+$/);
  // The harness starts this container with --network none and no published ports.
  const socket = '/var/run/postgresql';
  const ca = readFileSync(process.env.PGDATA + '/ca.crt', 'utf8');
  const otherCa = readFileSync(process.env.PGDATA + '/other.crt', 'utf8');
  const password = randomBytes(24).toString('hex');
  const portalPassword = randomBytes(24).toString('hex');
  await withClient({ host: socket, user: 'postgres', database }, async admin => {
    const { rows: [server] } = await admin.query(`SELECT system_identifier::text,
      current_setting('server_version_num')::integer AS version FROM pg_control_system()`);
    assert.equal(Math.floor(server.version / 10000), 16);
    assert.equal(server.system_identifier, process.env.FORGE_DISPOSABLE_IDENTIFIER);
    const hba = await admin.query('SELECT rule_number, file_name, line_number, type, auth_method, error IS NOT NULL AS parse_error FROM pg_hba_file_rules ORDER BY rule_number');
    assert(hba.rows.every(row => row.parse_error === false));
    assert(hba.rows[0].file_name.endsWith('/forge.conf'));
    assert.equal(hba.rows[0].auth_method, 'scram-sha-256');
    assert(hba.rows.slice(1, 7).every(row => row.auth_method === 'reject'));
    evidence.hba = { parsedRules: hba.rows, diskDiffersFromLoaded: false };
    evidence.server = server;

    const before = await admin.query(`SELECT rolname, rolcanlogin, rolpassword IS NULL AS password_absent,
      rolinherit, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls,
      EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid OR m.roleid = r.oid) AS member
      FROM pg_authid r WHERE rolname IN ('sbn_forge_owner','sbn_forge_admin','sbn_forge_composite_runner') ORDER BY rolname`);
    assert.equal(before.rows.length, 3);
    for (const row of before.rows) {
      assert(row.password_absent && !row.rolcanlogin && !row.rolinherit && !row.rolsuper &&
        !row.rolcreaterole && !row.rolcreatedb && !row.rolreplication && !row.rolbypassrls && !row.member);
    }
    await admin.query(`CREATE TABLE product_hub.fixture (value integer);
      ALTER TABLE product_hub.fixture OWNER TO sbn_forge_owner;
      CREATE SEQUENCE product_hub.seq; ALTER SEQUENCE product_hub.seq OWNER TO sbn_forge_owner;
      SET ROLE sbn_forge_owner;
      CREATE FUNCTION product_hub.fixture_function() RETURNS integer LANGUAGE sql AS 'SELECT 1';
      RESET ROLE;`);
    const { rows: [privileges] } = await admin.query(`SELECT
      has_database_privilege($1,current_database(),'CONNECT') AS connect,
      has_database_privilege($1,current_database(),'CREATE,TEMPORARY') AS db_write,
      has_database_privilege($1,current_database(),'CONNECT WITH GRANT OPTION, CREATE WITH GRANT OPTION, TEMPORARY WITH GRANT OPTION') AS db_grant,
      has_schema_privilege($1,'product_hub','USAGE') AS schema_usage,
      has_schema_privilege($1,'product_hub','CREATE, USAGE WITH GRANT OPTION, CREATE WITH GRANT OPTION') AS schema_write_or_grant,
      has_table_privilege($1,'product_hub.fixture','SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') AS table_access,
      has_column_privilege($1,'product_hub.fixture','value','SELECT, INSERT, UPDATE, REFERENCES') AS column_access,
      has_sequence_privilege($1,'product_hub.seq','USAGE, SELECT, UPDATE') AS sequence_access,
      has_table_privilege($1,'product_hub.fixture','SELECT WITH GRANT OPTION, INSERT WITH GRANT OPTION, DELETE WITH GRANT OPTION') AS table_grant,
      has_column_privilege($1,'product_hub.fixture','value','SELECT WITH GRANT OPTION, INSERT WITH GRANT OPTION, UPDATE WITH GRANT OPTION') AS column_grant,
      has_sequence_privilege($1,'product_hub.seq','USAGE WITH GRANT OPTION, SELECT WITH GRANT OPTION, UPDATE WITH GRANT OPTION') AS sequence_grant,
      has_function_privilege($1,'product_hub.fixture_function()','EXECUTE, EXECUTE WITH GRANT OPTION') AS fixture_function_execute,
      has_function_privilege($1,'pg_catalog.pg_control_system()','EXECUTE') AS control_execute`, [user]);
    assert.deepEqual(Object.entries(privileges).filter(([, allowed]) => allowed).map(([name]) => name), ['connect', 'schema_usage']);
    // Prove list semantics with a later-listed grant option rather than only an all-false list.
    await admin.query('BEGIN');
    try {
      await admin.query('GRANT TEMPORARY ON DATABASE sbn_forge_composite_test TO sbn_forge_composite_runner WITH GRANT OPTION');
      const { rows: [grant] } = await admin.query(`SELECT has_database_privilege($1,current_database(),
        'CONNECT WITH GRANT OPTION, CREATE WITH GRANT OPTION, TEMPORARY WITH GRANT OPTION') AS found`, [user]);
      assert.equal(grant.found, true);
    } finally { await admin.query('ROLLBACK'); }
    evidence.privileges = { beforeActivation: before.rows, effective: privileges, grantOptionControl: true };

    await admin.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    try {
      await admin.query('GRANT CREATE ON SCHEMA product_hub TO sbn_forge_composite_runner');
      await admin.query('SET LOCAL ROLE sbn_forge_composite_runner');
      await admin.query('CREATE TABLE product_hub.rollback_fixture (id integer)');
      await admin.query('INSERT INTO product_hub.rollback_fixture VALUES (1)');
    } finally { await admin.query('ROLLBACK'); }
    const { rows: [rollback] } = await admin.query(`SELECT to_regclass('product_hub.rollback_fixture') IS NULL AS gone,
      NOT has_schema_privilege($1,'product_hub','CREATE') AS create_revoked`, [user]);
    assert.deepEqual(rollback, { gone: true, create_revoked: true });
    evidence.rollback = rollback;

    // Exact known roles and hex-only ephemeral values. Never print the SQL or the verifiers.
    await admin.query(`ALTER ROLE sbn_forge_composite_runner LOGIN PASSWORD '${password}';
      ALTER ROLE portal_fixture_user LOGIN PASSWORD '${portalPassword}';`);
    const scram = await admin.query("SELECT rolpassword LIKE 'SCRAM-SHA-256$%' AS scram FROM pg_authid WHERE rolname = $1", [user]);
    assert.equal(scram.rows[0].scram, true);
    evidence.scramVerifierFormat = true;
    const profileInput = { mode: 'shared-remote', database, user, host: '127.0.0.1', address: '127.0.0.1',
      port: 5432, systemIdentifier: server.system_identifier, serverVersion: server.version };
    const profile = createRemoteLabProfile(profileInput, ca);
    const opts = { ...profile.connection, password };
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const administrativeTrust = { publicKey: publicKey.export({ format: 'pem', type: 'spki' }),
      fingerprint: createHash('sha256').update(publicKey.export({ format: 'der', type: 'spki' })).digest('hex') };
    const config = { profile, administrativeTrust };
    await connection('TLS and SCRAM from approved IP', opts, null, async runner => {
      const { rows: [row] } = await runner.query(sessionSql);
      const { rows: [observed] } = await admin.query(`SELECT a.datname, a.usename,
        extract(epoch FROM a.backend_start)::text AS start, s.version
        FROM pg_stat_activity a JOIN pg_stat_ssl s USING(pid) WHERE a.pid = $1 AND s.ssl`, [row.backend_pid]);
      const payload = { purpose: 'forge-remote-administrative-observation-v1', profileHash: profile.profileHash,
        systemIdentifier: server.system_identifier, serverVersion: server.version, address: '127.0.0.1', port: 5432,
        inRecovery: false, observedAt: Date.now(), backendPid: row.backend_pid, backendStart: observed.start,
        database: observed.datname, sessionUser: observed.usename, tlsVersion: observed.version };
      const signature = input => sign(null, Buffer.from(JSON.stringify(input)), privateKey).toString('base64');
      const signed = { evidence: payload, signature: signature(payload) };
      evidence.session = await inspectRemoteSession(config, runner, signed);
      const expired = { ...payload, observedAt: Date.now() - 61000 };
      await assert.rejects(inspectRemoteSession(config, runner, { evidence: expired, signature: signature(expired) }), /EVIDENCE_INVALID/);
      await assert.rejects(inspectRemoteSession(config, runner, { ...signed, evidence: { ...payload, backendPid: row.backend_pid + 1 } }), /SIGNATURE_INVALID/);
      await withClient(opts, other => assert.rejects(inspectRemoteSession(config, other, signed), /SESSION_MISMATCH/));
      await assert.rejects(runner.query('SELECT * FROM pg_control_system()'), { code: '42501' });
      await assert.rejects(runner.query('CREATE TABLE product_hub.forbidden (id int)'), { code: '42501' });
      await assert.rejects(runner.query('SELECT * FROM product_hub.fixture'), { code: '42501' });
      await assert.rejects(runner.query('SELECT product_hub.fixture_function()'), { code: '42501' });
      await assert.rejects(runner.query("SELECT nextval('product_hub.seq')"), { code: '42501' });
      evidence.deniedOperations = ['administrative-identity', 'schema-create', 'table-read', 'default-function-execute', 'sequence-use'];
    });
    await connection('wrong password', { ...opts, password: randomBytes(24).toString('hex') }, '28P01');
    await connection('without TLS', { ...opts, ssl: false }, '28000');
    await connection('outside approved CIDR', { ...opts, stream: new LoopbackSocket('127.0.0.2') }, '28000');
    await connection('FORGE to portal fixture', { ...opts, database: 'portal_fixture' }, '28000');
    await connection('FORGE to postgres', { ...opts, database: 'postgres' }, '28000');
    await connection('FORGE physical replication', { ...opts, replication: 'true' }, '28000');
    await connection('FORGE database replication', { ...opts, replication: 'database' }, '42501');
    await connection('owner NOLOGIN', { ...opts, user: 'sbn_forge_owner' }, '28000');
    const portal = { ...opts, database: 'portal_fixture', user: 'portal_fixture_user', password: portalPassword };
    await connection('legitimate portal fixture user', portal, null, async client => {
      assert.equal((await client.query('SELECT current_database() AS db')).rows[0].db, 'portal_fixture');
    });
    const dns = createRemoteLabProfile({ ...profileInput, host: 'forge-fixture.invalid' }, ca);
    await connection('matching DNS SAN', { ...dns.connection, password, stream: new LoopbackSocket('127.0.0.1') }, null);
    const wrong = createRemoteLabProfile({ ...profileInput, host: 'wrong.invalid' }, ca);
    await connection('wrong DNS SAN', { ...wrong.connection, password, stream: new LoopbackSocket('127.0.0.1') }, 'ERR_TLS_CERT_ALTNAME_INVALID');
    const untrusted = createRemoteLabProfile(profileInput, otherCa);
    await connection('untrusted CA', { ...untrusted.connection, password }, 'UNABLE_TO_VERIFY_LEAF_SIGNATURE');

    const hbaFile = process.env.PGDATA + '/pg_hba.conf';
    const original = readFileSync(hbaFile, 'utf8');
    try {
      writeFileSync(hbaFile, 'host all all 127.0.0.1/32 scram-sha-256\n' + original);
      const draft = await admin.query('SELECT file_name, auth_method FROM pg_hba_file_rules ORDER BY rule_number LIMIT 1');
      assert(draft.rows[0].file_name.endsWith('/pg_hba.conf'));
      await connection('draft broad HBA is not active', { ...opts, database: 'portal_fixture' }, '28000');
      evidence.hba.diskDiffersFromLoaded = true;
    } finally { writeFileSync(hbaFile, original); }
  });
  evidence.status = 'passed';
}

certify().catch(error => {
  evidence.failure = { message: error.message, code: error.code };
  process.exitCode = 1;
}).finally(() => process.stdout.write(JSON.stringify(evidence, null, 2) + '\n'));
