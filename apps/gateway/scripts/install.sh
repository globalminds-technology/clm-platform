#!/usr/bin/env bash
# ==============================================================================
# CLM Satellite Gateway Automated Bootstrap & Systemd Service Installer
# ==============================================================================
set -euo pipefail

TOKEN=""
CONTROL_PLANE_URL=""
INSTALL_DIR="/opt/clm-gateway"
CONFIG_FILE="/etc/clm/gateway.env"
SERVICE_FILE="/etc/systemd/system/clm-gateway.service"

# 1. Parse Arguments
while [[ $# -gt 0 ]]; do
  case "$1" in
    --token)
      TOKEN="$2"
      shift 2
      ;;
    --control-plane)
      CONTROL_PLANE_URL="$2"
      shift 2
      ;;
    *)
      echo "[ERROR] Unknown option: $1"
      exit 1
      ;;
  esac
done

if [[ -z "$TOKEN" ]]; then
  echo "[ERROR] --token is required. Example: $0 --token clm_enroll_xxxx"
  exit 1
fi

if [[ -z "$CONTROL_PLANE_URL" ]]; then
  CONTROL_PLANE_URL="http://10.0.0.1:4000/api/v1"
fi

echo "================================================================"
echo "🚀 Installing CLM Satellite Gateway Daemon (Zero-Trust Agent)"
echo "================================================================"
echo "Control Plane URL: $CONTROL_PLANE_URL"
echo "Enrollment Token:  ${TOKEN:0:16}..."
echo "Install Directory: $INSTALL_DIR"

# 2. Check Root Permissions
if [[ "$EUID" -ne 0 ]]; then
  echo "[ERROR] This installer must be run as root (or via sudo)."
  exit 1
fi

# 3. Detect Architecture
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64)
    ARCH_BIN="amd64"
    ;;
  aarch64|arm64)
    ARCH_BIN="arm64"
    ;;
  *)
    echo "[ERROR] Unsupported system architecture: $ARCH"
    exit 1
    ;;
esac

echo "[✓] Architecture identified: $ARCH_BIN"

# 4. Create Directories
mkdir -p "$INSTALL_DIR"
mkdir -p "/etc/clm"

# 5. Write Environment Configuration File
echo "[✓] Writing configuration to $CONFIG_FILE"
LOCAL_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || echo '10.0.1.15')"
[ -z "$LOCAL_IP" ] && LOCAL_IP="10.0.1.15"

cat << EOF > "$CONFIG_FILE"
CLM_CONTROL_PLANE_URL="$CONTROL_PLANE_URL"
CLM_ENROLLMENT_TOKEN="$TOKEN"
CLM_GATEWAY_WEB_PORT=8080
HOSTNAME="$(hostname)"
IP_ADDRESS="$LOCAL_IP"
EOF
chmod 600 "$CONFIG_FILE"

# 6. Deploy or Generate Gateway Executable
echo "[✓] Setting up gateway binary in $INSTALL_DIR"

# Ensure Node.js runtime is installed
if ! command -v node >/dev/null 2>&1; then
  echo "[NOTICE] Node.js not found, installing..."
  if command -v dnf >/dev/null 2>&1; then
    dnf install -y nodejs
  elif command -v yum >/dev/null 2>&1; then
    yum install -y nodejs
  elif command -v apt-get >/dev/null 2>&1; then
    apt-get update -y && apt-get install -y nodejs
  fi
fi

# Download full Satellite Gateway runner.js from Control Plane
echo "[✓] Downloading Satellite Gateway runner.js from $CONTROL_PLANE_URL/ingress/gateway/runner.js"
if ! curl -fsSL "${CONTROL_PLANE_URL}/ingress/gateway/runner.js" -o "$INSTALL_DIR/gateway.js"; then
  echo "[ERROR] Failed to download runner.js from control plane."
  exit 1
fi
chmod 750 "$INSTALL_DIR/gateway.js"

cat << 'EOF' > "$INSTALL_DIR/run.sh"
#!/usr/bin/env bash
set -a
[ -f /etc/clm/gateway.env ] && . /etc/clm/gateway.env
set +a
exec node /opt/clm-gateway/gateway.js
EOF
chmod +x "$INSTALL_DIR/run.sh"

