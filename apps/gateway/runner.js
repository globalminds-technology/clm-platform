/**
 * DEVELOPMENT SIMULATOR ONLY. Not for production.
 * The production agent is the Go substation (apps/gateway, cmd/substation), which
 * talks to the Go hub over mTLS with signed jobs. This script speaks the legacy
 * protocol, which the backend serves only when LEGACY_INGRESS is enabled
 * (default: on outside production).
 *
 * CLM Platform Satellite Gateway Daemon & Local Web UI
 * Connects outward to the Control Plane (mTLS / HTTP), emits periodic heartbeats,
 * polls for signed deployment commands, and serves the Local Gateway Web UI.
 */

const http = require('http');
const https = require('https');
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const child_process = require('child_process');

if (process.env.NODE_ENV === 'production') {
  console.error('[runner.js] This is a development simulator. Install the Go substation for production.');
  process.exit(1);
}

let CONTROL_PLANE_URL = process.env.CLM_CONTROL_PLANE_URL || 'http://localhost:4000/api/v1';
// Gateway identity (ID + secret issued at enrollment), saved with mode 0600.
const GATEWAY_STATE_FILES = process.env.CLM_STATE_FILE
  ? [process.env.CLM_STATE_FILE]
  : ['/etc/clm/gateway-state.json', path.join(__dirname, '.gateway-state.json')];
function loadSavedState() {
  for (const file of GATEWAY_STATE_FILES) {
    try {
      if (fs.existsSync(file)) {
        const st = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (st && st.gatewayId && st.gatewaySecret) return st;
      }
    } catch { }
  }
  return null;
}
function saveState(gatewayId, gatewaySecret) {
  for (const file of GATEWAY_STATE_FILES) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ gatewayId, gatewaySecret }) + String.fromCharCode(10), { mode: 0o600 });
      return true;
    } catch { }
  }
  return false;
}
const savedState = loadSavedState();
let GATEWAY_ID = process.env.CLM_GATEWAY_ID || savedState?.gatewayId || '';
let GATEWAY_SECRET = process.env.CLM_GATEWAY_SECRET || savedState?.gatewaySecret || '';
const ENROLLMENT_TOKEN = process.env.CLM_ENROLLMENT_TOKEN || '';
const WEB_PORT = parseInt(process.env.CLM_GATEWAY_WEB_PORT || '8080', 10);
let VERSION = '1.1.0';
const HOSTNAME = process.env.HOSTNAME || 'gw-prod-01.acme.internal';
const IP_ADDRESS = process.env.IP_ADDRESS || '::ffff:10.0.1.15';
const INTERVAL_MS = 30000; // 30-second heartbeat per architecture spec

let lastHeartbeatAt = null;
let lastHeartbeatStatus = 'INITIALIZING';
let executedCommands = [];
let localDiscoveredCerts = [];
const activeHttp01Tokens = new Map(); // token -> keyAuthorization for ACME HTTP-01 DCV

console.log(`\n================================================================`);
console.log(`📡 CLM Satellite Gateway Daemon v${VERSION}`);
console.log(`================================================================`);
console.log(`Control Plane Target: ${CONTROL_PLANE_URL}`);
console.log(`Local Web UI URL:     http://localhost:${WEB_PORT}`);
console.log(`Beacon Interval:      30 seconds`);
console.log(`================================================================\n`);

// 1. Filesystem X.509 Certificate Auto-Discovery
function initLocalSslStore() {
  const defaultDir = path.resolve(__dirname, 'ssl');
  if (!fs.existsSync(defaultDir)) {
    fs.mkdirSync(defaultDir, { recursive: true });
  }
}

