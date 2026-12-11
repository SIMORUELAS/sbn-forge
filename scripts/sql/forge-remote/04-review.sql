-- Read-only DBA evidence, on the laboratory only. Never export password verifiers.
\set ON_ERROR_STOP on
-- Required psql variable, supplied from the independently approved instance evidence.
SELECT (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) =
  :'forge_system_identifier' AS forge_instance_matches \gset
\if :forge_instance_matches
\else
\echo 'Forge instance identifier mismatch'
SELECT 1 / 0;
\endif
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
DO $$
BEGIN
  IF current_database() <> 'sbn_forge_composite_test' THEN
    RAISE EXCEPTION 'Unexpected review target';
  END IF;
END $$;

SELECT r.rolname, r.rolcanlogin, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication,
  r.rolbypassrls, r.rolinherit, r.rolconnlimit, r.rolpassword IS NULL AS password_absent,
  EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid OR m.roleid = r.oid) AS has_membership
FROM pg_authid r
WHERE r.rolname IN ('sbn_forge_owner', 'sbn_forge_admin', 'sbn_forge_composite_runner')
ORDER BY r.rolname;

-- Outside-database CONNECT may come from PUBLIC. Evaluate and enforce HBA separately.
SELECT d.datname, has_database_privilege(r.oid, d.oid, 'CONNECT') AS sql_connect,
  has_database_privilege(r.oid, d.oid, 'CREATE') AS sql_create,
  has_database_privilege(r.oid, d.oid, 'TEMPORARY') AS sql_temporary,
  has_database_privilege(r.oid, d.oid, 'CONNECT WITH GRANT OPTION, CREATE WITH GRANT OPTION, TEMPORARY WITH GRANT OPTION') AS grantable
FROM pg_database d CROSS JOIN pg_roles r
WHERE r.rolname = 'sbn_forge_composite_runner'
ORDER BY d.datname;

SELECT n.nspname, pg_get_userbyid(n.nspowner) AS owner,
  has_schema_privilege(r.oid,n.oid,'CREATE') AS runner_create,
  has_schema_privilege(r.oid,n.oid,'USAGE WITH GRANT OPTION, CREATE WITH GRANT OPTION') AS runner_grantable
FROM pg_namespace n CROSS JOIN pg_roles r
WHERE r.rolname = 'sbn_forge_composite_runner'
ORDER BY n.nspname;

SELECT n.nspname, p.proname,
  has_function_privilege(r.oid, p.oid, 'EXECUTE') AS runner_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN pg_roles r
WHERE r.rolname = 'sbn_forge_composite_runner'
  AND ((n.nspname <> 'pg_catalog' AND p.prosecdef)
    OR (n.nspname = 'pg_catalog' AND p.proname IN (
      'pg_control_system', 'pg_control_checkpoint', 'pg_control_recovery', 'pg_control_init',
      'pg_read_file', 'pg_read_binary_file', 'pg_ls_dir', 'pg_stat_file',
      'pg_reload_conf', 'pg_promote', 'pg_terminate_backend', 'pg_log_backend_memory_contexts'
    )))
ORDER BY n.nspname, p.proname;

-- Ordered parser evidence for PG15/16. Do not include options or full error messages.
SELECT current_setting('server_version_num')::integer >= 160000 AS forge_hba_has_includes \gset
\if :forge_hba_has_includes
SELECT rule_number, file_name, line_number, type, database, user_name, address, netmask, auth_method,
  error IS NOT NULL AS parse_error
FROM pg_catalog.pg_hba_file_rules ORDER BY rule_number NULLS LAST, file_name, line_number;
\else
SELECT line_number AS rule_number, current_setting('hba_file') AS file_name, line_number, type, database,
  user_name, address, netmask, auth_method, error IS NOT NULL AS parse_error
FROM pg_catalog.pg_hba_file_rules ORDER BY line_number;
\endif
COMMIT;
