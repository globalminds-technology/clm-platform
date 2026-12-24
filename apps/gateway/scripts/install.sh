#!/usr/bin/env bash
# =============================================================================
# CLM substation installer (Go binary, systemd)
#
#   curl -fsSL <api>/ingress/gateway/install.sh | sudo bash -s -- \
#     --hub https://hub.example.com:8443 --token clm_enroll_... \
#     [--ca-url <api>/ingress/gateway/hub-ca.pem --hub-ca-sha256 <hex>] \
#     [--download-base https://releases.example.com/substation/2.0.0 | --binary ./clm-substation] \
#     [--allowed-paths /etc/nginx/ssl,/etc/ssl/clm]
#
# The substation only makes outbound HTTPS (mTLS) calls to the hub. It opens no
# listening ports. Its private keys stay in /var/lib/clm-substation (0700).
# =============================================================================
set -euo pipefail

HUB=""; TOKEN=""; CA_URL=""; CA_SHA=""; DL_BASE=""; BINARY=""; ALLOWED=""
BIN=/usr/local/bin/clm-substation
CONF_DIR=/etc/clm-substation
STATE_DIR=/var/lib/clm-substation
UNIT=/etc/systemd/system/clm-substation.service

die() { echo "[ERROR] $*" >&2; exit 1; }
info() { echo "[clm] $*"; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --hub) HUB="$2"; shift 2 ;;
    --token) TOKEN="$2"; shift 2 ;;
    --ca-url) CA_URL="$2"; shift 2 ;;
    --hub-ca-sha256) CA_SHA="$2"; shift 2 ;;
    --download-base) DL_BASE="$2"; shift 2 ;;
    --binary) BINARY="$2"; shift 2 ;;
    --allowed-paths) ALLOWED="$2"; shift 2 ;;
    *) die "unknown option: $1" ;;
  esac
done

[[ "$EUID" -eq 0 ]] || die "run as root (sudo)"
[[ "$HUB" == https://* ]] || die "--hub https://... is required"
[[ "$TOKEN" == clm_enroll_* ]] || die "--token clm_enroll_... is required"
command -v systemctl >/dev/null || die "systemd is required"
command -v sha256sum >/dev/null || die "sha256sum is required"

case "$(uname -m)" in
  x86_64|amd64) ARCH=amd64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) die "unsupported architecture $(uname -m)" ;;
esac

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# 1. binary (checksum verified)
if [[ -n "$BINARY" ]]; then
  cp "$BINARY" "$TMP/clm-substation"
elif [[ -n "$DL_BASE" ]]; then
  [[ "$DL_BASE" == https://* ]] || die "--download-base must be https"
  NAME="clm-substation-linux-$ARCH"
  info "downloading $NAME"
  curl -fsSL "$DL_BASE/$NAME" -o "$TMP/clm-substation"
  curl -fsSL "$DL_BASE/$NAME.sha256" -o "$TMP/sum"
  WANT="$(awk '{print $1}' "$TMP/sum")"
  GOT="$(sha256sum "$TMP/clm-substation" | awk '{print $1}')"
  [[ -n "$WANT" && "$WANT" == "$GOT" ]] || die "binary checksum mismatch"
else
  die "give --download-base <https url> or --binary <file>"
fi
chmod 0755 "$TMP/clm-substation"
"$TMP/clm-substation" version >/dev/null || die "binary does not run on this host"

# 2. hub CA (pinned by sha256 when given)
CA_FILE=""
if [[ -n "$CA_URL" ]]; then
  curl -fsSL "$CA_URL" -o "$TMP/hub-ca.pem" || die "could not fetch hub CA"
  if [[ -n "$CA_SHA" ]]; then
    GOT="$(sha256sum "$TMP/hub-ca.pem" | awk '{print $1}')"
    [[ "$GOT" == "$CA_SHA" ]] || die "hub CA does not match the pinned sha256"
  else
    echo "[WARN] hub CA not pinned (no --hub-ca-sha256)"
  fi
  CA_FILE="$CONF_DIR/hub-ca.pem"
fi

# 3. install
systemctl stop clm-substation 2>/dev/null || true
install -m 0755 "$TMP/clm-substation" "$BIN"
install -d -m 0755 "$CONF_DIR"
install -d -m 0700 "$STATE_DIR"
[[ -n "$CA_FILE" ]] && install -m 0644 "$TMP/hub-ca.pem" "$CA_FILE"

ALLOWED_JSON="null"
if [[ -n "$ALLOWED" ]]; then
  ALLOWED_JSON="[$(echo "$ALLOWED" | awk -F, '{for(i=1;i<=NF;i++){printf "%s\"%s\"", (i>1?",":""), $i}}')]"
fi
if [[ ! -f "$CONF_DIR/config.json" ]]; then
  {
    echo "{"
    echo "  \"hubUrl\": \"$HUB\","
    [[ -n "$CA_FILE" ]] && echo "  \"hubCaFile\": \"$CA_FILE\","
    [[ "$ALLOWED_JSON" != "null" ]] && echo "  \"allowedPaths\": $ALLOWED_JSON,"
    echo "  \"stateDir\": \"$STATE_DIR\""
    echo "}"
  } > "$CONF_DIR/config.json"
  chmod 0644 "$CONF_DIR/config.json"
