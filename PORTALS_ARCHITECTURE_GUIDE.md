# CLM Platform Architecture & Screen-by-Screen Guide

This document provides a comprehensive, screen-by-screen breakdown of all modules and pages across the **3 Primary Portals** of the CLM Platform, plus the underlying **Edge Gateway Daemon**.

---

## Architectural Hierarchy Overview

```
                                ┌────────────────────────────────────────────────────────┐
                                │             CLM Central Control Plane                  │
                                │   - NestJS Microservices     - PostgreSQL + RLS        │
                                │   - Redis Scheduler          - Keycloak Identity (SSO) │
                                │   - Zero Private Keys Stored                           │
                                └───────────────────────────┬────────────────────────────┘
                                                            │
               ┌────────────────────────────────────────────┼────────────────────────────────────────────┐
               ▼                                            ▼                                            ▼
    ┌──────────────────────┐                     ┌──────────────────────┐                     ┌──────────────────────┐
    │ 1. Super Admin       │                     │ 2. SaaS Controller   │                     │ 3. Tenant Portal     │
    │    Portal            │                     │    Portal            │                     │    (Customer Hub)    │
    │                      │                     │                      │                     │                      │
    │ Platform & TechOps   │                     │ Business & Billing   │                     │ Customer DevOps      │
    └──────────────────────┘                     └──────────────────────┘                     └──────────┬───────────┘
                                                                                                         │ Manages
                                                                                                         ▼
                                                                                              ┌──────────────────────┐
                                                                                              │  CLM Edge Gateway    │
                                                                                              │  (Customer VPC / DC) │
                                                                                              │  - POSIX 0600 Keys   │
                                                                                              │  - Web Server Hooks  │
                                                                                              └──────────────────────┘
```

---

## 1. Super Admin Portal (`apps/super-admin`)

* **Primary Users**: Platform Operations, SREs, Cloud Infrastructure Engineers.
* **Role**: Tech Ops, cloud endpoint credentials, multi-tenant fleet health, and commercial CA purchasing pools.
* **Theme & Layout**: Tech Ops Blue (`from-blue-600 to-indigo-700`), `@clm/ui` `<Sidebar />` + `<TopHeader />` on `bg-[#F4F6FB]`.

### Persistent Banner: Zero-Trust Cryptographic Separation
* **Purpose**: Displays live proof that the central database holds **0 private keys** and that cryptographic workloads remain isolated in customer edge environments.

---

### Module 1.1: Fleet Gateways (`activeTab === 'fleet'`)
* **Path**: `src/features/fleet/components/FleetView.tsx`
* **Use Case**: Real-time cross-tenant monitoring of every deployed satellite gateway daemon.
* **Features**:
  * **Telemetry Table**: Tracks Gateway Hostname, IP address, Cloud Provider badge (`AWS`, `GCP`, `AZURE`, `ON_PREM_VM`), Status (`ONLINE` / `OFFLINE`), Runtime Version (`v1.2.0`), Roundtrip Latency (ms), and Managed Certificate count.
  * **Ping Probe Action**: Sends an on-demand latency probe to check daemon responsiveness.

---

### Module 1.2: Cloud Endpoints (`activeTab === 'cloud-endpoints'`)
* **Path**: `src/features/cloud/components/CloudEndpointsView.tsx`
* **Use Case**: Management of cloud provider cross-account IAM role assumptions for automated certificate deployments and DNS challenges.
* **Features**:
  * **Cloud Accounts Grid**: Displays Account Identifier, Provider badge, Role ARN / GCP Service Account email, target cloud region, and active endpoint counts.
  * **Role Validation**: Verifies that the platform has valid cross-account STS assume-role permissions.

---

### Module 1.3: On-Premises VMs (`activeTab === 'on-prem'`)
* **Path**: `src/features/onprem/components/OnPremView.tsx`
* **Use Case**: Datacenter connectivity for financial, healthcare, or government networks.
* **Features**:
  * **Datacenter Cards**: Lists datacenter names, internal Subnet CIDR blocks (e.g., `172.16.0.0/16`), Bastion SSH host endpoints, and active virtual satellite runtime counters.

---

