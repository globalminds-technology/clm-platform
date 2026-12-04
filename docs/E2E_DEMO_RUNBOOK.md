# CLM Platform: End-to-End VPC Gateway Demo Runbook

This runbook documents the verified **success path** for demonstrating the complete Zero-Trust Certificate Lifecycle Management flow:
**Launch Gateway → Auto-Create VPC Cert → Scan VPC → Renew → Auto-Deploy → Verify on EC2**.

---

## Architecture Flow

```mermaid
flowchart LR
    TP["Tenant Portal (UI)"] -->|"1. Provision t3.micro"| BE["Control Plane API"]
    BE -->|"2. AWS CloudFormation"| EC2["Customer VPC EC2 (Gateway v1.1.0)"]
    EC2 -->|"3. 30s Beacon + Scan VPC"| BE
    BE -->|"4. Renew (Internal CA / Let's Encrypt)"| BE
    BE -->|"5. DEPLOY_CERT Command"| EC2
    EC2 -->|"6. Write .crt (0644) & .key (0600)"| DISK["/etc/ssl/certs & /etc/ssl/private"]
```

---

## Prerequisites
- **AWS Account** with Cross-Account IAM Role (`CLM-SatelliteGateway-InstanceRole` / provisioner role), **VPC ID**, and **Subnet ID**.
- **Tenant Portal** logged in as `TENANT_ADMIN` or `DEVOPS_ENGINEER`.
- *(Optional for public domains)* A CA connected under **Integrations** (e.g., `Let's Encrypt ACME`).

---

## Step 1: Launch the Satellite Gateway in Your VPC
1. In **Tenant Portal → Gateways**, click **+ Enroll / Deploy Gateway**.
2. Select **Automated Cloud Provisioning (AWS CloudFormation)**.
3. Fill in:
   - **Gateway Name:** e.g. `Gateway-01`
   - **Region:** e.g. `us-east-1`
   - **AWS Account ID, IAM Role ARN, VPC ID, Subnet ID**
   - **EC2 Instance Type:** Keep **`t3.micro`** (Free Tier eligible).
4. Click **Deploy Gateway Directly into VPC**.
5. Wait ~60–120 seconds for CloudFormation to finish and the first 30-second heartbeat to arrive.
   - During bootstrap, `install.sh` automatically installs the **`v1.1.0`** gateway daemon and creates a self-signed test certificate (`app.vpc.internal`, 365 days) listening on port **`443`** (`clm-test-tls.service`).
6. Confirm the gateway shows **`ONLINE`** in **Gateways**.

---

## Step 2: Check the Initial Certificate & Scan VPC
*(Optional — to show the "before" state during a live demo, open **AWS Console → EC2 → Connect → SSM Session Manager** on the gateway instance and run:)*

```bash
echo | openssl s_client -connect localhost:443 2>/dev/null | openssl x509 -noout -subject -dates -serial
```
**Expected output:**
```text
subject=CN=app.vpc.internal
notBefore=...
notAfter=... (365 days)
serial=<INITIAL_SERIAL>
```

Now discover it from the **Tenant Portal**:
1. Open **Gateways → `Gateway-01`** and click **`Scan VPC Now`**.
2. Wait ~30 seconds for the next heartbeat (`SCAN_NETWORK` probes the VPC subnet on port `443`).
3. Go to **Certificates** (click **Sync DB** if needed) — **`app.vpc.internal`** will appear in your inventory with `365 days` remaining and **Self-Signed** issuer.

---

## Step 3: Renew the Certificate
1. In **Certificates**, select **`app.vpc.internal`**.
2. Click **`Renew Certificate`** (bottom CTA).
3. In the Renew modal:
   - Notice the **Private VPC Domain Detected** banner — `.internal` domains automatically select **`CLM Internal Private CA`** (no public DNS-01 challenge required).
   - *(For real public domains like `app.yourdomain.com`, select your **Let's Encrypt / DigiCert** CA and DNS-01 provider.)*
4. Click **`Approve & Issue Certificate`**.
5. Confirm in the Tenant Portal UI:
   - **Issuer** updates to **`CLM Internal Private CA`**.
   - **Days Remaining** updates to **`90 days`**.
   - A **new Serial Number** and **SHA-256** fingerprint appear.
   - Clicking **`PEM Bundle`** downloads the real `.pem` certificate.

---

## Step 4: Verify Zero-Trust Deployment on EC2
Within ~30 seconds of renewal, the backend automatically dispatches a signed `DEPLOY_CERT` command to your gateway.

Run these demo verification commands in **EC2 → Connect → SSM Session Manager**:

1. **Confirm the gateway received and executed `DEPLOY_CERT`:**
   ```bash
   sudo journalctl -u clm-gateway -n 25 --no-pager
   ```
   **Look for:**
   ```text
   [Command EXEC] Executing command ... (DEPLOY_CERT)
   [Safe Deploy SUCCESS] Successfully deployed and verified certificate for app.vpc.internal (NGINX)
   ```

2. **Confirm the certificate and private key files on disk (with strict POSIX permissions):**
   ```bash
   ls -la /etc/ssl/certs/app.vpc.internal.crt /etc/ssl/private/app.vpc.internal.key
   ```
   **Expected:**
   - `/etc/ssl/certs/app.vpc.internal.crt` with `-rw-r--r--` (`0644`)
   - `/etc/ssl/private/app.vpc.internal.key` with `-rw-------` (`0600`)

3. **Confirm the deployed certificate's issuer, dates, and serial match the Tenant Portal UI:**
   ```bash
   openssl x509 -in /etc/ssl/certs/app.vpc.internal.crt -noout -issuer -dates -serial
   ```
   **Expected:**
   ```text
   issuer=CN=CLM Internal Private CA, O=CLM Platform
   notBefore=...
   notAfter=... (90 days)
   serial=<NEW_SERIAL_MATCHING_PORTAL>
   ```

---

## Step 5: Useful Demo Commands Quick Reference

| Purpose | Command (Run on Gateway EC2) |
| :--- | :--- |
| Watch live gateway heartbeats & commands | `sudo journalctl -u clm-gateway -f` |
| Check last 25 gateway log lines | `sudo journalctl -u clm-gateway -n 25 --no-pager` |
| Inspect live port `443` test cert | `echo \| openssl s_client -connect localhost:443 2>/dev/null \| openssl x509 -noout -subject -dates -serial` |
| Inspect deployed cert on disk | `openssl x509 -in /etc/ssl/certs/app.vpc.internal.crt -noout -issuer -dates -serial` |
| Check deployed `.crt` & `.key` permissions | `ls -la /etc/ssl/certs/app.vpc.internal.crt /etc/ssl/private/app.vpc.internal.key` |
| Upgrade an older EC2 gateway to latest `runner.js` | `sudo curl -fsSL "https://clm-platform-wlft.onrender.com/api/v1/ingress/gateway/runner.js" -o /opt/clm-gateway/gateway.js && sudo systemctl restart clm-gateway.service` |

---

## Step 6: Post-Demo Cost Cleanup
When finished with the demo:
1. In **AWS Console → EC2 → Instances**, **Stop** (to pause hourly compute) or **Terminate** the gateway instance (or delete its CloudFormation stack in **CloudFormation → Stacks**).
2. In **Tenant Portal → Gateways**, click **Delete Gateway** to clean up the registration.