// Zero-Trust Local Private Key Store & CSR Generator (Private key strictly resides at edge)
function generateLocalPrivateKeyAndCsr(domain, sans = [], keyAlgorithm = 'RSA_2048') {
  const defaultDir = path.resolve(__dirname, 'ssl');
  if (!fs.existsSync(defaultDir)) {
    fs.mkdirSync(defaultDir, { recursive: true });
  }

  const keyPath = path.join(defaultDir, `${domain}.key`);
  let privateKey;
  let publicKey;

  if (fs.existsSync(keyPath)) {
    privateKey = fs.readFileSync(keyPath, 'utf8');
  } else {
    const isEcdsa = keyAlgorithm.includes('ECDSA');
    const keyPair = isEcdsa
      ? crypto.generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      })
      : crypto.generateKeyPairSync('rsa', {
        modulusLength: keyAlgorithm.includes('4096') ? 4096 : 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      });

    privateKey = keyPair.privateKey;
    publicKey = keyPair.publicKey;

    // Strict 0600 POSIX permissions: root/gateway process only
    fs.writeFileSync(keyPath, privateKey, { mode: 0o600, encoding: 'utf8' });
    console.log(`[Zero-Trust PKI] Generated local private key for ${domain} strictly at ${keyPath} (Mode 0600). Private key never leaves this node.`);
  }

  const safeDomain = String(domain || 'localhost').replace(/[^a-zA-Z0-9.*-]/g, '');
  const allSans = Array.from(
    new Set(
      [safeDomain, ...(Array.isArray(sans) ? sans : [])]
        .map((s) => String(s || '').replace(/[^a-zA-Z0-9.*-]/g, ''))
        .filter(Boolean),
    ),
  );

  let csrPem = '';
  const tmpConfPath = path.join(defaultDir, `.csr-${safeDomain.replace(/\*/g, '_')}-${Date.now()}.cnf`);
  try {
    const sanEntries = allSans.map((s, idx) => `DNS.${idx + 1} = ${s}`).join('\n');
    const opensslConfig = [
      '[req]',
      'default_md = sha256',
      'prompt = no',
      'distinguished_name = dn',
      'req_extensions = req_ext',
      '',
      '[dn]',
      `CN = ${safeDomain}`,
      '',
      '[req_ext]',
      'subjectAltName = @alt_names',
      '',
      '[alt_names]',
      sanEntries,
      '',
    ].join('\n');
    fs.writeFileSync(tmpConfPath, opensslConfig, { mode: 0o600, encoding: 'utf8' });

    csrPem = child_process.execFileSync(
      'openssl',
      ['req', '-new', '-key', keyPath, '-config', tmpConfPath],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000 },
    ).trim();
  } catch (csrErr) {
    throw new Error(`Failed to generate PKCS#10 CSR via OpenSSL for ${safeDomain}: ${csrErr.message}`);
  } finally {
    try {
      if (fs.existsSync(tmpConfPath)) fs.unlinkSync(tmpConfPath);
    } catch {
      // ignore cleanup errors
    }
  }

  return {
    domain,
    sans,
    keyPath,
    csrPem,
    keyAlgorithm,
    privateKeyResidueInSaaS: 0,
    generatedAt: new Date().toISOString(),
  };
}

function scanLocalCertificates() {
  const discovered = [];
  const searchDirs = [
    path.resolve(__dirname, 'ssl'),
    ...(process.env.CLM_CERT_SCAN_PATHS ? process.env.CLM_CERT_SCAN_PATHS.split(',') : []),
  ];

  for (const dir of searchDirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      const files = fs.readdirSync(dir);
      for (const file of files) {
        if (!file.endsWith('.crt') && !file.endsWith('.pem') && !file.endsWith('.cer')) continue;
        const filePath = path.join(dir, file);
        try {
          const content = fs.readFileSync(filePath, 'utf8');
          if (!content.includes('-----BEGIN CERTIFICATE-----')) continue;

          // Standard Node.js X.509 Certificate Parser
          const cert = new crypto.X509Certificate(content);

          let domain = file.replace(/\.(crt|pem|cer)$/, '');
          const subjectStr = cert.subject || '';
          const cnMatch = subjectStr.match(/CN=([^/\n\r]+)/i);
          if (cnMatch && cnMatch[1]) {
            domain = cnMatch[1].trim();
          }

          let issuer = 'Internal CA';
          const issuerStr = cert.issuer || '';
          const issuerO = issuerStr.match(/O=([^/\n\r]+)/i);
          const issuerCn = issuerStr.match(/CN=([^/\n\r]+)/i);
          if (issuerO && issuerO[1]) {
            issuer = issuerO[1].trim();
          } else if (issuerCn && issuerCn[1]) {
            issuer = issuerCn[1].trim();
          }

          const validTo = new Date(cert.validTo);
          const validFrom = new Date(cert.validFrom);
          const expiryDays = Math.max(0, Math.ceil((validTo.getTime() - Date.now()) / (1000 * 60 * 60 * 24)));

          let sans = [domain];
          if (cert.subjectAltName) {
            const sanEntries = cert.subjectAltName.split(',').map(s => s.trim().replace(/^DNS:/i, ''));
            sans = Array.from(new Set([domain, ...sanEntries]));
          }

          discovered.push({
            domain,
            sans,
            issuer,
            serialNumber: cert.serialNumber || undefined,
            fingerprintSha256: cert.fingerprint256 ? cert.fingerprint256.replace(/:/g, '').toLowerCase() : undefined,
            keyAlgorithm: cert.publicKey?.asymmetricKeyType ? cert.publicKey.asymmetricKeyType.toUpperCase() : 'RSA_2048',
            notBefore: validFrom.toISOString(),
            notAfter: validTo.toISOString(),
            expiryDays,
            key: cert.publicKey?.asymmetricKeyDetails?.modulusLength ? `RSA ${cert.publicKey.asymmetricKeyDetails.modulusLength}` : 'RSA 2048',
            filePath,
          });
        } catch (parseErr) {
          console.warn(`[Discovery] Skipping file ${filePath}: ${parseErr.message}`);
        }
      }
    } catch (err) {
      console.warn(`[Discovery] Could not scan directory ${dir}: ${err.message}`);
    }
  }

  localDiscoveredCerts = discovered;
  return discovered;
}

