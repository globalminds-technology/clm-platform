#!/bin/bash
# Starts the optimized Keycloak after checking production settings, so a
# missing value fails loudly instead of importing a realm with blank URLs.
set -euo pipefail

missing=()
for v in KC_DB_URL KC_DB_USERNAME KC_DB_PASSWORD KC_HOSTNAME \
         KC_BACKEND_CLIENT_SECRET KC_PORTAL_URL KC_CONTROLLER_URL KC_ADMIN_URL; do
  [ -n "${!v:-}" ] || missing+=("$v")
done
if [ ${#missing[@]} -gt 0 ]; then
  echo "clm-keycloak: missing required settings: ${missing[*]}" >&2
  exit 1
fi

for v in KC_HOSTNAME KC_PORTAL_URL KC_CONTROLLER_URL KC_ADMIN_URL; do
  case "${!v}" in
    https://*) ;;
    *) echo "clm-keycloak: $v must be an https:// URL (got ${!v})" >&2; exit 1 ;;
  esac
  case "${!v}" in
    *localhost*|*127.0.0.1*) echo "clm-keycloak: $v must not point at localhost" >&2; exit 1 ;;
  esac
done

if [ ${#KC_BACKEND_CLIENT_SECRET} -lt 32 ]; then
  echo "clm-keycloak: KC_BACKEND_CLIENT_SECRET must be at least 32 characters" >&2
  exit 1
fi

# The bootstrap admin is only used on the very first start (empty database).
# Afterwards remove KC_BOOTSTRAP_ADMIN_* and use a named admin account.
if [ -n "${KC_BOOTSTRAP_ADMIN_PASSWORD:-}" ] && [ "${KC_BOOTSTRAP_ADMIN_PASSWORD}" = "admin" ]; then
  echo "clm-keycloak: refusing the default bootstrap admin password" >&2
  exit 1
fi

# --import-realm only creates the realm when it does not exist yet; it never
# overwrites changes made in the running realm.
exec /opt/keycloak/bin/kc.sh start --optimized --import-realm "$@"
