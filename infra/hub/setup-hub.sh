#!/usr/bin/env bash
# Sets up the CLM hub on a Linux VM (e.g. AWS EC2, Amazon Linux 2023 or Ubuntu). Run as root:
#   sudo bash setup-hub.sh --host <public IP or DNS name> --binary ./clm-hub-linux-amd64
# It asks for DATABASE_URL (the same value as the backend's) without showing it.
# Safe to run again: keeps existing certificates and settings, updates the binary.
set -euo pipefail
HOST=""; BINARY=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --binary) BINARY="$2"; shift 2 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
[[ -n "$HOST" && -f "$BINARY" ]] || { echo "usage: sudo bash setup-hub.sh --host <public IP or DNS> --binary ./clm-hub-linux-amd64" >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"

id clm-hub >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin clm-hub
install -m 0755 "$BINARY" /usr/local/bin/clm-hub
install -d -m 0750 -o root -g clm-hub /etc/clm-hub /etc/clm-hub/pki

# Certificates: the hub's CA (signs substation certificates and the hub's server
# certificate) and the job signing key. Created once; keep /etc/clm-hub/pki backed up.
if [[ ! -f /etc/clm-hub/pki/ca.crt ]]; then
  /usr/local/bin/clm-hub dev-pki /etc/clm-hub/pki "$HOST"
fi
chown -R root:clm-hub /etc/clm-hub/pki
chmod 0640 /etc/clm-hub/pki/*

if [[ ! -f /etc/clm-hub/hub.env ]]; then
  read -r -s -p "DATABASE_URL (same as the backend; input hidden): " DBURL; echo
  [[ "$DBURL" == postgres* ]] || { echo "that does not look like a postgres URL" >&2; exit 1; }
  umask 027
  cat > /etc/clm-hub/hub.env <<ENV
DATABASE_URL=$DBURL
POSTGRES_APP_USER=clm_app
HUB_LISTEN_ADDR=:8443
HUB_PUBLIC_URL=https://$HOST:8443
HUB_TLS_CERT_FILE=/etc/clm-hub/pki/server.crt
HUB_TLS_KEY_FILE=/etc/clm-hub/pki/server.key
HUB_CA_CERT_FILE=/etc/clm-hub/pki/ca.crt
HUB_CA_KEY_FILE=/etc/clm-hub/pki/ca.key
HUB_JOB_SIGNING_KEY_FILE=/etc/clm-hub/pki/job-signing.key
ENV
  chown root:clm-hub /etc/clm-hub/hub.env
fi

install -m 0644 "$HERE/clm-hub.service" /etc/systemd/system/clm-hub.service
systemctl daemon-reload
systemctl enable --now clm-hub
systemctl restart clm-hub
sleep 3
systemctl --no-pager --lines=5 status clm-hub || true

echo
echo "== Set these on the backend (Render > Environment) =="
echo "HUB_PUBLIC_URL=https://$HOST:8443"
echo "HUB_CA_CERT_PEM= (paste everything below, including the BEGIN/END lines)"
cat /etc/clm-hub/pki/ca.crt