### Module 1.4: CA Purchasing Pools (`activeTab === 'ca-vendors'`)
* **Path**: `src/features/cavendors/components/CaVendorsView.tsx`
* **Use Case**: Master commercial Certificate Authority accounts and shared balance pools to prevent sudden auto-renewal failures.
* **Features**:
  * **Vendor Balance Cards**: Displays DigiCert CertCentral ($14,250 balance), Sectigo SCM ($6,800 balance), and Let's Encrypt EAB integration.
  * **Top-Up Balance Action**: 1-click button (adds +$5,000) to top up commercial CA credit directly through their partner API.

---

### Module 1.5: Platform Health (`activeTab === 'health'`)
* **Path**: `src/features/health/components/HealthView.tsx`
* **Use Case**: Core microservices, database, and message queue diagnostics.
* **Features**:
  * **PostgreSQL & Tenant Isolation Card**: Active connection pool gauges (12/50), RLS policy status (`Strictly Enforced`), and replication lag (<2 ms).
  * **Redis & Event Broker Card**: Cache hit rate (98.4%), heartbeat job queue status (0 queued), and overall platform uptime (99.99%).

---

### Module 1.6: Operational Audit (`activeTab === 'audit'`)
* **Path**: `src/features/audit/components/AuditTrailView.tsx`
* **Use Case**: Platform-level technical forensics and administrative action tracking.
* **Features**:
  * **Immutable Audit Ledger**: Logs exact timestamp, operator email, action performed (e.g. `ROTATE_KMS_PROVIDER_KEY`, `DEPLOY_GATEWAY_V1_2`), target host/service, and execution status.

---

## 2. SaaS Controller Portal (`apps/saas-controller`)

* **Primary Users**: Commercial Operators, Product Managers, Compliance Officers, Billing Admins.
* **Role**: Tenant workspaces, pricing tiers, metered AWS billing, gateway releases, and SOC 2 export.
* **Theme & Layout**: Business Emerald (`from-emerald-600 to-teal-700`), `@clm/ui` `<Sidebar />` + `<TopHeader />` on `bg-[#F4F6FB]`.

### Persistent Header Feature: Multi-Product Switcher Ribbon
* **Purpose**: Switch context between product lines without leaving the controller console:
  * **CLM 4.0 Core**: Core X.509 lifecycle, discovery, and automated renewals.
  * **PQC Shield Suite**: Post-quantum ML-KEM/ML-DSA crypto algorithms.
  * **Cloud Security Compliance**: Infrastructure posture auditing and CSPM sync.
  * **Live Sync Indicator**: Displays live connectivity to Stripe and AWS Marketplace Metering APIs.

---

### Module 2.1: Organizations & RLS (`activeTab === 'tenants'`)
* **Path**: `src/features/tenants/components/TenantsView.tsx`
* **Use Case**: Central customer workspace directory partitioned by PostgreSQL Row-Level Security.
* **Features**:
  * **Tenant Directory Table**: Organization Name, Tenant UUID, RLS Enforcement verification indicator (`RLS Enforced: YES`), Subscription Tier (`ENTERPRISE_PLUS`, `COMMERCIAL`, etc.), active certificate count, connected gateway count, and Monthly Recurring Revenue (MRR).
  * **Add Organization Modal**: Form to provision new customer workspaces with custom slug and subscription tier.

---

### Module 2.2: Verification Queue (`activeTab === 'verifications'`)
* **Path**: `src/features/verifications/components/VerificationsView.tsx`
* **Use Case**: Security review gate for newly registered enterprise workspaces before unlocking production issuance.
* **Features**:
  * **Pending Verification Cards**: Highlights tenants in `PENDING_APPROVAL` status with registration timestamps.
  * **Approve Tenant Action**: Unlocks live issuance privileges, outbound mTLS enrollment tokens, and dedicated gateway support.

---

### Module 2.3: Subscription Tiers (`activeTab === 'subscriptions'`)
* **Path**: `src/features/subscriptions/components/SubscriptionsView.tsx`
* **Use Case**: Commercial pricing tiers and feature gating.
* **Features**:
  * **Starter PAYG ($450/mo)**: 25 certs, 1 gateway, Let's Encrypt only.
  * **Commercial ($1,950/mo)**: 250 certs, 3 gateways, DigiCert & Sectigo integration.
  * **Enterprise Standard ($3,200/mo - Popular)**: 1,000 certs, 10 gateways, Cloud KMS key residency, 45-day short lifespan automation.
  * **Enterprise Plus ($4,800/mo)**: Unlimited certs, unlimited multi-cloud gateways, Post-Quantum Cryptography suite, 24/7 dedicated SRE SLA.

