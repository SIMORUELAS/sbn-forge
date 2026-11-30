'use strict';

const DATABASE = 'sbn_forge_composite_test';
const ROLE = 'sbn_forge_composite_runner';

function requireCompositeTestTarget({ databaseUrl, expectedDatabase, approval } = {}) {
  let url;
  try { url = new URL(databaseUrl); }
  catch { throw new Error('COMPOSITE_TEST_URL_INVALID'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.pathname !== '/' + DATABASE || expectedDatabase !== DATABASE ||
      url.username !== ROLE || !url.password || url.search || url.hash ||
      approval !== '1') {
    throw new Error('COMPOSITE_TEST_TARGET_DENIED');
  }
  return Object.freeze({ host: url.hostname === '[::1]' ? '::1' : url.hostname,
    port: Number(url.port || 5432), database: DATABASE, user: ROLE,
    password: decodeURIComponent(url.password), ssl: false,
    connectionTimeoutMillis: 5000, statement_timeout: 10000 });
}

// Must run on the same checked-out client as subsequent test operations.
// The marker must be provisioned independently, never by this harness.
async function assertCompositeTestSession(client) {
  const result = await client.query(`
    SELECT current_database() AS database_name, current_user AS role_name,
           session_user AS session_role,
           NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR
                r.rolreplication OR r.rolbypassrls) AS restricted_role,
           NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m
                       WHERE m.member = r.oid) AS no_role_memberships,
           NOT EXISTS (SELECT 1 FROM pg_catalog.pg_database d
                       WHERE d.datname = current_database() AND d.datdba = r.oid) AS not_database_owner,
           EXISTS (
             SELECT 1 FROM public.sbn_forge_composite_test_authorization
             WHERE database_name = current_database()
               AND purpose = 'composite-api-integration' AND enabled = true
           ) AS authorized
    FROM pg_catalog.pg_roles r WHERE r.rolname = current_user
  `);
  const row = result.rows?.[0];
  if (result.rows?.length !== 1 || row.database_name !== DATABASE ||
      row.role_name !== ROLE || row.session_role !== ROLE ||
      row.restricted_role !== true || row.no_role_memberships !== true ||
      row.not_database_owner !== true || row.authorized !== true) {
    throw new Error('COMPOSITE_TEST_SESSION_DENIED');
  }
  return Object.freeze({ database: DATABASE, role: ROLE,
    sessionVerified: true, installationAuthorized: false, publicationAuthorized: false });
}
module.exports = { requireCompositeTestTarget, assertCompositeTestSession };
