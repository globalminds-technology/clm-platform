# CLM Platform — Complete 4-Portal Architecture & Page Guide

This document provides the complete breakdown of the 4 portals in the CLM Platform, their role boundaries, authentication models, exact sidebar navigation order, backend API connections, and data isolation rules.

---

## 1. High-Level Separation of Concerns

| Portal | App Path | Dev Port | Allowed Roles | Data Scope | Core Responsibility |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Super Admin Portal** | `apps/super-admin` | `:3002` | `SUPER_ADMIN` | Cross-tenant (`app.is_system = true`) | **Platform Tech & Infra Ops** — fleet gateway telemetry, on-prem VMs, upstream CA driver health (BYO-CA), PostgreSQL health, operational audit. |
| **SaaS Controller Portal** | `apps/saas-controller` | `:3001` | `SAAS_OPERATOR`, `SUPER_ADMIN` | Cross-tenant (`app.is_system = true`) | **Business Ops, Billing & Governance** — customer organizations, approval queue, subscription plans, metered billing & invoices, gateway binary releases, regulatory/SOC2 audit. |
| **Tenant Portal** | `apps/tenant-portal` | `:3000` | `TENANT_ADMIN`, `SECURITY_LEAD`, `DEVOPS_ENGINEER`, `AUDITOR`, `READ_ONLY` | Single-tenant (PostgreSQL RLS `app.current_tenant_id`) | **Customer Self-Service CLM** — manage gateways, BYO-CA & cloud integrations, compliance policies, discovery, certificates, alerts, audit logs, and team settings. |
| **Gateway Portal** | `apps/gateway-portal` | `:8080` | Any authenticated tenant user via **SSO Jump Token** | Single Gateway (Edge Console) | **Zero-Trust Edge Console** — inspect local keystore, bound certificates, pre-flight NGINX/Apache checks, paid CA PEM import, and command execution logs for one specific gateway. |

---

## 2. Seeded Dev Credentials

From `apps/backend/src/shared/database/database.module.ts`:

- **Super Admin Portal (`:3002`)**
  - **Email:** `superadmin@clm.platform` (or `superadmin@clm.internal`)
  - **Password:** `Password123!`
- **SaaS Controller Portal (`:3001`)**
  - **Email:** `operator@clm.platform` (or `superadmin@clm.platform`)
  - **Password:** `Password123!`
- **Tenant Portal (`:3000`)** (Acme Global Corp demo accounts, password `Password123!`)
  - `admin@acme.com` (`TENANT_ADMIN`)
  - `devops@acme.com` (`DEVOPS_ENGINEER`)
  - `security@acme.com` (`SECURITY_LEAD`)
  - `auditor@acme.com` (`AUDITOR`)
  - `readonly@acme.com` (`READ_ONLY`)
- **Gateway Portal (`:8080`)**
  - Launched via **Tenant Portal → Gateways → View Details → Open Edge Console (SSO)** using a short-lived signed SSO Jump Token.

---

## 3. Portal 1: Super Admin Portal (`apps/super-admin`, `:3002`)

**Auth & RBAC:** Enforces `Role.SUPER_ADMIN` via `AuthContext.tsx` and backend `AdminController` (`@Roles(Role.SUPER_ADMIN)`).

### Sidebar Navigation Order

1. **Fleet Gateways** (`fleet` — `FleetView.tsx`)
   - Lists all enrolled satellite gateways across every tenant (`ONLINE`, `OFFLINE`, `TERMINATED_IN_AWS`).
   - Displays gateway name, IP/hostname, tenant name, provider, version, managed certificate count, and last heartbeat.
   - Actions: **Sync AWS** (`POST /admin/fleet/gateways/:id/sync-aws-status`) and **Upgrade** (`POST /admin/fleet/gateways/:id/upgrade`).
2. **On-Premises VMs** (`on-prem` — `OnPremView.tsx`)
   - Focused view of non-cloud / `ON_PREM_VM` gateways across tenants (IP, hostname, version, managed certificates).
