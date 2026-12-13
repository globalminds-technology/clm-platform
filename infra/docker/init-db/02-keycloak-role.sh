#!/bin/sh
# Runs once when the Docker Postgres volume is first created.
# Keycloak gets its own login role that owns only the `keycloak` schema:
# it cannot read the platform tables, and the platform roles cannot read it.
set -e

KEYCLOAK_DB_USER="${KEYCLOAK_DB_USER:-keycloak}"
if [ -z "${KEYCLOAK_DB_PASSWORD:-}" ]; then
  echo "KEYCLOAK_DB_PASSWORD not set: skipping the Keycloak role (company SSO stays off)."
  exit 0
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v kc_user="$KEYCLOAK_DB_USER" -v kc_password="$KEYCLOAK_DB_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE', :'kc_user', :'kc_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'kc_user')
\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'kc_user')
\gexec
SELECT format('CREATE SCHEMA IF NOT EXISTS keycloak AUTHORIZATION %I', :'kc_user')
\gexec
SELECT format('ALTER SCHEMA keycloak OWNER TO %I', :'kc_user')
\gexec
SELECT format('ALTER ROLE %I SET search_path = keycloak', :'kc_user')
\gexec
REVOKE ALL ON SCHEMA keycloak FROM PUBLIC;
SQL