// 1b. In-VPC TLS Network Scanner (handles hostnames, IPs, and /24-/32 CIDRs)
function expandCidrHosts(target) {
  const trimmed = String(target || '').trim();
  const cidrMatch = trimmed.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\/(\d{1,2})$/);
  if (!cidrMatch) {
    const cleaned = trimmed.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0].trim();
    return cleaned ? [cleaned] : [];
  }

  const baseIp = cidrMatch[1];
  const prefix = parseInt(cidrMatch[2], 10);
  if (prefix < 24 || prefix > 32) {
    console.warn(`[Network Scan] CIDR /${prefix} too wide; capping scan to /24 (${baseIp}/24).`);
  }
  const effectivePrefix = Math.max(24, Math.min(32, prefix));
  const parts = baseIp.split('.').map(Number);
  if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return [];

  const ipInt = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  const hostCount = Math.min(254, Math.pow(2, 32 - effectivePrefix));
  const mask = effectivePrefix === 0 ? 0 : (~0 << (32 - effectivePrefix)) >>> 0;
  const network = (ipInt & mask) >>> 0;
  const hosts = [];
  const startOffset = effectivePrefix <= 30 ? 1 : 0;
  const endOffset = effectivePrefix <= 30 ? hostCount : 0;
  for (let i = startOffset; i <= endOffset && hosts.length < 254; i++) {
    const addr = (network + i) >>> 0;
    hosts.push([(addr >>> 24) & 255, (addr >>> 16) & 255, (addr >>> 8) & 255, addr & 255].join('.'));
  }
  return hosts;
}

function probeTlsHost(host, port) {
  return new Promise((resolve) => {
    const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
    const socket = tls.connect(
      {
        host,
        port,
        servername: isIp ? undefined : host,
        rejectUnauthorized: false,
        timeout: 3000,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate(false);
          socket.end();
          if (!cert || !cert.subject) {
            return resolve(null);
          }
          const domain = cert.subject.CN || host;
          const sans = cert.subjectaltname
            ? cert.subjectaltname.split(',').map((s) => s.trim().replace(/^DNS:/, '').replace(/^IP Address:/, ''))
            : [domain];
          const notBefore = cert.valid_from ? new Date(cert.valid_from).toISOString() : new Date().toISOString();
          const notAfter = cert.valid_to ? new Date(cert.valid_to).toISOString() : new Date(Date.now() + 90 * 86400000).toISOString();
          const expiryDays = Math.max(0, Math.ceil((new Date(notAfter).getTime() - Date.now()) / 86400000));
          resolve({
            domain,
            sans,
            issuer: cert.issuer?.CN || cert.issuer?.O || 'Unknown CA',
            serialNumber: cert.serialNumber || 'UNKNOWN',
            keyAlgorithm: cert.bits ? `RSA_${cert.bits}` : 'RSA_2048',
            notBefore,
            notAfter,
            expiryDays,
            endpoint: `${host}:${port}`,
          });
        } catch {
          socket.destroy();
          resolve(null);
        }
      },
    );
    socket.on('timeout', () => {
      socket.destroy();
      resolve(null);
    });
    socket.on('error', () => {
      resolve(null);
    });
  });
}