3. **CA Provider Health** (`ca-vendors` — `CaVendorsView.tsx`)
   - **BYO-CA (Bring Your Own CA) Model:** Tenants create and pay for their own DigiCert, Sectigo, Entrust, or Let's Encrypt accounts directly and store encrypted API credentials in Tenant Portal (`ca_integrations`).
   - Super Admin monitors upstream CA API driver status (`OPERATIONAL`) and total connected tenant BYO-CA accounts (`GET /admin/ca-providers/health`), without handling customer payments or reseller pools.
4. **Platform Health** (`health` — `HealthView.tsx`)
   - Live PostgreSQL connection pool metrics (total/idle/waiting), live query latency (`ms`), RLS enforcement status, and cross-tenant counts for active tenants, gateways, and certificates (`GET /admin/fleet/overview`).
5. **Operational Audit** (`audit` — `AuditTrailView.tsx`)
   - Cross-tenant `audit_logs` filtered to technical/infrastructure events (`GATEWAY_ENROLLED`, `GATEWAY_OFFLINE`, `GATEWAY_UPGRADED`, `GATEWAY_VERSION_PUBLISHED`, `COMMAND_DISPATCHED`, `CERT_DEPLOY_FAILED`) via `GET /admin/audit/operational`.

---

## 4. Portal 2: SaaS Controller Portal (`apps/saas-controller`, `:3001`)

**Auth & RBAC:** Enforces `Role.SAAS_OPERATOR` or `Role.SUPER_ADMIN` via `AuthContext.tsx`.

**Top Ribbon:** Includes `ProductSwitcher` (`CLM 4.0 Core`, `PQC Shield Suite`, `Cloud Security Compliance`) and **Add Organization** modal (`POST /tenants`).

### Sidebar Navigation Order

1. **Organizations & RLS** (`tenants` — `TenantsView.tsx`)
   - Lists all customer organizations from PostgreSQL `tenants` (`GET /admin/tenants`) with UUID, RLS enforcement status, tier, quotas, active certificates, gateways, MRR, and status.
   - **Manage** modal updates subscription tier, `maxCertificates`, `maxGateways` (`PATCH /admin/tenants/:id/tier`), and `ACTIVE` / `SUSPENDED` / `PENDING_APPROVAL` status (`PATCH /admin/tenants/:id/status`).
2. **Verification Queue** (`verifications` — `VerificationsView.tsx`)
   - Displays organizations in `PENDING_APPROVAL` status with 1-click **Approve Tenant** (`ACTIVE`).
3. **Subscription Tiers** (`subscriptions` — `SubscriptionsView.tsx`)
   - Displays the 4 commercial plans (`COMMUNITY`, `AWS_MARKETPLACE_PAYGO`, `PROFESSIONAL`, `ENTERPRISE`) from PostgreSQL `plans` (`GET /plans`).
   - Allows editing monthly pricing, `maxCertificates`, and `maxGateways` (`PATCH /plans/:tier`).
4. **AWS Metered Billing** (`billing` — `BillingView.tsx`)
   - Computes live metered usage across active tenants (active certificates, online gateways, BYO-CA integrations, quota overages, and platform MRR) via `GET /admin/billing/overview`.
   - **Generate Monthly Invoices** (`POST /admin/billing/generate-invoices`) snapshots and persists monthly records in PostgreSQL `billing_invoices`.
5. **Gateway Releases** (`releases` — `ReleasesView.tsx`)
   - Lists and publishes official gateway daemon releases stored in PostgreSQL `gateway_releases` (`GET /gateways/releases`, `POST /gateways/releases`).
   - Published releases appear immediately in Tenant Portal for 1-click `UPGRADE_VERSION` rollouts.
6. **Global Audit & SOC2** (`compliance` — `ComplianceView.tsx`)
   - Cross-tenant `audit_logs` filtered to compliance/legal events (`CERT_ISSUED`, `CERT_REVOKED`, `CERT_RENEWED`, `USER_ROLE_CHANGED`, `TENANT_CREATED`, `USER_INVITED`, `GATEWAY_VERSION_PUBLISHED`) via `GET /admin/audit/regulatory`.
   - Supports **Export CSV** and **Export JSON** regulatory audit packages.

