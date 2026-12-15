#!/bin/sh
# Runs once when the Docker Postgres volume is first created.
# Creates the unprivileged application role used for all runtime queries
# (Row-Level Security applies to it). The schema itself is created by the
# backend migrations (apps/backend/migrations), not here.
set -e

: "${POSTGRES_APP_PASSWORD:?Set POSTGRES_APP_PASSWORD for the clm_app role}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_password="$POSTGRES_APP_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE clm_app WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clm_app')
\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO clm_app', current_database())
\gexec
GRANT USAGE ON SCHEMA public TO clm_app;
SQL
