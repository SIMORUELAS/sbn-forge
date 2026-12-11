-- Separately approved transition, only after committed ACL and HBA verification.
-- Run on postgres. Forge login roles stay disabled and have no CONNECT grant.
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
  IF current_database() <> 'postgres' OR session_user <> current_user OR NOT EXISTS (
    SELECT 1 FROM pg_database d
    WHERE d.datname = 'sbn_forge_composite_test' AND NOT d.datallowconn
      AND pg_get_userbyid(d.datdba) = 'sbn_forge_owner'
      AND NOT EXISTS (
        SELECT 1 FROM aclexplode(COALESCE(d.datacl, acldefault('d', d.datdba))) a WHERE a.grantee <> d.datdba
      )
  ) OR (SELECT count(*) FROM pg_authid r
    WHERE r.rolname IN ('sbn_forge_owner','sbn_forge_admin','sbn_forge_composite_runner')
      AND r.rolpassword IS NULL
      AND NOT (r.rolcanlogin OR r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = r.oid OR m.member = r.oid)
  ) <> 3 THEN
    RAISE EXCEPTION 'Closed database or role evidence mismatch';
  END IF;
END $$;
ALTER DATABASE sbn_forge_composite_test ALLOW_CONNECTIONS true;
COMMIT;
