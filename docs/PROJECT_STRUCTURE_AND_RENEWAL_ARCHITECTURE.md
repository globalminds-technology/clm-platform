# Certificate Lifecycle Management (CLM) Platform
## Complete Architecture, Tech Stack, Execution Flow & Certificate Renewal In-Depth Guideo

---

## 1. Executive Summary & Project Purpose

The **CLM (Certificate Lifecycle Management) Platform** is an enterprise multi-tenant SaaS application designed to eliminate TLS/SSL outages, automate PKI compliance, and manage certificate lifecycles across diverse infrastructure (Cloud APIs, AWS ALB/ACM, Kubernetes, on-premise NGINX/Apache web servers, and private VPC networks).

### Why this project exists:
1. **Preventing Outages**: Expired TLS/SSL certificates cause catastrophic downtime for critical internal and customer-facing services.
2. **Zero-Trust Private VPC Support**: Most modern architectures host services in private VPCs with no public inbound ingress. CLM solves this via an **outbound-only Satellite Gateway daemon**.
3. **Multi-Tenancy & Compliance**: Strict data isolation with PostgreSQL Row-Level Security (RLS) ensures enterprise tenants cannot view or manipulate each other's certificates, keys, or audit ledgers.

---

## 2. Complete Project Structure

The project is structured as an enterprise **Monorepo** powered by **Turborepo** and **pnpm workspaces**:

```
CLM/
├── clm-platform/
│   ├── apps/
│   │   ├── backend/                 # NestJS Control Plane & REST API (:4000)
│   │   │   ├── src/
│   │   │   │   ├── modules/
│   │   │   │   │   ├── certificates/        # Discovery, CA driver (ACME/Private CA), orders, key-gen
│   │   │   │   │   ├── gateways/            # Gateway enrollment, heartbeat, command dispatching & acks
│   │   │   │   │   ├── lifecycle-scheduler/ # Autonomous cron/watchdog for auto-renewals & health
│   │   │   │   │   ├── cloud-accounts/      # AWS / Cloud IAM role integrations
│   │   │   │   │   ├── audit-logs/          # Immutable compliance ledger
│   │   │   │   │   ├── tenants/             # Tenant provisioning & subscription management
│   │   │   │   │   └── users/               # RBAC & user management
│   │   │   │   ├── shared/
│   │   │   │   │   ├── auth/                # JWT & API authentication guards
│   │   │   │   │   ├── crypto/              # Envelope encryption (KMS/AES-256-GCM) & CSR generators
│   │   │   │   │   ├── database/            # Neon / PostgreSQL connection pool
│   │   │   │   │   ├── tenancy/             # Tenant context & PostgreSQL Row-Level Security (RLS)
│   │   │   │   │   └── mail/                # Resend / SMTP alert dispatchers
│   │   │   │   ├── app.module.ts
│   │   │   │   └── main.ts
│   │   ├── gateway/                 # Go (Golang) Satellite Gateway Daemon
│   │   │   ├── cmd/gateway/main.go  # Daemon entry point (long-polling worker)
│   │   │   ├── internal/
│   │   │   │   ├── client/          # Outbound HTTPS client communicating with control plane
│   │   │   │   ├── config/          # Token, endpoint, and local environment configs
│   │   │   │   ├── deployer/        # AWS ACM / ALB deployer & local file bind modules
│   │   │   │   └── scanner/         # Internal subnet / CIDR TLS discovery scanner
│   │   │   ├── scripts/install.sh   # One-line curl installation script for customer VMs
│   │   │   └── Dockerfile           # Gateway container definition
│   │   ├── tenant-portal/           # Customer Frontend (Vite + React + Tailwind + Lucide) (:3000)
│   │   │   └── src/                 # Dashboard, Cert inventory, Auto-renewal toggles, Gateway enrollment
│   │   └── admin-portal/            # Platform Operator SuperAdmin Dashboard (:3001)
│   │       └── src/                 # Tenant limits, billing tier enforcement, global health
│   ├── packages/
│   │   ├── shared-types/            # Canonical TypeScript types & interfaces (Certs, Gateways, DTOs)
│   │   ├── api-client/              # Generated strongly typed HTTP client for portals
│   │   ├── ui/                      # Shared reusable UI component library
│   │   └── config/                  # Shared ESLint, Prettier, and TSConfig rules
│   ├── infra/
│   │   ├── cloudformation/          # Automated AWS CFN templates for VPC gateway deployment
│   │   └── docker/                  # Local PostgreSQL, Redis, and service containerization
│   ├── docs/                        # Architecture guides, ER diagrams, deployment manuals
│   ├── package.json
│   ├── pnpm-workspace.yaml
│   └── turbo.json
```

