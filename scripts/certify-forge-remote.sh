#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
evidence="$(realpath -m "${1:-${FORGE_C1_OUTPUT:?Provide an evidence directory}}")"
mkdir -p "$evidence"
test -z "$(find "$evidence" -mindepth 1 -maxdepth 1 -print -quit)"
image='postgres@sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a'
lab="$(docker run -d --network none --mount "type=bind,src=$PWD,dst=/forge,readonly"   --mount "type=bind,src=$(node -p 'process.execPath'),dst=/forge-node,readonly"   -e POSTGRES_HOST_AUTH_METHOD=trust "$image")"
finish() {
  local code=$?
  docker rm -fv "$lab" >/dev/null || true
  (cd "$evidence" && find . -maxdepth 1 -type f ! -name SHA256SUMS -print0 |
    sort -z | xargs -0 -r sha256sum > SHA256SUMS)
  printf 'Evidence: %s\n' "$evidence"
  exit "$code"
}
trap finish EXIT
wait_for_db() {
  for attempt in {1..60}; do
    # Bootstrap runs a temporary socket server as a child. Wait for the final PID 1 postgres.
    if docker exec "$lab" sh -c 'test "$(cat /proc/1/comm)" = postgres && pg_isready -q'; then return; fi
    sleep 1
  done
  docker logs "$lab" >&2
  return 1
}
sql() {
  docker exec -i -u postgres "$lab" psql -X -P format=unaligned -v ON_ERROR_STOP=1 -v "forge_system_identifier=${identifier:-0}" "$@"
}
expect_failure() {
  local logfile="$1" expected="$2" code=0
  shift 2
  "$@" > "$logfile" 2>&1 || code=$?
  test "$code" = 3 && grep -Fq "$expected" "$logfile"
}
wait_for_db
printf '%s\n' "$image" > "$evidence/image.txt"
identifier="$(sql -d postgres -Atc 'SELECT system_identifier FROM pg_control_system()')"
case "$(sql -d postgres -Atc 'SHOW server_version_num')" in 16????) ;; *) exit 1 ;; esac
sql -d postgres -c 'CREATE DATABASE portal_fixture' > "$evidence/bootstrap.txt"
sql -d postgres -c 'CREATE ROLE portal_fixture_user NOLOGIN' >> "$evidence/bootstrap.txt"
d=scripts/sql/forge-remote
run_file() {
  local filename="$1"
  shift
  sql "$@" -f - < "$d/$filename"
}
(
  identifier=1
  expect_failure "$evidence/wrong-instance.txt" 'Forge instance identifier mismatch' run_file 01-closed-database.sql -d postgres
)
expect_failure "$evidence/wrong-database.txt" 'Unsafe preparation state' run_file 01-closed-database.sql -d portal_fixture
test "$(sql -d postgres -Atc "SELECT count(*) FROM pg_roles WHERE rolname LIKE 'sbn_forge_%'")" = 0

# Model a real failure after the role transaction, then verify the deployment refuses to retry.
{ sed '/^CREATE DATABASE/,$d' scripts/sql/forge-remote/01-closed-database.sql; echo 'SELECT 1 / 0;'; } |
  expect_failure "$evidence/interrupted.txt" 'division by zero' sql -d postgres
test "$(sql -d postgres -Atc "SELECT count(*) FROM pg_roles WHERE rolname LIKE 'sbn_forge_%'")" = 3
expect_failure "$evidence/refused-retry.txt" 'Unsafe preparation state' run_file 01-closed-database.sql -d postgres
sql -d postgres -c 'DROP ROLE sbn_forge_owner, sbn_forge_admin, sbn_forge_composite_runner' >> "$evidence/bootstrap.txt"

run_file 01-closed-database.sql -d postgres > "$evidence/01.txt"
test "$(sql -d postgres -Atc "SELECT NOT datallowconn AND pg_get_userbyid(datdba) = 'sbn_forge_owner' AND NOT EXISTS (SELECT 1 FROM aclexplode(datacl) a WHERE a.grantee=0) FROM pg_database WHERE datname='sbn_forge_composite_test'")" = t
test "$(sql -d postgres -Atc "SELECT count(*) FROM pg_authid WHERE rolname IN ('sbn_forge_owner','sbn_forge_admin','sbn_forge_composite_runner') AND NOT rolcanlogin AND rolpassword IS NULL")" = 3
if sql -d sbn_forge_composite_test -c 'SELECT 1' > "$evidence/closed-connection.txt" 2>&1; then exit 1; fi
grep -Fq 'not currently accepting connections' "$evidence/closed-connection.txt"
run_file 02-open-for-dba.sql -d postgres > "$evidence/02.txt"
test "$(sql -d postgres -Atc "SELECT datallowconn FROM pg_database WHERE datname='sbn_forge_composite_test'")" = t
test "$(sql -d postgres -Atc "SELECT count(*) FROM pg_authid WHERE rolname IN ('sbn_forge_owner','sbn_forge_admin','sbn_forge_composite_runner') AND NOT rolcanlogin AND rolpassword IS NULL")" = 3
expect_failure "$evidence/wrong-schema-target.txt" 'Unexpected schema target' run_file 03-schema.sql -d portal_fixture
run_file 03-schema.sql -d sbn_forge_composite_test > "$evidence/03.txt"

docker exec -u postgres "$lab" sh -eu -c '
  cd "$PGDATA"
  umask 077
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=ForgeFixtureCA -keyout ca.key -out ca.crt 2>/dev/null
  openssl req -new -newkey rsa:2048 -nodes -subj /CN=forge-fixture.invalid -keyout server.key -out server.csr 2>/dev/null
  printf "%s\n" "subjectAltName=IP:127.0.0.1,DNS:forge-fixture.invalid" "extendedKeyUsage=serverAuth" > server.ext
  openssl x509 -req -days 1 -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -extfile server.ext -out server.crt 2>/dev/null
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=UntrustedFixtureCA -keyout other.key -out other.crt 2>/dev/null
  printf "%s\n" "include forge.conf" "local all postgres trust" "hostssl portal_fixture portal_fixture_user 127.0.0.1/32 scram-sha-256" > pg_hba.conf
  printf "\n%s\n" "ssl = on" "listen_addresses = '\''127.0.0.1'\''" "password_encryption = '\''scram-sha-256'\''" >> postgresql.conf
'
node -e 'const {createRemoteHbaPlan}=require("./studio/composite-pg-remote-lab"); console.log(createRemoteHbaPlan(["127.0.0.1/32"]).join("\n"))' |
  docker exec -i -u postgres "$lab" sh -c 'umask 077; cat > "$PGDATA/forge.conf"'
docker restart "$lab" >/dev/null
wait_for_db
run_file 04-review.sql -d sbn_forge_composite_test > "$evidence/04.txt"
docker exec -e "FORGE_DISPOSABLE_IDENTIFIER=$identifier" "$lab" /forge-node /forge/scripts/certify-forge-remote.js > "$evidence/review.json"