---

## 5. Portal 3: Tenant Portal (`apps/tenant-portal`, `:3000`)

**Auth & RBAC:** Enforces single-tenant PostgreSQL RLS (`app.current_tenant_id`). Sidebar tabs are dynamically shown/hidden based on `can(...)` permissions for the user's role.

### Sidebar Navigation Order

1. **Dashboard** (`dashboard`)
   - Executive overview of cryptographic health, certificate expiry distribution, gateway connectivity, and quick actions.
2. **Gateways** (`gateways`, requires `viewGateways`)
   - Enroll on-prem or AWS CloudFormation 1-click gateways, simulate handshakes, inspect bound certificates, launch **Gateway Portal (SSO)**, and trigger 1-click daemon version upgrades.
3. **Integrations** (`integrations`, requires `manageSettings`)
   - Configure the tenant's **BYO-CA** credentials (Let's Encrypt, DigiCert, Sectigo, HashiCorp Vault) and cloud account connectors (`ca_integrations` and `cloud_accounts` encrypted with AES-256-GCM).
4. **Compliance & Policy** (`compliance`, requires `viewCompliance`)
   - Manage cryptographic guardrails (`CryptoPolicyList.tsx`, persisted in PostgreSQL `tenant_settings`), 4-Eyes approvals, and compliance posture checks.
5. **Discovery & CT** (`discovery`, requires `viewDiscovery`)
   - Run network/domain/TLS discovery jobs and Certificate Transparency (CT) scans, and import discovered endpoints into managed inventory.
6. **Certificates** (`certificates` + `add-certificate` subpage)
   - View, search, issue (`AddCertificatePage`), renew, reprobe, download PEM, and export (CSV/JSON) all tenant certificates.
7. **Alerts** (`alerts`)
   - Manage expiring/expired certificate alerts, dispatch SMTP test alerts (`POST /alerts/test`), and configure alert recipient email, Slack webhook, and threshold days (persisted in PostgreSQL `tenant_settings`).
8. **Audit Logs** (`audit`, requires `viewAudit`)
   - Immutable audit trail scoped strictly to the current tenant (`GET /audit-logs`).
9. **Settings** (`settings`, requires `manageSettings`)
   - Organization profile and logo upload (Cloudflare R2), team member RBAC management, cloud accounts, and CA integrations.

---

## 6. Portal 4: Gateway Portal (`apps/gateway-portal`, `:8080`)

**Auth & RBAC:** Single-gateway Edge Console authenticated via ephemeral signed **SSO Jump Token** (`POST /auth/sso/gateway-jump-token` → `POST /auth/sso/verify-gateway-token`).

### Sidebar Navigation Order

1. **Edge Console** (`local-console`)
   - Live status (`ONLINE` / `OFFLINE`), hostname, IP, daemon version, and heartbeat telemetry for this specific gateway.
   - Run **Pre-Flight Checks** (NGINX / Apache configuration validation) on the edge node.
2. **Zero-Trust Keystore** (`keystore`)
   - Lists certificates whose private keys reside exclusively inside this gateway's local encrypted keystore (`POSIX 0600`), verifying private keys never leave the customer VPC.
3. **Bound Certificates** (`discovery`)
   - Displays all X.509 certificates currently bound/deployed to this gateway (`GET /gateways/:id/certificates`).
4. **Import Paid CA Cert** (`ca-import`)
   - Register and bind an externally purchased PEM certificate directly to this gateway.
5. **Command Execution** (`commands`)
   - Live log of control-plane commands executed by this gateway (deployments, pre-flight checks, upgrades).
6. **Edge RBAC & SSO** (`local-rbac`)
   - Displays active SSO Jump Token session metadata (user email, role, tenant ID, target gateway ID) and session controls.