fi

# Key protection: a master key for the substation's private keys, sealed with
# systemd-creds (bound to the TPM2 when the host has one). Created once, before any
# key exists; without systemd-creds the substation keeps a 0600 master.key instead.
CRED_LINE=""
if [[ -f "$CONF_DIR/master.cred" ]]; then
  CRED_LINE="LoadCredentialEncrypted=clm-master-key:$CONF_DIR/master.cred"
elif command -v systemd-creds >/dev/null; then  # --with-key=auto: TPM2 + host key when a TPM exists
  if [[ ! -f "$STATE_DIR/master.key" && ! -f "$STATE_DIR/kek.key" && -z "$(ls -A "$STATE_DIR/keys" 2>/dev/null)" ]]; then
    if head -c 32 /dev/urandom | systemd-creds encrypt --name=clm-master-key - "$CONF_DIR/master.cred" 2>/dev/null; then
      chmod 0600 "$CONF_DIR/master.cred"
      CRED_LINE="LoadCredentialEncrypted=clm-master-key:$CONF_DIR/master.cred"
      info "private keys will be sealed with a systemd credential"
    fi
  fi
fi

# One-time token: removed again once the substation has enrolled.
umask 077
echo "CLM_ENROLL_TOKEN=$TOKEN" > "$CONF_DIR/enroll.env"

# The sandbox can only write to folders that exist when the service starts. Create the
# standard certificate folders now, so a web server installed later (nginx, Apache,
# HAProxy) can still receive certificates without a restart. Empty, private folders.
if [[ -z "$ALLOWED" ]]; then
  for d in /etc/ssl/clm /etc/pki/clm /etc/nginx/ssl /etc/apache2/ssl /etc/httpd/ssl /etc/haproxy/certs; do
    # Only where that software's family of folders fits this OS (Debian vs Red Hat), to avoid clutter.
    case "$d" in
      /etc/apache2/*) [[ -d /etc/debian_version || -d /etc/apache2 ]] || continue ;;
      /etc/httpd/*)   [[ -d /etc/redhat-release || -f /etc/redhat-release || -d /etc/httpd ]] || continue ;;
      /etc/pki/*)     [[ -f /etc/redhat-release || -d /etc/pki ]] || continue ;;
    esac
    install -d -m 0750 "$d" 2>/dev/null || true
  done
  info "certificate folders ready (/etc/nginx/ssl, /etc/ssl/clm, ...)"
fi

# Writable paths for the sandbox: state dir + allowed install paths (the '-' prefix
# ignores paths that do not exist on this host).
RW="$STATE_DIR"
PATHS="${ALLOWED:-/etc/ssl/clm,/etc/pki/clm,/etc/nginx/ssl,/etc/apache2/ssl,/etc/httpd/ssl,/etc/postgresql,/var/lib/postgresql,/etc/mongod,/var/www,/etc/haproxy/certs,/opt/tomcat/conf}"
for p in ${PATHS//,/ }; do RW="$RW -$p"; done
# The web-server config test and reload (nginx -t, apachectl configtest) write their own
# log, temp and pid files, which the read-only sandbox would otherwise block.
for p in /var/log/nginx /var/lib/nginx /run/nginx /var/log/apache2 /var/log/httpd /run/apache2 /run/httpd /var/log/haproxy; do RW="$RW -$p"; done
# nginx: lets the substation add one HTTPS server block (clm-<domain>.conf) per certificate.
RW="$RW -/etc/nginx/conf.d"
# Apache: same, one virtual-host file per certificate (Red Hat and Debian locations).
RW="$RW -/etc/httpd/conf.d -/etc/apache2/conf-enabled"

cat > "$UNIT" <<UNITEOF
[Unit]
Description=CLM substation (certificate lifecycle agent)
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
ExecStart=$BIN
Environment=CLM_CONFIG_FILE=$CONF_DIR/config.json
EnvironmentFile=-$CONF_DIR/enroll.env
$CRED_LINE
Restart=always
RestartSec=10
# Hardening: read-only OS except the paths it manages; no new privileges.
NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=$RW
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
LockPersonality=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
UMask=0077

[Install]
WantedBy=multi-user.target
UNITEOF

systemctl daemon-reload
systemctl enable --now clm-substation

# 4. wait for enrollment, then drop the token
info "waiting for enrollment..."
for _ in $(seq 1 60); do
  if [[ -s "$STATE_DIR/identity/client.crt" ]]; then
    rm -f "$CONF_DIR/enroll.env"
    info "enrolled. Status: systemctl status clm-substation   Logs: journalctl -u clm-substation -f"
    exit 0
  fi
  sleep 2
done
die "not enrolled after 120s; check: journalctl -u clm-substation -n 50"