---

### Module 2.4: AWS Metered Billing (`activeTab === 'billing'`)
* **Path**: `src/features/billing/components/BillingView.tsx`
* **Use Case**: Real-time telemetry reporting for AWS Marketplace customer invoicing.
* **Features**:
  * **Billed Volume Card**: Total active billable certificates across all tenants.
  * **Platform MRR Card**: Aggregated monthly revenue across active subscriptions.
  * **Overages Card**: Tracks certificate counts that exceed subscription quotas.

---

### Module 2.5: Gateway Releases (`activeTab === 'releases'`)
* **Path**: `src/features/releases/components/ReleasesView.tsx`
* **Use Case**: Daemon release management and version publishing.
* **Features**:
  * **Release Catalog**: Lists versions (e.g. `v1.2.0`, `v1.1.0`), release channels, tarball download URLs, SHA256 checksums, CVE patch summaries, and fleet adoption rate.
  * **Publish New Version Modal**: Form to publish new binaries (e.g. `v1.3.0`) with release notes; automatically notifies connected customer Tenant Portals of available 1-click upgrades.

---

### Module 2.6: Global Audit & SOC2 (`activeTab === 'compliance'`)
* **Path**: `src/features/compliance/components/ComplianceView.tsx`
* **Use Case**: Cryptographic governance proofs and regulatory reporting.
* **Features**:
  * **Zero-Trust Assertion**: Documents zero private key storage on SaaS servers.
  * **Export SOC2 Audit Report (JSON)**: Downloads a signed audit artifact verifying private key residency, RLS tenant boundaries, and encryption policies.

---

## 3. Tenant Portal (`apps/tenant-portal`)

* **Primary Users**: Customer DevOps Engineers, SecOps Leads, System Administrators.
* **Role**: Certificate lifecycle, auto-renewal policies, discovery jobs, and in-console gateway operations.
* **Theme & Layout**: DevOps Cyan/Blue, `@clm/ui` `<Sidebar />` + `<TopHeader />` on `bg-[#F4F6FB]`.

---

### Module 3.1: Cryptographic Posture Dashboard (`dashboard`)
* **Path**: `src/features/dashboard/components/DashboardView.tsx`
* **Use Case**: High-level cryptographic posture, expiry risk, and compliance SLA.
* **Features**:
  * **Executive Posture Hero**: Posture Score (0–100), active cert count, 30-day expiring certs, critical certs (<7 days), and auto-renewal success rate.
  * **Operations Trust Hub**: Outage SLA tracker, PQC readiness gauge, and quick-action shortcuts.

---

### Module 3.2: Certificate Inventory & Management (`certificates`)
* **Path**: `src/features/certificates/components/CertificatesView.tsx`
* **Use Case**: Central certificate repository, renewal tracking, and server deployment.
* **Features**:
  * **Interactive Expiry Histogram**: Quick filter tabs for Critical (<7 days), Warning (8–30 days), Upcoming (31–60 days), and Healthy (>60 days).
  * **Target Filters**: Filter by target deployment server (AWS ACM, AWS ALB, NGINX).
  * **Certificate Actions**:
    * **Reprobe TLS**: Initiates on-demand TLS handshake to verify certificate chain.
    * **Download PEM**: Exports public certificate file (never private key).
    * **Auto-Renew**: Dispatches immediate renewal through connected CA.
    * **Revoke**: Initiates cryptographic revocation with confirmation modal.

---

