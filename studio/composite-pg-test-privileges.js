'use strict';

// Read-only gate; use the same client after assertCompositeTestSession.
// The independently provisioned product_hub schema is the only writable schema.
async function assertCompositeTestPrivileges(client) {
  const result = await client.query(`
    SELECT
      NOT has_database_privilege(current_user, current_database(), 'CREATE') AS no_database_create,
      NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_namespace n
        WHERE n.nspname <> 'product_hub'
          AND has_schema_privilege(current_user, n.oid, 'CREATE')
      ) AS no_external_schema_create,
      EXISTS (
        SELECT 1 FROM pg_catalog.pg_namespace n
        WHERE n.nspname = 'product_hub'
          AND has_schema_privilege(current_user, n.oid, 'USAGE')
          AND has_schema_privilege(current_user, n.oid, 'CREATE')
      ) AS test_schema_ready,
      EXISTS (
        SELECT 1 FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname = 'sbn_forge_composite_test_authorization'
          AND c.relkind = 'r'
          AND c.relowner <> (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user)
          AND has_table_privilege(current_user, c.oid, 'SELECT')
          AND NOT has_table_privilege(current_user, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
          AND NOT has_any_column_privilege(current_user, c.oid, 'INSERT,UPDATE,REFERENCES')
      ) AS marker_read_only,
      NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname <> 'product_hub'
          AND c.relkind IN ('r','p','v','m','f')
          AND (has_table_privilege(current_user, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
            OR has_any_column_privilege(current_user, c.oid, 'INSERT,UPDATE,REFERENCES')
            OR c.relowner = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user))
      ) AS no_external_table_write,
      NOT has_database_privilege(current_user, current_database(), 'TEMP') AS no_temporary_objects,
      NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'S' AND n.nspname <> 'product_hub'
          AND (has_sequence_privilege(current_user, c.oid, 'USAGE,UPDATE')
            OR c.relowner = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user))
      ) AS no_external_sequence_write,
      NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog','information_schema')
          AND has_schema_privilege(current_user, n.oid, 'USAGE')
          AND has_function_privilege(current_user, p.oid, 'EXECUTE')
      ) AS no_custom_privileged_functions
  `);
  const keys = ['no_database_create', 'no_external_schema_create', 'test_schema_ready',
    'marker_read_only', 'no_external_table_write', 'no_temporary_objects',
    'no_external_sequence_write', 'no_custom_privileged_functions'];
  if (result.rows?.length !== 1 || keys.some(key => result.rows[0][key] !== true)) {
    throw new Error('COMPOSITE_TEST_PRIVILEGES_DENIED');
  }
  return Object.freeze({ privilegesVerified: true, schema: 'product_hub',
    installationAuthorized: false, publicationAuthorized: false });
}
module.exports = { assertCompositeTestPrivileges };
