-- Run only inside the authorized laboratory, using an independently approved DBA.
\set ON_ERROR_STOP on
-- Required psql variable, supplied from the independently approved instance evidence.
SELECT (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) =
  :'forge_system_identifier' AS forge_instance_matches \gset
\if :forge_instance_matches
\else
\echo 'Forge instance identifier mismatch'
SELECT 1 / 0;
\endif
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'sbn_forge_composite_test'
     OR session_user <> current_user
     OR NOT EXISTS (
       SELECT 1 FROM pg_database WHERE datname = current_database()
       AND pg_get_userbyid(datdba) = 'sbn_forge_owner'
     ) THEN
    RAISE EXCEPTION 'Unexpected schema target';
  END IF;
END $$;
REVOKE ALL PRIVILEGES ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA product_hub AUTHORIZATION sbn_forge_owner;
REVOKE ALL PRIVILEGES ON SCHEMA product_hub FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE sbn_forge_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- PostgreSQL 16 may grant EXECUTE on control functions to PUBLIC by default.
-- Revoke only per-database ACLs in this laboratory.
DO $$
DECLARE
  routine regprocedure;
BEGIN
  FOR routine IN
    SELECT p.oid::regprocedure FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'pg_catalog' AND p.proname IN (
      'pg_control_system', 'pg_control_checkpoint', 'pg_control_recovery', 'pg_control_init',
      'pg_read_file', 'pg_read_binary_file', 'pg_ls_dir', 'pg_stat_file',
      'pg_reload_conf', 'pg_promote', 'pg_terminate_backend', 'pg_log_backend_memory_contexts'
    )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', routine);
  END LOOP;
END $$;

GRANT CONNECT ON DATABASE sbn_forge_composite_test TO sbn_forge_admin, sbn_forge_composite_runner;
GRANT USAGE ON SCHEMA product_hub TO sbn_forge_admin, sbn_forge_composite_runner;
ALTER ROLE sbn_forge_composite_runner IN DATABASE sbn_forge_composite_test SET statement_timeout = '15s';
ALTER ROLE sbn_forge_composite_runner IN DATABASE sbn_forge_composite_test SET lock_timeout = '3s';
ALTER ROLE sbn_forge_composite_runner IN DATABASE sbn_forge_composite_test SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE sbn_forge_composite_runner IN DATABASE sbn_forge_composite_test SET work_mem = '4MB';
COMMIT;
-- No LOGIN, password, administrative function grant, or runner schema CREATE.