### Module 3.3: Add & Issue Certificate (`add-certificate`)
* **Path**: `src/features/certificates/components/AddCertificatePage.tsx`
* **Use Case**: Issuing new certificates via ACME/public CAs or adding endpoints for active monitoring.
* **Features**:
  * Domain validation configuration (DNS-01, HTTP-01 challenge).
  * CA selector (Let's Encrypt, DigiCert, Sectigo).
  * Target gateway assignment and reload hook definitions.

---

### Module 3.4: Discovery & Threat Surveillance (`discovery`)
* **Path**: `src/features/discovery/components/DiscoveryView.tsx`
* **Use Case**: Scanning internal subnets and public Certificate Transparency (CT) logs to find shadow or expiring certificates.
* **Features**:
  * **Discovery Jobs**: Configure and execute CIDR network scans (e.g., `10.0.0.0/16`).
  * **CT Log Surveillance**: Monitors public CT log streams for certificates issued to corporate domains by unauthorized CAs.
  * **Import Certificate**: 1-click import from scan results into active managed inventory.

---

### Module 3.5: Enrolled Infrastructure Gateways (`gateways`)
* **Path**: `src/features/gateways/components/GatewaysView.tsx`
* **Use Case**: Full in-console management of edge daemons deployed inside customer VPCs and datacenters.
* **Features**:
  * **Zero-Trust Edge Security Banner**: Confirms private keys remain on-premises (`chmod 0600`) and are not stored in the cloud database.
  * **Table & Grid Views**: Toggle between detailed tabular view and visual status cards.
  * **Enroll Gateway Modal**: Generates 1-click AWS CloudFormation template and Docker run commands with pre-signed mTLS enrollment tokens.
  * **⚡ Upgrade v1.2.0 Action**: Dispatches an immediate rolling upgrade command to the edge daemon.
  * **Substation panel**: health from the poll interval (HEALTHY / LATE / MISSED / OFFLINE), location, version, client-certificate expiry, job counters, job list with progress events, cancel, and discovery scans.
  * **Inspect Managed Certificates Modal**: Lists local certificates managed by that specific gateway instance.

---

### Module 3.6: Governance, Policies & Dual-Approval (`compliance`)
* **Path**: `src/features/compliance/components/ComplianceView.tsx`
* **Use Case**: Cryptographic policy enforcement and change control.
* **Features**:
  * **Crypto Policies**: Minimum key sizes (RSA 2048/4096, ECC P-256), allowed CAs, and maximum validity periods (e.g. 45 days).
  * **4-Eyes Approval Queue**: High-risk operations (wildcard issuances, private key revocations) require secondary administrator sign-off.
  * **Compliance Reports**: Automated PCI-DSS Requirement 4.1 and NIST SP 800-52r2 audit reports.

---

### Module 3.7: Integrations & CA Catalog (`integrations`)
* **Path**: `src/features/integrations/components/IntegrationsCatalogView.tsx`
* **Use Case**: Connecting external Certificate Authorities and cloud accounts.
* **Features**:
  * Connection wizard for DigiCert, Sectigo, Let's Encrypt, and AWS ACM.
  * Set primary default CA for automated renewal fallback.

---

### Module 3.8: Activity Logs & Security Alerts (`audit` & `alerts`)
* **Paths**: `src/features/audit/components/AuditLogTable.tsx`, `src/features/alerts/components/AlertsView.tsx`
* **Use Case**: Operational audit history and notification routing.
* **Features**:
  * **Activity Logs**: Detailed audit trail recording user emails, IP addresses, timestamps, and target certificate operations.
  * **Security Alerts**: Real-time notifications for expiring certificates, failed deployment hooks, and offline gateway daemons.

---

### Module 3.9: Tenant Settings (`settings`)
* **Path**: `src/features/settings/components/SettingsView.tsx`
* **Use Case**: Organization configuration, team RBAC, and cloud provider credentials.
* **Features**:
  * **General**: Workspace profile, notification webhook endpoints.
  * **Team RBAC**: Role-based access control (Admin, Operator, Auditor) synced via Keycloak.
  * **Cloud Accounts**: AWS IAM Cross-Account Role ARNs, GCP service accounts.

---

## 4. Substation and hub (`apps/gateway`, `apps/hub`)

* **Substation** (`apps/gateway`, Go binary): installed in the customer network. It only makes outbound
  mTLS calls to the hub and opens no listening ports. There is no local web console; everything is
  managed from the Tenant Portal.
* **Hub** (`apps/hub`, Go service): the only endpoint substations talk to. It authenticates them by
  client certificate, hands out Ed25519-signed jobs, and records progress and results.
* **Key custody**: private keys are generated on the substation (`GENERATE_CSR`) and never leave it.
  Install jobs reference the key by id.
* **Jobs**: `GENERATE_CSR`, `INSTALL_CERT` (FILE / NGINX / APACHE / POSTGRESQL / MONGODB, with backup,
  config test, reload, TLS verification and rollback), `SCAN_NETWORK`, `SCAN_FILES`, `HTTP01_*`,
  `UPGRADE_AGENT`. A job only runs inside its window and never after the certificate has expired.
* **Offline operation**: jobs are prefetched (default 90 days) and run on time while the hub is
  unreachable; results are delivered when it is back.
* `apps/gateway/runner.js` is a development simulator of the legacy agent (`LEGACY_INGRESS`).
