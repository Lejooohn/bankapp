#!/usr/bin/env bash
# Gives the application a database role without superuser rights. The `bankapp` superuser stays for the
# backup sidecar and for administration.
#
# 1. In .env:  APP_DB_USER=bankapp_app   APP_DB_PASSWORD=<openssl rand -hex 32>
# 2. Back up:  sudo bash scripts/backup.sh
# 3. Run:      sudo bash scripts/create-app-role.sh
# 4. Restart:  sudo docker compose up -d backend
# To go back, remove the two lines from .env and restart the backend: the superuser can still do everything.
#
# Safe to run again. No data is changed, only who owns the tables.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../.env}"
if [ -f "$ENV_FILE" ]; then
  set -o allexport
  source "$ENV_FILE"
  set +o allexport
fi

DB_CONTAINER="${POSTGRES_CONTAINER:-${CONTAINER_PREFIX:-bankapp}-db}"
: "${APP_DB_USER:?set APP_DB_USER in .env}"
: "${APP_DB_PASSWORD:?set APP_DB_PASSWORD in .env}"
# The password ends up in a connection URL.
[[ "$APP_DB_USER" =~ ^[a-z_][a-z0-9_]*$ && "$APP_DB_USER" != bankapp ]] || { echo "APP_DB_USER: a new lower-case role name" >&2; exit 1; }
[[ "$APP_DB_PASSWORD" =~ ^[A-Za-z0-9]{24,}$ ]] || { echo "APP_DB_PASSWORD: at least 24 letters and digits" >&2; exit 1; }

# The password goes through standard input, not the command line.
{
  printf "\\\\set role %s\n\\\\set password %s\n" "$APP_DB_USER" "$APP_DB_PASSWORD"
  cat <<'SQL'
BEGIN;
SELECT format('CREATE ROLE %I', :'role') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'role') \gexec
ALTER ROLE :"role" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'password';
-- CREATE on the database: a restore from the app loads the backup into a schema of its own.
GRANT CONNECT, TEMPORARY, CREATE ON DATABASE bankapp TO :"role";
GRANT USAGE, CREATE ON SCHEMA public TO :"role";
-- Startup migrations alter the tables: the application owns them, and its functions.
SELECT format('ALTER TABLE public.%I OWNER TO %I', tablename, :'role') FROM pg_tables WHERE schemaname = 'public' \gexec
SELECT format('ALTER FUNCTION %s OWNER TO %I', p.oid::regprocedure, :'role')
  FROM pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e') \gexec
COMMIT;
SQL
} | docker exec -i "$DB_CONTAINER" psql -U bankapp -d bankapp -q -v ON_ERROR_STOP=1

echo "Role $APP_DB_USER is ready."
