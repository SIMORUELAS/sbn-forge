-- Run only inside the authorized laboratory, using an independently approved DBA.
\set ON_ERROR_STOP on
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

GRANT CONNECT ON DATABASE sbn_forge_composite_test TO sbn_forge_admin, sbn_forge_composite_runner;
GRANT USAGE ON SCHEMA product_hub TO sbn_forge_admin, sbn_forge_composite_runner;
ALTER ROLE sbn_forge_composite_runner IN DATABASE sbn_forge_composite_test SET statement_timeout = '15s';
ALTER ROLE sbn_forge_composite_runner IN DATABASE sbn_forge_composite_test SET lock_timeout = '3s';
ALTER ROLE sbn_forge_composite_runner IN DATABASE sbn_forge_composite_test SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE sbn_forge_composite_runner IN DATABASE sbn_forge_composite_test SET work_mem = '4MB';
COMMIT;
-- No LOGIN, password, administrative function grant, or runner schema CREATE.