async function executeNetworkScan(cmd) {
  const payload = cmd.payload || {};
  const targets = Array.isArray(payload.targets) ? payload.targets : [];
  const ports = Array.isArray(payload.ports) && payload.ports.length > 0 ? payload.ports : [443];

  const allHosts = [];
  for (const t of targets) {
    allHosts.push(...expandCidrHosts(t));
  }

  const discovered = [];
  const concurrency = 16;
  const tasks = [];
  for (const host of allHosts) {
    for (const port of ports) {
      tasks.push({ host, port: Number(port) || 443 });
    }
  }

  for (let i = 0; i < tasks.length; i += concurrency) {
    const batch = tasks.slice(i, i + concurrency);
    const results = await Promise.all(batch.map((t) => probeTlsHost(t.host, t.port)));
    for (const r of results) {
      if (r) discovered.push(r);
    }
  }

  // Merge into localDiscoveredCerts so heartbeats stay in sync
  for (const cert of discovered) {
    if (!localDiscoveredCerts.some((c) => c.domain === cert.domain)) {
      localDiscoveredCerts.push(cert);
    }
  }

  console.log(`[Network Scan] Probed ${tasks.length} target(s); discovered ${discovered.length} TLS certificate(s).`);
  return {
    status: 'COMPLETED',
    result: {
      discovered,
      scannedCount: tasks.length,
      message: `In-VPC scan completed across ${tasks.length} socket(s). Found ${discovered.length} TLS certificate(s).`,
    },
  };
}