---

## 3. Tech Stack Breakdown & Why Each Technology is Used

| Component / Layer | Technology | Why It Is Used |
| :--- | :--- | :--- |
| **Monorepo Engine** | **Turborepo + pnpm** | Guarantees high-speed incremental builds, strict package caching, shared code across backend and frontends, and zero dependency duplication across apps. |
| **Backend / Control Plane** | **NestJS (Node.js/TypeScript)** | Enterprise-grade modular architecture (controllers, services, repositories, modules). Native dependency injection makes decoupling CA integrations, cloud providers, and databases clean and testable. |
| **Satellite Gateway** | **Go (Golang)** | Static single-binary compilation with zero OS dependencies. Runs with minimal memory (<20MB) on customer EC2/Linux VMs. Excels at concurrent network I/O, TLS probing, and AWS SDK operations. |
| **Database** | **PostgreSQL / Neon (with RLS)** | ACID compliance with native **Row-Level Security (RLS)**. Ensures strict logical tenant isolation where queries are executed inside `SET LOCAL app.current_tenant_id = 'tenant-uuid'`. |
| **Frontend Portals** | **React 18 + Vite + Tailwind CSS** | Blazing-fast HMR, sub-millisecond build times, lightweight bundle sizes, and responsive styling. |
| **Cryptography & Security** | **Node.js `crypto` + `@aws-sdk` + AES-256-GCM** | In-flight and at-rest envelope encryption. Private keys and sensitive tokens are encrypted using AES-256-GCM before database insertion. |
| **Certificate Authority (CA)** | **ACME Protocol (Let's Encrypt) & Private CA Mock/Driver** | Supports automated, RFC 8555-compliant public SSL certificates via DNS-01/HTTP-01 validation, as well as enterprise internal PKI authorities. |
| **Network & Transport** | **Outbound-only HTTPS (Port 443) / WSS** | Bypasses complex enterprise firewalls. The satellite gateway pulls tasks outward to avoid requiring customer infosec teams to open inbound firewall ports. |

---

## 4. End-to-End System Architecture

```mermaid
flowchart TB
    subgraph Users["Customer & Operator Access"]
        TP["Tenant Web Portal\n(Vite/React :3000)"]
        AP["Admin SuperPortal\n(Vite/React :3001)"]
    end

    subgraph SaaS["Central CLM SaaS Control Plane"]
        API["NestJS Backend Control Plane (:4000)"]
        SCHED["Autonomous Lifecycle\nScheduler Engine"]
        CADRIVER["CA Driver Engine\n(ACME / Let's Encrypt / Private CA)"]
        DB[("PostgreSQL Database\n(with Tenant RLS)")]
        KMS["Encryption & Key Management\n(AES-256-GCM / Cloud KMS)"]
    end

    subgraph CustomerVPC["Customer Private AWS VPC / On-Premise Network"]
        GW["Go Satellite Gateway Daemon\n(EC2 / EKS Outbound-Only)"]
        ACM["AWS Certificate Manager (ACM)"]
        ALB["Application Load Balancer (ALB)"]
        LOCAL["Local Web Servers (NGINX / Apache)"]
    end

    TP -->|HTTPS / REST| API
    AP -->|HTTPS / REST| API
    API <--> DB
    API <--> KMS
    API <--> CADRIVER
    SCHED -->|Evaluates Every 30s| DB
    SCHED -->|Triggers Expirations & Renewals| API

    %% Outbound Gateway communication
    GW -->|1. Outbound Poll / Commands\n(HTTPS Port 443)| API
    API -->>|2. Deliver Signed Deployment Task| GW
    GW -->|3. Import Certificate| ACM
    GW -->|4. Bind New Cert to Listener| ALB
    GW -->|5. Reload Config| LOCAL
    GW -->|6. ACK Success/Failure| API
```

---

## 5. Complete Application Flow

### 1. Gateway Enrollment Flow
1. **Token Generation**: The tenant admin creates a gateway in the Tenant Portal. A unique, secure enrollment token (e.g., `clm_enroll_xxx`) is generated and hashed in the database.
2. **Customer Deployment**: The customer runs the one-line install script on an EC2 instance in their VPC:
   ```bash
   curl -sSL https://get.clm-platform.com/install.sh | bash -s -- --token clm_enroll_xxxxxx
   ```
3. **Handshake & Mutual Trust**: The Go daemon starts, calls `POST /api/v1/gateways/enroll`, exchanges its token for a persistent session credential, and starts sending heartbeats every 10–30 seconds.

### 2. TLS Discovery & Monitoring Flow
1. **Live Probing**: The platform can execute live TLS probes (`tls.connect`) across public or internal endpoints.
2. **Status Determination**: Extracts `valid_from`, `valid_to`, `issuer`, `subjectaltname`, and key algorithm. Computes `daysRemaining`.
3. **Threshold Alerts**: Categorizes status into `ACTIVE`, `EXPIRING_SOON` (<30 days), or `EXPIRED`.

---

## 6. Certificate Renewal: What, Why & How It Is Done (With Example)

### What Certificates Are Renewed?
1. **Public Edge Certificates**: Custom customer domain certificates installed on reverse proxies, CDNs, or load balancers (e.g., `api.example.com`).
2. **Private VPC / Internal Certificates**: Internal microservice endpoints (e.g., `payment-service.internal.vpc`) running behind AWS ALBs or internal NGINX servers.
3. **Wildcard & Multi-Domain SAN Certificates**: Certificates protecting multiple subdomains (`*.prod.company.com`).

---

### Why Certificates Are Renewed Automatically
- Standard public TLS certificates issued by CAs (Let's Encrypt, DigiCert, Sectigo) have a maximum lifetime of **90 to 397 days**.
- If a certificate expires, web browsers, API clients, and mobile apps immediately block all connections with security warnings (`ERR_CERT_DATE_INVALID`), leading to service downtime and business loss.
- Manual renewal is error-prone: DevOps engineers often forget to update certificates, fail to copy the private key correctly, or forget to reload the web server daemon.

---

### Step-by-Step Technical Renewal Flow

The platform supports both **Manual 1-Click Renewal** and **Autonomous Scheduler-Driven Auto-Renewal**:

```mermaid
sequenceDiagram
    autonumber
    actor DevOps as Customer DevOps Engineer
    participant Sched as Lifecycle Watchdog Engine
    participant CertSvc as CertificatesService (NestJS)
    participant CA as CA Driver (ACME / Let's Encrypt)
    participant DB as PostgreSQL (RLS)
    participant GW as Satellite Gateway (Go Daemon in VPC)
    participant Cloud as AWS ACM / ALB / Local NGINX

    alt Scheduled Auto-Renewal (Autonomous)
        Sched->>DB: Query certificates WHERE auto_renew=true AND not_after <= NOW() + 30 days
        DB-->>Sched: Returns expiring certificate list
        Sched->>CertSvc: renewCertificate(tenantId, certId)
    else Manual 1-Click Renewal
        DevOps->>CertSvc: POST /api/v1/certificates/:id/renew
    end

    CertSvc->>CertSvc: Generate new 2048-bit RSA / ECDSA Keypair & CSR
    CertSvc->>CA: Submit Order with CSR & Trigger Validation (DNS-01 / HTTP-01)
    CA-->>CertSvc: Issue signed x509 Certificate PEM + Chain
    CertSvc->>DB: Update Certificate record (validity, serial number, status = 'ACTIVE')
    
    opt Gateway is Assigned to Certificate
        CertSvc->>DB: Enqueue 'DEPLOY_CERTIFICATE' command in gateway queue
        GW->>CertSvc: Outbound Poll / Heartbeat (Any pending commands?)
        CertSvc-->>GW: Deliver Command: Cert PEM, Private Key, Target Config
        GW->>Cloud: Import to ACM / Write to /etc/ssl & execute reloadCommand
        Cloud-->>GW: Deployment succeeded
        GW->>CertSvc: POST /api/v1/gateways/commands/:cmdId/ack (SUCCESS)
    end

    CertSvc->>DB: Write Immutable Audit Log (AuditAction.CERT_RENEWED)
```

---

### Detailed Code Walkthrough: How Renewal is Done

#### 1. Autonomous Watchdog Evaluation (`lifecycle-scheduler.service.ts`)
The scheduler runs every 30 seconds across all tenants:
```typescript
const expiringCertsRes = await client.query(`
  SELECT c.id, c.tenant_id, c.domain, c.renew_before_days, c.not_after
  FROM certificates c
  WHERE c.auto_renew = true
    AND c.status != 'REVOKED'
    AND c.not_after <= NOW() + (COALESCE(c.renew_before_days, 30) || ' days')::interval;
`);

for (const cert of expiringCertsRes.rows) {
  await this.certificatesService.renewCertificate(cert.tenant_id, cert.id, {
    validationMethod: ValidationMethod.DNS_01,
  });
}
```

#### 2. Key Generation, CA Ordering & Gateway Dispatch (`certificates.service.ts`)
```typescript
// 1. Generate new CSR and private key
const { csrPem, privateKeyPem } = await this.cryptoService.generateCsr({
  domain: cert.domain,
  sanList: cert.sanList || [],
  keyAlgorithm: cert.keyAlgorithm || 'RSA_2048',
});

// 2. Submit CSR to CA Driver (ACME / Let's Encrypt / Private CA)
const issuedCert = await this.caDriverService.orderCertificate({
  domain: cert.domain,
  sans: cert.sanList,
  csrPem,
  contactEmail: tenant.billingEmail,
});

// 3. Update database record with new expiration dates
const updated = await this.certificatesRepository.renew(tenantId, id);

// 4. If assigned to an internal VPC Gateway, dispatch automated deployment
if (updated.gatewayId) {
  await this.gatewaysService.dispatchDeployCommand(tenantId, updated.gatewayId, {
    certificateId: updated.id,
    domain: updated.domain,
    certificatePem: issuedCert.certificatePem,
    privateKeyPem: privateKeyPem,
    targetType: 'ACM', // or 'NGINX'
    targetConfig: {
      region: 'us-east-1',
      albListenerArn: 'arn:aws:elasticloadbalancing:...',
    },
  });
}
```

#### 3. Satellite Gateway Deployment Execution in Go (`acm_deployer.go`)
```go
func (d *ACMDeployer) Deploy(ctx context.Context, cmd *DeployCertificateCommand) error {
    // 1. Import Certificate into AWS Certificate Manager
    importOutput, err := d.acmClient.ImportCertificate(ctx, &acm.ImportCertificateInput{
        Certificate:      []byte(cmd.CertificatePem),
        PrivateKey:       []byte(cmd.PrivateKeyPem),
        CertificateChain: []byte(cmd.ChainPem),
    })
    if err != nil {
        return fmt.Errorf("failed to import certificate to ACM: %w", err)
    }

    // 2. Bind new certificate to the target ALB Listener
    _, err = d.elbv2Client.ModifyListener(ctx, &elasticloadbalancingv2.ModifyListenerInput{
        ListenerArn:  aws.String(cmd.TargetConfig.ALBListenerArn),
        Certificates: []types.Certificate{{CertificateArn: importOutput.CertificateArn}},
    })
    return err
}
```

---

### Concrete Example: Renewing `api.internal.corp.com`

Let us trace a real-world scenario:

1. **State Before Renewal**:
   - **Domain**: `api.internal.corp.com`
   - **Current Expiration**: `2026-11-25T00:00:00Z` (Expiring in 6 days)
   - **Auto-Renew Threshold**: `30 days`
   - **Deployment Target**: AWS ALB in Private VPC `vpc-018f92`
   - **Assigned Gateway**: `gw-prod-aws-satellite`

2. **Trigger**:
   - The `LifecycleSchedulerService` runs its 30-second interval check.
   - It identifies that `2026-11-25` is less than `NOW() + 30 days`.

3. **Execution**:
   - The backend generates a fresh 2048-bit RSA private key and CSR for `api.internal.corp.com`.
   - The CA Driver requests certificate issuance and receives the signed certificate valid for another 90 days.
   - The backend records the new expiration date (`2027-02-23`) and sets status to `ACTIVE`.
   - The backend pushes a `DEPLOY_CERTIFICATE` command to the gateway queue.

4. **VPC Deployment**:
   - The Go gateway inside VPC `vpc-018f92` pulls the task via its outbound heartbeat.
   - The gateway calls AWS ACM `ImportCertificate`, producing ARN `arn:aws:acm:us-east-1:123456789012:certificate/3c5b9...`.
   - The gateway modifies the ALB listener (`ModifyListener`) to apply the new certificate ARN.
   - Zero downtime: The ALB performs graceful zero-interruption TLS socket rotation.
   - The gateway sends an ACK back to the control plane.
   - The audit log records:
     ```json
     {
       "action": "CERT_RENEWED",
       "actor": "system-scheduler",
       "metadata": {
         "domain": "api.internal.corp.com",
         "newNotAfter": "2027-02-23T00:00:00Z",
         "dispatchedToGateway": "gw-prod-aws-satellite",
         "status": "SUCCESS"
       }
     }
     ```
