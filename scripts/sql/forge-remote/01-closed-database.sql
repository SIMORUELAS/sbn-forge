-- Manual DBA review only. Begin on postgres after independent instance/admission checks.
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
  IF current_database() <> 'postgres'
     OR session_user <> current_user
     OR current_setting('server_version_num')::integer / 10000 NOT IN (15, 16)
     OR pg_is_in_recovery()
     OR EXISTS (SELECT 1 FROM pg_database WHERE datname = 'sbn_forge_composite_test')
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN
           ('sbn_forge_owner', 'sbn_forge_admin', 'sbn_forge_composite_runner')) THEN
    RAISE EXCEPTION 'Unsafe preparation state';
  END IF;
END $$;

CREATE ROLE sbn_forge_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD NULL;
CREATE ROLE sbn_forge_admin NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD NULL CONNECTION LIMIT 2;
CREATE ROLE sbn_forge_composite_runner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD NULL CONNECTION LIMIT 3;
COMMIT;

-- PostgreSQL requires this statement outside a transaction.
CREATE DATABASE sbn_forge_composite_test OWNER sbn_forge_owner TEMPLATE template0 ALLOW_CONNECTIONS false;
BEGIN;
REVOKE ALL PRIVILEGES ON DATABASE sbn_forge_composite_test FROM PUBLIC;
COMMIT;

SELECT datname, datallowconn, pg_get_userbyid(datdba) AS owner,
  EXISTS (SELECT 1 FROM aclexplode(COALESCE(datacl, acldefault('d', datdba))) a WHERE a.grantee = 0) AS public_acl
FROM pg_database WHERE datname = 'sbn_forge_composite_test';