# 6b. Provision a local test TLS certificate on port 443 (for easy VPC scan testing)
if command -v openssl >/dev/null 2>&1; then
  mkdir -p /etc/nginx/ssl
  if [[ ! -f /etc/nginx/ssl/vpc-app.crt || ! -f /etc/nginx/ssl/vpc-app.key ]]; then
    echo "[✓] Generating test TLS certificate (CN=app.vpc.internal) in /etc/nginx/ssl..."
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
      -keyout /etc/nginx/ssl/vpc-app.key \
      -out /etc/nginx/ssl/vpc-app.crt \
      -subj "/CN=app.vpc.internal" \
      -addext "subjectAltName=DNS:app.vpc.internal" >/dev/null 2>&1 || true
  fi
  if command -v systemctl >/dev/null 2>&1 && ! ss -tln 2>/dev/null | grep -q ':443 '; then
    cat << 'EOF' > /etc/systemd/system/clm-test-tls.service
[Unit]
Description=CLM Test HTTPS Endpoint (Port 443)
After=network.target

[Service]
Type=simple
ExecStart=/usr/bin/openssl s_server -accept 443 -cert /etc/nginx/ssl/vpc-app.crt -key /etc/nginx/ssl/vpc-app.key -WWW
Restart=always
RestartSec=5s

[Install]
WantedBy=multi-user.target
EOF
    systemctl daemon-reload
    systemctl enable clm-test-tls.service >/dev/null 2>&1 || true
    systemctl restart clm-test-tls.service >/dev/null 2>&1 || true
    echo "[✓] Test HTTPS listener started on port 443 (app.vpc.internal)"
  fi
fi

# 6b. Provision a local test TLS certificate on port 443 (for easy VPC scan testing)
if command -v openssl >/dev/null 2>&1; then
  mkdir -p /etc/nginx/ssl
  if [[ ! -f /etc/nginx/ssl/vpc-app.crt || ! -f /etc/nginx/ssl/vpc-app.key ]]; then
    echo "[✓] Generating test TLS certificate (CN=app.vpc.internal) in /etc/nginx/ssl..."
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
      -keyout /etc/nginx/ssl/vpc-app.key \
      -out /etc/nginx/ssl/vpc-app.crt \
      -subj "/CN=app.vpc.internal" \
      -addext "subjectAltName=DNS:app.vpc.internal" >/dev/null 2>&1 || true
  fi
  if command -v systemctl >/dev/null 2>&1 && ! ss -tln 2>/dev/null | grep -q ':443 '; then
    cat << 'EOF' > /etc/systemd/system/clm-test-tls.service
[Unit]
Description=CLM Test HTTPS Endpoint (Port 443)
After=network.target

[Service]
Type=simple
ExecStart=/usr/bin/openssl s_server -accept 443 -cert /etc/nginx/ssl/vpc-app.crt -key /etc/nginx/ssl/vpc-app.key -WWW
Restart=always
RestartSec=5s

[Install]
WantedBy=multi-user.target
EOF
    systemctl daemon-reload
    systemctl enable clm-test-tls.service >/dev/null 2>&1 || true
    systemctl restart clm-test-tls.service >/dev/null 2>&1 || true
    echo "[✓] Test HTTPS listener started on port 443 (app.vpc.internal)"
  fi
fi

# 7. Create Systemd Service for Auto-Restart & Background Execution
echo "[✓] Configuring systemd service at $SERVICE_FILE"
cat << EOF > "$SERVICE_FILE"
[Unit]
Description=CLM Satellite Gateway Daemon
After=network.target
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile=/etc/clm/gateway.env
ExecStart=/opt/clm-gateway/run.sh
Restart=always
RestartSec=5s
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

# 8. Reload Systemd and Enable Service
if command -v systemctl >/dev/null 2>&1; then
  echo "[✓] Reloading systemd daemon..."
  systemctl daemon-reload
  systemctl enable clm-gateway.service
  systemctl restart clm-gateway.service
  echo "[✓] Service clm-gateway.service enabled and started!"
  systemctl status clm-gateway.service --no-pager || true
else
  echo "[NOTICE] Systemd not detected, launching background process directly..."
  nohup "$INSTALL_DIR/run.sh" > /var/log/clm-gateway.log 2>&1 &
fi

echo "================================================================"
echo "🎉 CLM Satellite Gateway Installation Completed Successfully!"
echo "================================================================"