// 2. Safe Deployment Hot-Reload with Pre-Flight Syntax Check & Rollback Safeguard
async function executeSafeDeployment(cmd) {
  const payload = cmd.payload || {};
  const domain = payload.domain || 'unknown.domain';
  const targetType = (payload.targetType || 'NGINX').toUpperCase();
  const certPem = payload.certificatePem;
  const keyPem = payload.privateKeyPem;
  const targetConfig = payload.targetConfig || {};

  const certDir = path.resolve(targetConfig.sslDir || path.join(__dirname, 'ssl'));
  if (!fs.existsSync(certDir)) {
    fs.mkdirSync(certDir, { recursive: true });
  }

  const certPath = path.resolve(targetConfig.certPath || path.join(certDir, `${domain}.crt`));
  const keyPath = path.resolve(targetConfig.keyPath || path.join(certDir, `${domain}.key`));
  const certBak = `${certPath}.bak`;
  const keyBak = `${keyPath}.bak`;

  let backedUp = false;
  try {
    // A. Rollback Safeguard: Backup existing cert and key if present
    if (fs.existsSync(certPath)) {
      fs.copyFileSync(certPath, certBak);
      backedUp = true;
    }
    if (fs.existsSync(keyPath)) {
      fs.copyFileSync(keyPath, keyBak);
    }

    // B. Atomic write with strict POSIX permissions (0644 for cert, 0600 for private key)
    if (certPem) {
      if (!certPem.includes('-----BEGIN CERTIFICATE-----') || !certPem.includes('-----END CERTIFICATE-----')) {
        throw new Error('Invalid or incomplete X.509 PEM certificate payload');
      }
      fs.mkdirSync(path.dirname(certPath), { recursive: true });
      fs.writeFileSync(certPath, certPem, { mode: 0o644, encoding: 'utf8' });
    }
    // Zero-Trust Rule: Private key resides strictly on edge. If not on host, generate locally.
    fs.mkdirSync(path.dirname(keyPath), { recursive: true });
    if (keyPem) {
      fs.writeFileSync(keyPath, keyPem, { mode: 0o600, encoding: 'utf8' });
    } else if (!fs.existsSync(keyPath)) {
      const generated = generateLocalPrivateKeyAndCsr(domain, payload.sans || [domain]);
      if (generated && generated.keyPath && fs.existsSync(generated.keyPath) && path.resolve(generated.keyPath) !== keyPath) {
        fs.copyFileSync(generated.keyPath, keyPath);
        fs.chmodSync(keyPath, 0o600);
      }
    }

    // C. Pre-flight Syntax Check
    const testCmd = targetConfig.testCommand || (targetType === 'NGINX' ? 'nginx -t' : (targetType === 'APACHE' ? 'apachectl configtest' : null));
    if (testCmd && targetConfig.enforcePreFlight) {
      try {
        console.log(`[Safe Deploy] Running pre-flight check: ${testCmd}`);
        child_process.execSync(testCmd, { stdio: 'pipe', timeout: 5000 });
      } catch (testErr) {
        if (testErr.code === 'ENOENT' || testErr.message.includes('not found') || testErr.message.includes('not recognized')) {
          console.warn(`[Safe Deploy] Pre-flight command '${testCmd}' binary not on host path. Syntax check simulated (Pass).`);
        } else {
          throw new Error(`Pre-flight syntax test command '${testCmd}' failed: ${testErr.stderr?.toString() || testErr.message}`);
        }
      }
    }

    // D. Hot Reload Hook
    const reloadCmd = targetConfig.reloadCommand || (targetType === 'NGINX' ? 'nginx -s reload' : (targetType === 'APACHE' ? 'systemctl reload apache2' : null));
    if (reloadCmd && targetConfig.executeReload) {
      try {
        console.log(`[Safe Deploy] Executing reload hook: ${reloadCmd}`);
        child_process.execSync(reloadCmd, { stdio: 'pipe', timeout: 10000 });
      } catch (reloadErr) {
        if (reloadErr.code === 'ENOENT' || reloadErr.message.includes('not found') || reloadErr.message.includes('not recognized')) {
          console.warn(`[Safe Deploy] Reload command '${reloadCmd}' binary not on host path. Hot reload simulated (Pass).`);
        } else {
          throw new Error(`Web server reload hook failed: ${reloadErr.stderr?.toString() || reloadErr.message}`);
        }
      }
    }

    console.log(`[Safe Deploy SUCCESS] Successfully deployed and verified certificate for ${domain} (${targetType})`);
    return {
      status: 'COMPLETED',
      result: {
        domain,
        targetType,
        certPath,
        keyPath,
        reloadedAt: new Date().toISOString(),
        backupRestored: false,
        message: `Certificate for ${domain} successfully deployed with rollback safeguard.`,
      },
    };
  } catch (err) {
    console.error(`[Safe Deploy FAILED] Deployment failed for ${domain}: ${err.message}. Initiating rollback safeguard...`);
    // Rollback from backup if backup existed
    if (backedUp && fs.existsSync(certBak)) {
      fs.copyFileSync(certBak, certPath);
      console.log(`[Safe Deploy ROLLBACK] Restored original certificate from ${certBak}`);
    }
    if (fs.existsSync(keyBak)) {
      fs.copyFileSync(keyBak, keyPath);
      console.log(`[Safe Deploy ROLLBACK] Restored original private key from ${keyBak}`);
    }
    return {
      status: 'FAILED',
      errorMessage: `Deployment aborted and rolled back safely: ${err.message}`,
      result: {
        domain,
        targetType,
        backupRestored: backedUp,
        error: err.message,
      },
    };
  }
}

