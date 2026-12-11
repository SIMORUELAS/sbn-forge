-- Read-only, single statement for pgAdmin Query Tool or psql. Use an authorized DBA.
WITH identity AS (
  SELECT p.system_identifier::text AS system_identifier, current_setting('server_version_num')::int AS server_version_num,
    host(inet_server_addr()) AS server_address, inet_server_port() AS server_port,
    pg_is_in_recovery() AS in_recovery, current_database() AS database_name,
    session_user AS session_user, current_user AS current_user, host(inet_client_addr()) AS client_address,
    s.ssl, s.version AS tls_version, s.cipher AS tls_cipher
  FROM pg_catalog.pg_control_system() p
  LEFT JOIN pg_catalog.pg_stat_ssl s ON s.pid = pg_backend_pid()
), databases AS (
  SELECT d.datname AS name, pg_get_userbyid(d.datdba) AS owner, d.datallowconn AS allow_connections,
    COALESCE((SELECT jsonb_agg(a.privilege_type ORDER BY a.privilege_type)
      FROM aclexplode(COALESCE(d.datacl, acldefault('d', d.datdba))) a WHERE a.grantee = 0), '[]'::jsonb) AS public_privileges
  FROM pg_catalog.pg_database d
), roles AS (
  SELECT rolname AS name, rolcanlogin AS can_login, rolsuper AS superuser, rolcreatedb AS create_database,
    rolcreaterole AS create_role, rolreplication AS replication, rolbypassrls AS bypass_rls, rolconnlimit AS connection_limit
  FROM pg_catalog.pg_roles
), hba AS (
  SELECT COALESCE((to_jsonb(h)->>'rule_number')::int, CASE WHEN current_setting('server_version_num')::int < 160000 THEN h.line_number END) AS rule_number,
    COALESCE(to_jsonb(h)->>'file_name', current_setting('hba_file')) AS file_name,
    h.line_number, h.type, h.database, h.user_name, h.address, h.netmask, h.auth_method, h.error IS NOT NULL AS parse_error
  FROM pg_catalog.pg_hba_file_rules h
), usage AS (
  SELECT count(*) FILTER (WHERE backend_type = 'client backend') AS client_connections
  FROM pg_catalog.pg_stat_activity
)
SELECT jsonb_build_object(
  'identity', (SELECT to_jsonb(identity) FROM identity),
  'ssl_configuration', jsonb_build_object('enabled', current_setting('ssl'), 'certificate_file', current_setting('ssl_cert_file'),
    'ca_file', current_setting('ssl_ca_file'), 'minimum_protocol', current_setting('ssl_min_protocol_version')),
  'databases', (SELECT jsonb_agg(to_jsonb(databases) ORDER BY name) FROM databases),
  'roles', (SELECT jsonb_agg(to_jsonb(roles) ORDER BY name) FROM roles),
  'reserved_names', jsonb_build_object(
    'database_available', NOT EXISTS (SELECT 1 FROM databases WHERE name = 'sbn_forge_composite_test'),
    'role_conflicts', (SELECT COALESCE(jsonb_agg(name ORDER BY name), '[]'::jsonb) FROM roles
      WHERE name IN ('sbn_forge_owner', 'sbn_forge_admin', 'sbn_forge_composite_runner'))),
  'hba', jsonb_build_object('source', 'parsed-on-disk-not-loaded', 'main_file', current_setting('hba_file'),
    'included_files_with_rules', (SELECT COALESCE(jsonb_agg(DISTINCT file_name ORDER BY file_name), '[]'::jsonb)
      FROM hba WHERE file_name <> current_setting('hba_file')),
    'parse_errors', (SELECT count(*) FROM hba WHERE parse_error),
    'rules', (SELECT COALESCE(jsonb_agg(to_jsonb(hba) ORDER BY rule_number NULLS LAST, file_name, line_number), '[]'::jsonb) FROM hba),
    'last_config_load', pg_conf_load_time()),
  'capacity', (SELECT jsonb_build_object('client_connections', client_connections,
    'max_connections', current_setting('max_connections')::int,
    'superuser_reserved', current_setting('superuser_reserved_connections')::int,
    'role_reserved', COALESCE(current_setting('reserved_connections', true)::int, 0),
    'ordinary_slots_estimate', greatest(0, current_setting('max_connections')::int
      - current_setting('superuser_reserved_connections')::int
      - COALESCE(current_setting('reserved_connections', true)::int, 0) - client_connections)) FROM usage)
) AS forge_inventory;