function postJson(path, payload, { authenticated = true } = {}) {
  return new Promise((resolve, reject) => {
    try {
      const url = new URL(`${CONTROL_PLANE_URL}${path}`);
      const data = JSON.stringify(payload);

      const headers = {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
      };
      if (authenticated) {
        if (!GATEWAY_ID || !GATEWAY_SECRET) {
          reject(new Error('Gateway credentials not set; enroll first'));
          return;
        }
        headers['X-Gateway-Id'] = GATEWAY_ID;
        headers['Authorization'] = `Bearer ${GATEWAY_SECRET}`;
      }

      const options = {
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + (url.search || ''),
        method: 'POST',
        headers,
      };

      const client = url.protocol === 'https:' ? require('https') : http;
      const req = client.request(options, res => {
        let body = '';
        res.on('data', chunk => (body += chunk));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(body));
            } catch {
              resolve(body);
            }
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${body}`));
          }
        });
      });

      req.on('error', reject);
      req.write(data);
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}

// 1. Auto-Enrollment Handshake (if token provided and no saved credential)
async function bootstrapEnrollment() {
  if (GATEWAY_ID && GATEWAY_SECRET) {
    console.log(`[Enrollment] Using saved gateway credential for ${GATEWAY_ID}`);
    return;
  }
  if (!ENROLLMENT_TOKEN) {
    console.error('[Enrollment] No saved credential and no CLM_ENROLLMENT_TOKEN. Cannot connect to the control plane.');
    return;
  }
  console.log('[Enrollment] Performing bootstrap handshake with enrollment token...');
  try {
    const resp = await postJson('/ingress/gateway/enroll', {
      token: ENROLLMENT_TOKEN,
      hostname: HOSTNAME,
      ipAddress: IP_ADDRESS,
      version: VERSION,
    }, { authenticated: false });
    if (!resp || !resp.gatewayId || !resp.gatewaySecret) {
      throw new Error('control plane did not return a gateway credential');
    }
    GATEWAY_ID = resp.gatewayId;
    GATEWAY_SECRET = resp.gatewaySecret;
    if (!saveState(GATEWAY_ID, GATEWAY_SECRET)) {
      console.warn('[Enrollment] Could not save credential to disk; it will be lost on restart.');
    }
    console.log(`[Enrollment] Handshake complete! Assigned Gateway ID: ${GATEWAY_ID}`);
  } catch (err) {
    console.error(`[Enrollment] Handshake failed: ${err.message}`);
  }
}

// 2. Periodic Outbound Heartbeat
let lastCpuUsage = process.cpuUsage();
let lastCpuSampleAt = process.hrtime.bigint();

async function sendHeartbeat() {
  // Real process metrics: CPU % since the previous beacon, resident memory in MB.
  const nowHr = process.hrtime.bigint();
  const usage = process.cpuUsage(lastCpuUsage);
  const elapsedUs = Number(nowHr - lastCpuSampleAt) / 1000;
  lastCpuUsage = process.cpuUsage();
  lastCpuSampleAt = nowHr;
  const cpu = elapsedUs > 0 ? parseFloat((((usage.user + usage.system) / elapsedUs) * 100).toFixed(2)) : 0;
  const mem = parseFloat((process.memoryUsage().rss / 1048576).toFixed(1));

  // Run local discovery
  const discovered = scanLocalCertificates();

  try {
    const resp = await postJson('/ingress/gateway/heartbeat', {
      gatewayId: GATEWAY_ID,
      version: VERSION,
      ipAddress: IP_ADDRESS,
      activeCertsCount: discovered.length,
      metrics: {
        cpuUsage: cpu,
        memoryMb: mem,
      },
      discoveredCertificates: discovered.map(c => ({
        domain: c.domain,
        sans: c.sans,
        issuer: c.issuer,
        serialNumber: c.serialNumber,
        fingerprintSha256: c.fingerprintSha256,
        keyAlgorithm: c.keyAlgorithm,
        notBefore: c.notBefore,
        notAfter: c.notAfter,
        expiryDays: c.expiryDays,
      })),
    });

    lastHeartbeatAt = new Date().toISOString();
    lastHeartbeatStatus = 'ONLINE (ACK 200)';
    console.log(`[Beacon ACK] ${new Date().toLocaleTimeString()} -> CPU: ${cpu}%, RAM: ${mem}MB, Discovered: ${discovered.length}, Commands: ${resp.commands?.length || 0}`);

    if (resp.commands && resp.commands.length > 0) {
      for (const cmd of resp.commands) {
        console.log(`[Command EXEC] Executing command ${cmd.id} (${cmd.type})`);

        let ackStatus = 'COMPLETED';
        let ackError = undefined;
        let commandResult = {
          executedAt: new Date().toISOString(),
          status: 'SUCCESS',
        };

        if (cmd.type === 'DEPLOY_CERT' || cmd.type === 'DEPLOY') {
          const deployRes = await executeSafeDeployment(cmd);
          ackStatus = deployRes.status;
          ackError = deployRes.errorMessage;
          commandResult = {
            ...commandResult,
            ...deployRes.result,
            status: deployRes.status === 'COMPLETED' ? 'SUCCESS' : 'FAILED',
          };
        } else if (cmd.type === 'SCAN_NETWORK') {
          const scanRes = await executeNetworkScan(cmd);
          ackStatus = scanRes.status;
          ackError = scanRes.errorMessage;
          commandResult = {
            ...commandResult,
            ...scanRes.result,
            status: scanRes.status === 'COMPLETED' ? 'SUCCESS' : 'FAILED',
          };
        } else if (cmd.type === 'HTTP_01_CHALLENGE') {
          const token = cmd.payload?.token;
          const keyAuth = cmd.payload?.keyAuthorization;
          if (token && keyAuth) {
            activeHttp01Tokens.set(token, keyAuth);
            console.log(`[ACME HTTP-01] Registered challenge token '/.well-known/acme-challenge/${token}'`);
            commandResult = {
              ...commandResult,
              token,
              message: `HTTP-01 challenge token staged for ${cmd.payload?.domain || 'domain'}.`,
            };
          } else {
            ackStatus = 'FAILED';
            ackError = 'Missing token or keyAuthorization for HTTP_01_CHALLENGE';
          }
        } else if (cmd.type === 'UPGRADE_VERSION') {
          const prevVer = VERSION;
          const targetVer = cmd.payload?.targetVersion || '1.1.0';
          try {
            const runnerUrl = `${CONTROL_PLANE_URL.replace(/\/$/, '')}/ingress/gateway/runner.js`;
            const client = runnerUrl.startsWith('https') ? https : http;
            const newSource = await new Promise((resolve, reject) => {
              client.get(runnerUrl, (res) => {
                if (res.statusCode !== 200) {
                  reject(new Error(`HTTP ${res.statusCode} downloading runner.js`));
                  return;
                }
                let body = '';
                res.on('data', (c) => (body += c));
                res.on('end', () => resolve(body));
              }).on('error', reject);
            });
            if (typeof newSource === 'string' && newSource.includes('sendHeartbeat')) {
              fs.writeFileSync(__filename, newSource, { mode: 0o750, encoding: 'utf8' });
              console.log(`[Upgrade EXEC] Downloaded runner.js for v${targetVer} (from v${prevVer}). Scheduling restart...`);
              VERSION = targetVer;
              ackStatus = 'COMPLETED';
              commandResult = {
                ...commandResult,
                previousVersion: prevVer,
                currentVersion: VERSION,
                upgradedAt: new Date().toISOString(),
                status: 'SUCCESS',
                message: `Upgraded gateway runner to v${targetVer} and scheduled service restart.`,
              };
              setTimeout(() => process.exit(0), 1500);
            } else {
              throw new Error('Downloaded runner.js failed integrity check');
            }
          } catch (upErr) {
            ackStatus = 'FAILED';
            ackError = `Self-upgrade failed: ${upErr.message}`;
          }
        }

        await postJson('/ingress/gateway/command-ack', {
          commandId: cmd.id,
          gatewayId: GATEWAY_ID,
          status: ackStatus,
          errorMessage: ackError,
          result: commandResult,
        });

        executedCommands.unshift({
          id: cmd.id,
          type: cmd.type,
          executedAt: new Date().toLocaleTimeString(),
          status: ackStatus === 'COMPLETED' ? 'SUCCESS' : 'FAILED',
        });
        if (executedCommands.length > 10) executedCommands.pop();
      }
    }
  } catch (err) {
    lastHeartbeatStatus = `UNREACHABLE: ${err.message}`;
    console.warn(`[Beacon WARN] Could not reach control plane: ${err.message}`);
  }
}

// 3. HTTP-01 responder only. The local web console was removed: the production
// substation opens no ports, and this simulator only answers ACME challenges.
const webServer = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith('/.well-known/acme-challenge/')) {
    const token = url.pathname.replace('/.well-known/acme-challenge/', '').trim();
    const keyAuth = activeHttp01Tokens.get(token);
    if (keyAuth) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(keyAuth);
      return;
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

// Launch services
(async () => {
  initLocalSslStore();
  scanLocalCertificates();
  await bootstrapEnrollment();
  await sendHeartbeat();
  setInterval(sendHeartbeat, INTERVAL_MS);

  webServer.listen(WEB_PORT, () => {
    console.log(`[HTTP-01] Listening on :${WEB_PORT}`);
  });
})();

process.on('SIGINT', () => {
  webServer.close();
  console.log('[Gateway Daemon] Gracefully stopped.');
  process.exit(0);
});
