# CertFlow CLM — Architecture v2 Implementation Plan

**Date:** 2026-12-08
**Inputs:** Current architecture diagram (4 portals + NestJS control plane + PostgreSQL + satellite gateways), the 2026-12-07 design discussion, and a code review of this repository (branch `Ashok`, commit `2f190f5`).
**Goal:** Move the platform from "demo-complete" to the v2 architecture agreed in the discussion: pull-only gateways over mTLS, no Edge Console, a real Request → Approve → Procure → Deploy state machine, keys that never leave the customer boundary, Keycloak-brokered SSO with approver scoping, and cloud-marketplace billing.

> **Addendum (2026-12-08, after manual-notes cross-check):** see [CLM_V2_REQUIREMENTS_CONSOLIDATED.md](CLM_V2_REQUIREMENTS_CONSOLIDATED.md). It adds Windows substations, execution profiles, certificate placements (DC/DR accounts and regions), Oracle and other cloud issuers, products with budgets and auto-created domain entries, the `CERT_CREATOR` role, vendor-side RBAC, public marketplace listing with payment schedules, and a 90-day job prefetch default. Where the two documents differ, the addendum wins. Terminology: **hub** = control plane, **substation** = satellite gateway.

---

## 0. Executive summary

| # | Workstream | Why | Size | Priority |
|---|---|---|---|---|
| WS0 | Foundations & security debt | Ingress API is unauthenticated, fake data paths, RLS gaps | 1 wk | **P0 — blocks everything** |
| WS1 | Pull-based gateway jobs + mTLS + unified gateway dashboard (remove Edge Console) | Action item #1 | 3 wks | **P0** |
| WS2 | Certificate request / approval / procurement / deploy state machine, multi-gateway binding, manual import | Core workflow from discussion §2 | 3 wks | **P0** |
| WS3 | Issuer + DNS validation expansion (ACM export, GCP CM, Azure, GoDaddy, Namecheap, GlobalSign; CNAME automation; wallet checks) | Discussion §2 | 3 wks | P1 |
| WS4 | Identity: Keycloak broker, new roles, project/domain approver scoping, inline assignment | Action item #2 | 2 wks | **P0** (approver part) / P1 (IdP federation) |
| WS5 | Cloud marketplace billing: subscriptions, private offers, metering | Action item #3 | 3–4 wks | P1 (screens before next sync) |
| WS6 | Key custody hardening & behavioural anomaly detection | Discussion §3 | ongoing | P2 |

Suggested sequencing (2 developers, matching `DEVELOPMENT_SPLIT_PLAN.md`):

```
Week:        1    2    3    4    5    6    7    8    9    10
Dev 1 (BE):  WS0  WS1--------  WS2------------  WS3-----------
Dev 2 (FE):  WS0  WS4(RBAC/approver)  WS1-UI  WS2-UI   WS5-------------
                                     ▲ review sync: Edge Console removed, approver UI, billing screens (mock-backed)
```

---

## 1. Current-state analysis (what the code does today)

### 1.1 What is solid and should be kept
- **Monorepo layout** (`apps/backend`, `apps/tenant-portal`, `apps/super-admin`, `apps/saas-controller`, `apps/gateway`, `packages/shared-types`) — keep.
- **RLS model**: `clm_app` role with `NOBYPASSRLS`, `app.tenant_id` / `app.is_system` session settings (`infra/docker/init-db/01-init-rls.sql`).
- **Encrypted credential storage** for cloud accounts and CA integrations (AES-256-GCM, `cloud_accounts`, `ca_integrations`).
- **Command concept**: `gateway_commands` table, typed `CommandType`, HMAC signature column, command-ack endpoint.
- **DNS-01 automation** already exists for Route 53, Azure DNS, GCP Cloud DNS and Cloudflare (`ca-driver.service.ts`).
- **Role enum + permission matrix** in `packages/shared-types/src/auth/` (good base for the new roles).
- **Deploy targets** (`deploy_targets` with `config JSONB`) and `deployment_records` — a good base for multi-path deployments.

### 1.2 Gaps and defects found (must fix)

| Area | Finding | Location | Severity |
|---|---|---|---|
| Gateway auth | `/ingress/gateway/heartbeat` and `/command-ack` are `@Public()` and trust `gatewayId` from the request body. Anyone who learns a gateway UUID can pull its commands (which may include `privateKeyPem`) or forge acks. | `gateways/gateway-ingress.controller.ts`, `gateways.service.ts:202` | **Critical** |
| Signing keys | Command signatures fall back to hard-coded secrets (`'clm-gateway-hmac'`, `'clm-default-gateway-signing-key-32b'`), and scan vs deploy use **different** keys (`JWT_SECRET` vs `GATEWAY_SIGNING_KEY`). HMAC also means the gateway holds the signing secret, so it can't prove the hub issued a job. | `gateways.service.ts:265, 302, 646` | **Critical** |
| No mTLS | Go `IngressClient` uses a plain `http.Client`; no client certificates anywhere. | `apps/gateway/internal/client/ingress_client.go` | High |
| Private keys transit hub | `renew()` puts `privateKeyPem` into the DEPLOY_CERT payload, contradicting the "keys never leave the gateway" rule shown on the diagram. | `certificates.service.ts:298` | High |
| Fake data | `create()` fabricates a fake PEM when none is supplied; billing writes a synthetic `aws_metering_record_id`; approval queue UI is mock data. | `certificates.service.ts:151`, `admin.service.ts:507`, `compliance/ApprovalQueueTable.tsx` | High |
| RLS gaps | Tables created at runtime (`billing_invoices`, `tenant_settings`, `verified_domains`, `ssl_vendor_orders`, `discovery_*`) are **not** in the RLS table list; runtime RLS sync also omits `ca_integrations` and is skipped completely when `DATABASE_URL` is set (Neon/prod). | `database.module.ts`, `discovery.service.ts:35` | High |
| Schema management | DDL lives in 3 places (init SQL, `database.module.ts` seeds, `discovery.service.ts`). No versioned migrations. | — | Medium |
| Polling model | 30 s heartbeat carries commands; offline detection at 90 s; no `scheduled_for`, no lease, no retry, no offline job cache. | `main.go`, `runner.js`, `lifecycle-scheduler.service.ts:138` | Medium |
| Edge Console | `apps/gateway-portal` (:8080), `runner.js` local web server, and SSO jump-token flow (`sso.service.ts`, `GatewayDetailsModal/View.tsx`) require inbound access — to be removed per decision. | — | Decision |
| Approval workflow | No backend approval entity or endpoints; `CertStatus.PENDING_APPROVAL` exists but nothing drives it. | — | High |
| Binding | `certificates.gateway_id` is single-valued — can't deploy one cert to DC + DR gateways in parallel. | schema | High |
| Scheduler | In-process `setInterval`; with >1 backend replica every replica runs jobs. | `lifecycle-scheduler.service.ts:48` | Medium |
| Billing | No marketplace subscription/offer/metering entities; only `tenants.aws_*` columns. | — | Medium |
| Keycloak | Container and realm export exist, but app login is local argon2 only; Keycloak only used for gateway jump tokens (which are being removed). | `sso.service.ts`, `auth.service.ts` | Medium |

---

## 2. Target architecture (v2)

### 2.1 Updated diagram changes
1. **Remove "Gateway Portal :8080"** column. Its content moves into Tenant Portal → Gateways → *Gateway detail* (read-only dashboard + job history).
2. Split NestJS into two listeners (same codebase, two Nest apps or two Fastify instances):
   - `api` (:4000) — portals, JWT/OIDC auth.
   - `gateway-ingress` (:4443) — **mTLS only**, used exclusively by satellites. Separate hostname (`gw-api.<domain>`), separate LB, separate WAF rules.
3. Arrow between control plane and gateways becomes **one-directional (gateway → hub)**: `poll / ack / report` over mTLS. Remove "signed commands" push wording; use "signed jobs (pulled)".
4. Add **Keycloak** box between portals and control plane (identity broker; customer IdPs: Entra ID, AD/LDAP, Google, AWS IAM Identity Center via SAML/OIDC).
5. Add **Marketplace** box next to Cloud APIs (AWS / Azure / GCP / Oracle Marketplace: entitlement, private offers, metering).
6. Security banner: *"Private keys are generated on the gateway (or stay in the cloud KMS/ACM). The hub only ever handles CSRs, public certificates and ciphertext it cannot decrypt."*

### 2.2 Gateway trust model
```
Enrollment (one time)
  gateway: generate Ed25519 identity key + X25519 encryption key locally
  gateway → POST /ingress/v2/enroll  { bootstrapToken, csr(identity), encPublicKey, hostname, ip, version, envMeta }
  hub: validate single-use token → sign client cert with Gateway Issuing CA (key in KMS, 30-day validity)
  hub → { clientCertPem, caBundle, hubJobSigningPublicKey, pollIntervalSec, gatewayId }

Steady state (every poll_interval ± 20% jitter, default 300 s)
  gateway → POST /ingress/v2/poll   (mTLS)  { status, version, metrics, lastJobCursor }
  hub: identity = client-cert fingerprint → gatewayId (body gatewayId ignored/verified)
  hub → { jobs[] (each Ed25519-signed by hub KMS key), nextPollAfterSec, certRotateAfter }
  gateway → POST /ingress/v2/jobs/:id/claim | /progress | /result   (mTLS, idempotent)
  gateway → POST /ingress/v2/rotate-cert   when < 7 days left
```
- **No inbound** connectivity to the gateway, ever.
- Job signatures use an **asymmetric** hub key (KMS, Ed25519/ECDSA P-256); the gateway pins the public key at enrollment. The gateway therefore cannot forge jobs and a stolen DB row cannot be replayed to another gateway (signature covers `gatewayId`, `jobId`, `notBefore`, `expiresAt`, payload hash).

### 2.3 Key custody model (reconciles discussion §2 Step 4 with §3 lesson)
| Issuer type | Key generated where | What the hub stores |
|---|---|---|
| Cloud-native (ACM, GCP CM, Azure Key Vault) | Inside the cloud provider | ARN / resource ID, status, metadata only |
| ACM **with export** | ACM | ARN; export happens via the gateway's own IAM role inside the customer account |
| Public CA that accepts CSR (DigiCert, GlobalSign, Sectigo, GoDaddy, Namecheap, Let's Encrypt) | **On the gateway** (job `GENERATE_CSR`) | CSR + issued public cert + chain |
| Manual import (customer uploads cert + key) | Customer | **Ciphertext only**: browser encrypts the key to each target gateway's X25519 public key (HPKE/sealed box) before upload |
| Optional customer-owned secret store | Customer's AWS Secrets Manager / Azure KV / GCP SM | A reference (ARN/URI); the gateway reads it with its local identity |

> **Decision needed:** the discussion mentioned "download to a Secret Manager before triggering the gateway". Given the incident post-mortem, this plan recommends **not** running a central hub-side secret store for private keys. If a central store is still required for some CA, it must be per-tenant envelope-encrypted with the KEK held in the customer's KMS (BYOK). Flagged in §10.

---

## 3. WS0 — Foundations & security debt (week 1)

### 3.1 Versioned migrations
- Adopt **node-pg-migrate** (raw SQL friendly, works with existing `pg` pool). Directory `apps/backend/migrations/`.
- Migration `0001_baseline.sql` = current `01-init-rls.sql` + everything in `database.module.ts` + `discovery.service.ts` DDL.
- Move seeds to `apps/backend/seeds/dev/*.sql`, run only when `NODE_ENV !== 'production'`.
- Delete runtime `CREATE TABLE` from `database.module.ts` and `discovery.service.ts`.
- Add a single helper migration function `enable_tenant_rls(table text)` and a CI check (`scripts/check-rls.sql`) that fails if any table with a `tenant_id` column lacks `FORCE ROW LEVEL SECURITY` + `tenant_isolation_policy`.

### 3.2 Fix RLS gaps
Apply `enable_tenant_rls` to: `billing_invoices`, `tenant_settings`, `verified_domains`, `discovery_jobs`, `discovery_installations`, `ca_integrations` (runtime path), `ssl_vendor_orders` (nullable `tenant_id` → platform-only policy).

### 3.3 Remove fakes / defaults
- `certificates.service.create()`: reject requests without a real PEM (inventory imports) — new certs go through `certificate_requests` (WS2).
- Remove secret fallbacks; fail fast at boot if `GATEWAY_JOB_SIGNING_KEY_ID` (KMS), `JWT_*`, `CREDENTIALS_KEK` are missing (`ConfigModule` validation schema with `joi`/`zod`).
- Billing: stop writing synthetic `aws_metering_record_id`.

### 3.4 Distributed scheduling
- Replace `setInterval` with **pg-boss** (Postgres-backed queue; no new infra) or `@nestjs/schedule` + `pg_try_advisory_lock`. Recommendation: **pg-boss** — gives cron, retries, singleton jobs, and is reused for procurement / metering workers.

### 3.5 Shared types
Add to `packages/shared-types`: `jobs/`, `cert-requests/`, `approvals/`, `projects/`, `marketplace/` modules (definitions in the sections below).

**Exit criteria:** fresh DB builds from migrations only; RLS check passes; e2e suite 1 (auth/RBAC/RLS) green; no hard-coded secrets (`grep -r "clm-default\|clm-gateway-hmac"` empty).

---

## 4. WS1 — Pull-based gateway jobs, mTLS, unified gateway dashboard

### 4.1 Data model
```sql
-- Gateways: descriptive multi-region registration
ALTER TABLE gateways
  ADD COLUMN environment      VARCHAR(32)  NOT NULL DEFAULT 'PROD',      -- PROD | DR | UAT | DEV
  ADD COLUMN location_type    VARCHAR(32)  NOT NULL DEFAULT 'ON_PREM',   -- AWS | AZURE | GCP | OCI | ON_PREM | K8S
  ADD COLUMN region           VARCHAR(64),                               -- ap-south-1, "NetMagic DC1", ...
  ADD COLUMN site_label       VARCHAR(128),                              -- free text: "NTT DC1"
  ADD COLUMN poll_interval_sec INT         NOT NULL DEFAULT 300 CHECK (poll_interval_sec BETWEEN 60 AND 900),
  ADD COLUMN client_cert_fingerprint VARCHAR(64) UNIQUE,
  ADD COLUMN client_cert_expires_at  TIMESTAMPTZ,
  ADD COLUMN enc_public_key   TEXT,                                      -- X25519, for sealed manual-import keys
  ADD COLUMN last_poll_at     TIMESTAMPTZ,
  ADD COLUMN health_state     VARCHAR(16)  NOT NULL DEFAULT 'UNKNOWN';   -- HEALTHY | LATE | MISSED | OFFLINE
CREATE UNIQUE INDEX uq_gateway_name_per_tenant ON gateways (tenant_id, lower(name));

-- Jobs: replaces gateway_commands (migrate rows, keep a view for back-compat for one release)
CREATE TABLE gateway_jobs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  gateway_id       UUID NOT NULL REFERENCES gateways(id) ON DELETE CASCADE,
  kind             VARCHAR(16) NOT NULL,          -- EXECUTION | DISCOVERY | MAINTENANCE
  type             VARCHAR(48) NOT NULL,          -- GENERATE_CSR | INSTALL_CERT | VERIFY_ENDPOINT | ROLLBACK |
                                                  -- SCAN_NETWORK | SCAN_CLOUD_ACCOUNT | UPGRADE_AGENT | ROTATE_IDENTITY
  status           VARCHAR(16) NOT NULL DEFAULT 'SCHEDULED',
                   -- SCHEDULED | PENDING | IN_PROGRESS | COMPLETED | FAILED | CANCELLED | EXPIRED
  not_before       TIMESTAMPTZ NOT NULL DEFAULT NOW(),   -- execute at/after (scheduled deploy, maintenance window)
  expires_at       TIMESTAMPTZ NOT NULL,                 -- gateway must not start after this
  payload          JSONB NOT NULL,
  payload_sha256   VARCHAR(64) NOT NULL,
  signature        TEXT NOT NULL,                        -- hub KMS signature
  idempotency_key  VARCHAR(128) NOT NULL,
  attempts         INT NOT NULL DEFAULT 0,
  max_attempts     INT NOT NULL DEFAULT 3,
  delivered_at     TIMESTAMPTZ,                          -- first time handed to gateway (prefetch)
  started_at       TIMESTAMPTZ,
  completed_at     TIMESTAMPTZ,
  result           JSONB,
  error_message    TEXT,
  certificate_request_id UUID,                           -- FK added in WS2
  deployment_target_id   UUID REFERENCES deploy_targets(id) ON DELETE SET NULL,
  created_by       VARCHAR(255),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (gateway_id, idempotency_key)
);
CREATE INDEX idx_jobs_gateway_due ON gateway_jobs (gateway_id, status, not_before);
-- + enable_tenant_rls('gateway_jobs')

CREATE TABLE gateway_job_events (            -- progress log lines shown in UI
  id BIGSERIAL PRIMARY KEY, tenant_id UUID NOT NULL, job_id UUID NOT NULL REFERENCES gateway_jobs(id) ON DELETE CASCADE,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(), level VARCHAR(8) NOT NULL, message TEXT NOT NULL
);
```
**Dashboard counters** (per gateway, one query, cached 30 s):
- *Allocated* = all non-cancelled jobs in window · *Pending* = `SCHEDULED` + `PENDING` · *In-Progress* = `IN_PROGRESS` · *Completed* = `COMPLETED` · plus *Failed* shown red.

### 4.2 Backend
New module `apps/backend/src/modules/gateway-ingress-v2/` served on the mTLS listener:

| Endpoint (mTLS) | Purpose |
|---|---|
| `POST /ingress/v2/enroll` (bootstrap token, **no** client cert yet; only route allowed without one) | CSR → client cert |
| `POST /ingress/v2/poll` | heartbeat + metrics; returns jobs where `status IN (SCHEDULED,PENDING)` and `not_before <= now() + prefetch_window` (default 7 days, tenant-configurable up to 90) |
| `POST /ingress/v2/jobs/:id/start` | marks `IN_PROGRESS` (conditional update, idempotent) |
| `POST /ingress/v2/jobs/:id/events` | progress lines |
| `POST /ingress/v2/jobs/:id/result` | `COMPLETED`/`FAILED` + `result` (CSR, discovered inventory, verification proof) |
| `POST /ingress/v2/discovery/report` | bulk discovery upload (chunked) |
| `POST /ingress/v2/rotate-cert` | identity cert renewal |

Implementation notes:
- **mTLS termination:** Fastify `https` with `requestCert: true, rejectUnauthorized: true, ca: gatewayIssuingCaBundle`, or ALB mTLS (verify mode) forwarding `X-Amzn-Mtls-Clientcert-*`. Write a `GatewayIdentityGuard` that resolves the gateway from the certificate fingerprint and sets `app.tenant_id` for RLS. **Never read `gatewayId` from the body.**
- **Gateway Issuing CA:** AWS Private CA (short-lived cert mode) in prod; in dev, a local CA generated by `scripts/dev-gateway-ca.sh`.
- **Job signing:** `JobSigningService` using AWS KMS `Sign` (ECC_NIST_P256) / local Ed25519 in dev. Canonical JSON (RFC 8785) of `{jobId,gatewayId,tenantId,type,notBefore,expiresAt,payloadSha256}`.
- **Health evaluation** (pg-boss cron every minute): `LATE` if `now - last_poll_at > 1.5 × interval`, `MISSED` > 2×, `OFFLINE` > 4× → raise alert (`alerts` feature: email/Slack/webhook) once per state change.
- Retire `/ingress/gateway/heartbeat` + `/command-ack` after agents ≥ 2.0.0 (keep behind feature flag `LEGACY_INGRESS=true` for one release, still fixed to require a per-gateway secret).
- Portal API (JWT): `GET /gateways/:id/summary` (location, version, latest release, health, mTLS cert expiry, counters), `GET /gateways/:id/jobs?status=&kind=`, `GET /gateways/:id/jobs/:jobId` (with events), `POST /gateways/:id/jobs/:jobId/cancel`, `POST /gateways/:id/discovery-jobs` (create scan job; "runs on next poll — expected by HH:MM").

### 4.3 Gateway agent (Go, `apps/gateway`) → v2.0.0
- `internal/identity`: key generation, CSR, client-cert storage (`/var/lib/clm-gateway/identity`, 0600), rotation.
- `internal/client`: `tls.Config{Certificates, RootCAs, MinVersion: TLS1.3}`; jittered poll loop; exponential backoff on hub failures.
- `internal/jobstore`: local **bbolt** store of prefetched, signature-verified jobs + pending results outbox. Enables **offline continuity**: a job whose `not_before` arrives while the hub is unreachable still runs; results are flushed on reconnect.
- `internal/executor`:
  - `GENERATE_CSR` — generate key locally (RSA 2048/4096, ECDSA P-256/P-384), store in local keystore (encrypted with a host-bound key: TPM/KMS when available, otherwise file key 0600), return CSR.
  - **Windows build** (`windows/amd64`, Windows Service): adapters `windows_certstore`, `iis_binding`, `mssql`, `powershell_hook` (pre-registered scripts only). See addendum §5.1.
  - `INSTALL_CERT` — per-target adapters (driven by tenant **execution profiles**, addendum §5.2): `file` (generic path), `nginx`, `apache`, `mysql`, `postgresql`, `mongodb`, `k8s_secret`, `aws_acm_import`, `aws_alb_attach`, `azure_appgw`, `gcp_lb`. Each adapter: backup → write to temp → atomic rename → set owner/mode → config test (`nginx -t`, `apachectl configtest`) → reload/restart → post-verify (TLS handshake, fingerprint match) → auto-rollback on failure.
  - `SCAN_NETWORK`, `SCAN_CLOUD_ACCOUNT` (uses the gateway host's IAM role / managed identity — cloud creds stay in the customer account), `VERIFY_ENDPOINT`, `UPGRADE_AGENT` (signed binary, sha256 check), `ROTATE_IDENTITY`.
  - Commands only from an **allow-list** per adapter; job payload never carries arbitrary shell. Custom pre/post hooks must be pre-registered on the gateway host (`/etc/clm-gateway/hooks.d/`), referenced by name.
- Remove the local web server from `runner.js`; mark `runner.js` as **dev simulator only** (Go binary is the production agent).
- Update `scripts/install.sh` and `infra/cloudformation/clm-satellite-gateway.yaml` to v2 enrollment and to ask for `name / environment / region / site_label`.

### 4.4 Remove Edge Console
- Delete `apps/gateway-portal`, the `/auth/gateway-jump-token` endpoints and `sso.service.ts` jump-token code, `e2e/suite-5-gateway-portal.spec.ts` (replace with gateway-dashboard spec).
- Tenant Portal: remove "SSO Jump (:8080)" buttons in `GatewayDetailsModal.tsx` / `GatewayDetailsView.tsx`.
- Update `vercel.json`, `turbo.json`, README, diagram.

### 4.5 Tenant Portal UI (`features/gateways`)
- **Gateway list:** name, environment badge (PROD/DR), location icon (AWS/Azure/GCP/On-Prem/K8s), region/site, version (+ "update available"), health pill, last poll ("4 min ago · next ≈ 1 min"), mTLS cert expiry, job counters.
- **Gateway detail:** header card (location, version, health timeline 24 h), 4 KPI tiles (Allocated / Pending / In-Progress / Completed + Failed), job table with filters (kind, status, date), job drawer (payload summary without secrets, event log, result), discovery jobs tab (assigned cloud accounts / CIDRs / schedule), bound certificates tab, "Schedule discovery" and "Cancel job" actions.
- **Enroll wizard:** name, environment, location type, region/site → install command / CloudFormation / Helm.

**Exit criteria:** an agent enrolled via v2 polls only over mTLS; a request without a valid client cert gets TLS failure; a job scheduled 2 h ahead and prefetched executes while the backend is stopped and its result appears after restart; Edge Console code removed; e2e suite updated.

---

## 5. WS2 — Certificate request → approval → procurement → deployment

### 5.1 Data model
```sql
CREATE TABLE projects (                  -- also used for approver scoping (WS4)
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(128) NOT NULL, description TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, name));

CREATE TABLE domain_ownership (          -- maps domains/patterns to a project
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  domain_pattern VARCHAR(255) NOT NULL,  -- "*.payments.acme.com", "acme.internal"
  UNIQUE (tenant_id, domain_pattern));

CREATE TABLE certificate_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id),
  request_type   VARCHAR(16) NOT NULL,       -- NEW | RENEWAL | IMPORT
  cert_type      VARCHAR(16) NOT NULL,       -- SINGLE | WILDCARD | SAN | INTERNAL
  common_name    VARCHAR(255) NOT NULL,
  sans           TEXT[] NOT NULL DEFAULT '{}',
  issuer         VARCHAR(32) NOT NULL,       -- AWS_ACM | GCP_CM | AZURE_KV | DIGICERT | GLOBALSIGN | GODADDY | NAMECHEAP | SECTIGO | LETS_ENCRYPT | PRIVATE_CA | MANUAL_IMPORT
  issuer_options JSONB NOT NULL DEFAULT '{}',-- {acmExportable:true, gcpScope:"CLASSIC|REGIONAL", gcpRegion:"..", product:"OV"}
  ca_integration_id UUID REFERENCES ca_integrations(id),
  cloud_account_id  UUID REFERENCES cloud_accounts(id),
  dns_account_id    UUID REFERENCES cloud_accounts(id),   -- Route53/GoDaddy/... null => manual DNS
  key_algorithm  VARCHAR(16) NOT NULL DEFAULT 'RSA_2048',
  validity_days  INT NOT NULL,
  deploy_trigger VARCHAR(16) NOT NULL,       -- AUTO | MANUAL | SCHEDULED
  scheduled_deploy_at TIMESTAMPTZ,
  status         VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
  policy_result  JSONB,                      -- violations / warnings at submit time
  cost_estimate_cents BIGINT,
  external_order_id VARCHAR(255),
  certificate_id UUID REFERENCES certificates(id),
  renewal_of_certificate_id UUID REFERENCES certificates(id),
  requested_by   UUID NOT NULL REFERENCES users(id),
  justification  TEXT,
  error_message  TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

CREATE TABLE certificate_request_targets (  -- one request → many gateways/paths (DC + DR in parallel)
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL,
  request_id UUID NOT NULL REFERENCES certificate_requests(id) ON DELETE CASCADE,
  gateway_id UUID NOT NULL REFERENCES gateways(id),
  service_type VARCHAR(24) NOT NULL,         -- FILE | NGINX | APACHE | MYSQL | POSTGRESQL | MONGODB | K8S_SECRET | AWS_ALB | ...
  config JSONB NOT NULL,                     -- {certPath, keyPath, chainPath, owner, mode, reload:"nginx", hooks:["pre-db-restart"]}
  deploy_target_id UUID REFERENCES deploy_targets(id),  -- saved reusable target, optional
  status VARCHAR(24) NOT NULL DEFAULT 'WAITING');       -- WAITING | SCHEDULED | DEPLOYING | DEPLOYED | FAILED | ROLLED_BACK

CREATE TABLE certificate_bindings (         -- replaces single certificates.gateway_id
  certificate_id UUID NOT NULL REFERENCES certificates(id) ON DELETE CASCADE,
  deploy_target_id UUID NOT NULL REFERENCES deploy_targets(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL, deployed_fingerprint VARCHAR(64), deployed_at TIMESTAMPTZ,
  PRIMARY KEY (certificate_id, deploy_target_id));

CREATE TABLE approval_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL,
  name VARCHAR(128) NOT NULL, project_id UUID REFERENCES projects(id),
  match JSONB NOT NULL DEFAULT '{}',          -- {certTypes:["WILDCARD"], issuers:["DIGICERT"], requestTypes:["NEW"], minCostCents:...}
  required_approvals INT NOT NULL DEFAULT 1,  -- single or multiple approvers
  approver_user_ids UUID[] NOT NULL DEFAULT '{}',
  approver_group VARCHAR(128),                -- Keycloak group, resolved at runtime
  auto_approve_renewals BOOLEAN NOT NULL DEFAULT false, -- same params → no human approval
  priority INT NOT NULL DEFAULT 100);

CREATE TABLE approval_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL,
  request_id UUID NOT NULL REFERENCES certificate_requests(id) ON DELETE CASCADE,
  approver_id UUID NOT NULL REFERENCES users(id), decision VARCHAR(8) NOT NULL, -- APPROVE | REJECT
  comment TEXT, decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (request_id, approver_id));
-- all of the above: enable_tenant_rls(...)
```
Also: `certificates` gains `source` (`ISSUED_BY_CLM | IMPORTED | DISCOVERED`), `cloud_resource_id` (ACM ARN / GCP CM name), `key_location` (`GATEWAY | CLOUD | CUSTOMER_SECRET_STORE`), `project_id`. Migrate existing `gateway_id` into `certificate_bindings`, then drop it.

### 5.2 State machine
```
DRAFT ─submit→ POLICY_CHECK ─fail→ POLICY_REJECTED
                    │pass
                    ▼
            PENDING_APPROVAL ─reject→ REJECTED
                    │ N approvals reached (or auto-approve rule)
                    ▼
                APPROVED ─→ FUNDS_CHECK ─insufficient→ AWAITING_FUNDS (alert tenant admin; retry hourly)
                                 │ ok
                                 ▼
             KEYGEN (GENERATE_CSR jobs to one gateway; skip for cloud-native)
                                 ▼
                             ORDERING ─→ PENDING_DNS_VALIDATION ─→ ISSUED
                                                  │ timeout 72h → VALIDATION_FAILED
ISSUED ─AUTO→ DEPLOYING            ─all ok→ DEPLOYED
       ─SCHEDULED→ DEPLOY_SCHEDULED (jobs created with not_before = scheduled_deploy_at; prefetched)
       ─MANUAL→ AWAITING_MANUAL_DEPLOY ─"Apply" click→ DEPLOYING
DEPLOYING ─some failed→ PARTIALLY_DEPLOYED (retry per target) / DEPLOY_FAILED
IMPORT path: DRAFT → (policy) → PENDING_APPROVAL → APPROVED → ISSUED (skip procure) → deploy branch
CANCELLED reachable from any pre-ORDERING state by requester / tenant admin
```
Implemented as `CertificateRequestWorkflow` service with an explicit transition table (`from`, `event`, `to`, `guard`, `sideEffect`); every transition is a single DB transaction + audit log entry + outbox row; pg-boss workers consume outbox for side-effects (ordering, DNS checks, job creation, notifications). This keeps the workflow restart-safe.

**Wildcard/multi-gateway key note:** for a cert deployed to several gateways (DC + DR) the private key must be the same on all of them. Options: (a) separate key + separate cert per site (recommended where the CA licence allows — DigiCert/GlobalSign "duplicate certs" are free), or (b) generate on the primary gateway and transfer sealed to the secondary's X25519 key via the hub (hub sees ciphertext only). Make (a) default, (b) opt-in.

### 5.3 Compliance / policy engine
Extend `tenant_settings.crypto_policies` into `PolicyEvaluator`:
- max validity (e.g. 90 / 200 / 398 days per CA/B Forum schedule), allowed key algorithms, wildcard allowed per project, allowed issuers per project, internal TLD rules (`.internal` only with PRIVATE_CA), required SAN limits, mandatory approval rules.
- Return `{violations[], warnings[]}`; violations block submit, warnings show in the approval screen.

### 5.4 API (portal, JWT)
| Method | Path | Roles |
|---|---|---|
| POST | `/cert-requests` (draft) · PATCH `/cert-requests/:id` · POST `/cert-requests/:id/submit` | CERT_MANAGER, TENANT_ADMIN |
| POST | `/cert-requests/import` (multipart: cert, chain, **sealed** key per gateway) | CERT_MANAGER, TENANT_ADMIN |
| GET | `/cert-requests?status=&project=&mine=` | all (approver sees only their scope) |
| GET | `/approvals/inbox` | APPROVER, SECURITY_LEAD, TENANT_ADMIN |
| POST | `/cert-requests/:id/approve` · `/reject` | APPROVER in scope (cannot approve own request) |
| POST | `/cert-requests/:id/deploy` (the "Apply" button) · `/targets/:tid/retry` · `/cancel` | CERT_MANAGER, TENANT_ADMIN |
| GET | `/cert-requests/:id/dns-records` · POST `/cert-requests/:id/dns-records/recheck` | CERT_MANAGER |
| GET/POST/PATCH | `/approval-policies`, `/projects`, `/domain-ownership` | TENANT_ADMIN |

### 5.5 Tenant Portal UI
- **New "Request certificate" wizard** (replace `AddCertificatePage.tsx` purchase path):
  1. Type: Single FQDN / Wildcard / Multi-domain (SAN optional) / Internal (.internal).
  2. Issuer: AWS ACM (with export / without export), GCP (Classic / Regional + region), Azure, DigiCert, GlobalSign, GoDaddy, Namecheap, Sectigo, Let's Encrypt, Private CA, **Import manually**. Show wallet balance + estimated cost for prepaid vendors.
  3. Validation: DNS provider picker (auto) or "I'll add the CNAME manually".
  4. Policy: validity (pre-filled from policy, custom allowed within max), key algorithm; live policy check.
  5. Deployment: **multi-select gateways** (grouped by environment: PROD / DR), per-gateway service type + paths (pre-filled from saved targets, editable per server), reload behaviour.
  6. Trigger: Auto / Manual ("Apply" button) / Scheduled (date-time + timezone).
  7. Project + justification + **approvers preview** (who will be asked, resolved from policy; inline "add approver" if tenant admin).
- **Manual import:** upload PEM/PFX; parse client-side (reuse `gateway-portal/src/utils/pemParser.ts` → move to `packages/ui`), validate key↔cert match **in browser**, seal key to each selected gateway's public key, upload ciphertext only.
- **Approval inbox** (replace mock `ApprovalQueueTable.tsx`): pending list scoped to approver, detail with policy warnings, cost, targets, diff vs previous cert (for renewals), Approve/Reject with comment, N-of-M progress.
- **Request detail timeline:** each state with timestamp/actor; DNS records card with copy buttons and live status; per-target deployment status with job links.

**Exit criteria:** e2e: DevOps creates wildcard DigiCert (sandbox) request with DC+DR targets → approver approves → order → DNS auto-validated in Route 53 → scheduled deploy jobs prefetched → both gateways install + reload NGINX → `DEPLOYED`. Same with manual DNS and with manual import.

---

## 6. WS3 — Issuers & DNS validation

### 6.1 Issuer drivers
Refactor `ca-driver.service.ts` (956 lines) into a `IssuerDriver` interface with one file per provider under `modules/issuers/drivers/`:
```ts
interface IssuerDriver {
  capabilities: { acceptsCsr: boolean; cloudNative: boolean; exportable: boolean; prepaidWallet: boolean;
                  validation: ('DNS_CNAME'|'DNS_TXT'|'HTTP'|'EMAIL')[]; certTypes: CertType[] };
  estimateCost(req): Promise<Money | null>;
  checkFunds?(integration, cost): Promise<{ ok: boolean; balance: Money }>;
  placeOrder(req, csr?): Promise<{ externalOrderId: string; validationRecords: DnsRecord[] }>;
  pollStatus(externalOrderId): Promise<'PENDING'|'ISSUED'|'FAILED'>;
  fetchCertificate(externalOrderId): Promise<{ certPem; chainPem } | { cloudResourceId }>;
  revoke(...); 
}
```
| Driver | Notes |
|---|---|
| `aws-acm` | `RequestCertificate` in customer account via cloud account role; `Options.Export=ENABLED` for "with export" (paid, exportable public certs); validation CNAME from `DescribeCertificate`; key stays in ACM; export (if needed) executed **by the gateway** with its own IAM role. |
| `gcp-cm` | Certificate Manager: **classic** = global/`certificateMaps` scope, **regional** = `locations/<region>`; DNS authorization CNAME; Google-managed → no key download. |
| `azure-kv` | Key Vault certificate with integrated CA (DigiCert/GlobalSign) or App Service Managed Cert; key non-exportable option. |
| `digicert` | CertCentral API (existing code → move); CSR-based; OV/EV products; DCV via `dns-cname-token`. |
| `globalsign` | Atlas / MSSL API; CSR; DNS TXT. |
| `godaddy` | Certificates API; prepaid / good-as-gold balance check; CSR; DNS via GoDaddy Domains API. |
| `namecheap` | Reseller API (`namecheap.ssl.create/activate`); funds balance via `namecheap.users.getBalances`; CNAME DCV. Note: API requires whitelisted egress IP → run from fixed NAT IP. |
| `sectigo`, `lets-encrypt`, `vault`, `aws-pca` | Existing code, moved behind the interface. |
| `manual-import` | No-op driver; validation = parse/compare. |
| `gcp-public-ca` | Google Trust Services via ACME + EAB → exportable public certs. |
| `azure-appservice-cert` | Azure-purchased cert stored in Key Vault, exportable. |
| `oci-certificates` | Oracle OCI Certificates: private CA issuance + import of public certs for OCI LB. |

Every certificate records **`purchased_from`** (vendor/reseller) and **`issued_by`** (actual CA). Namecheap resells Sectigo; GoDaddy runs its own CA. A **CAA DNS check** runs before ordering, because switching CA at renewal fails if CAA doesn't allow the new CA.

Add `NAMECHEAP`, `AWS_ACM`, `GCP_CM` to `CaProvider` enum (shared-types) and Integrations catalog cards.

### 6.2 DNS validation
- `DnsProvider` interface: `upsertRecord(type: 'CNAME'|'TXT', name, value)`, `deleteRecord`, `listZones`. Implement Route 53, Azure DNS, Cloud DNS, Cloudflare (move existing), **GoDaddy DNS**, **Namecheap DNS** (note: Namecheap `setHosts` replaces the whole host list — must read-modify-write).
- `dns_validation_records` table: `request_id, type, name, value, mode (AUTO|MANUAL), status (PENDING|PROPAGATED|VALIDATED|FAILED), last_checked_at`.
- Propagation checker (pg-boss, every 60 s for 2 h then every 15 min up to 72 h): query authoritative NS + public resolvers (1.1.1.1, 8.8.8.8) before telling the CA to validate. UI shows "Validated in ~5–10 min" expectation and live state.
- Cleanup: delete auto-created records after issuance (configurable; ACM/GCP CNAMEs must stay for auto-renew).

### 6.3 Vendor wallets
- `ca_integrations` gets `wallet_balance_cents`, `wallet_currency`, `wallet_checked_at`, `low_balance_threshold_cents`.
- Hourly balance sync; alert tenant admin on low balance; `AWAITING_FUNDS` state retries when balance recovers. (OTP-gated vendor flows: surface as a manual "complete purchase in vendor portal" step — the platform never handles the OTP.)

---

## 7. WS4 — Identity, Keycloak SSO and RBAC

### 7.1 Roles (rename + add)
| Role (code) | Display | Key permissions |
|---|---|---|
| `SUPER_ADMIN` | Super Admin (vendor) | tenant onboarding, platform settings, marketplace; **no** tenant certificate data beyond counts/health |
| `SAAS_OPERATOR` | SaaS Operator (vendor) | tenants, plans, offers, billing |
| `TENANT_ADMIN` | Tenant Admin | gateways (register/delete), SSO config, users & roles, policies, projects |
| `CERT_MANAGER` (rename of `DEVOPS_ENGINEER`, keep alias for 1 release) | Certificate Manager / DevOps | create certificates, **allocate them to substations**, import, apply deploys; **cannot** register gateways or change RBAC |
| `CERT_CREATOR` (new, from manual notes) | Certificate Creator | purchase, import and choose placements on their own requests; cannot re-allocate existing certificates |
| `APPROVER` (new) | Approver (domain/product owner) | sees only certificates & requests in assigned projects/domains; approve/reject |
| `SECURITY_LEAD` | Security Lead | policies, revoke, approve (tenant-wide) |
| `AUDITOR` | Auditor / Monitoring | read-only inventory, expiry, compliance, audit — default for new SSO users |
| `READ_ONLY` | Viewer | read-only inventory |

Changes:
- `DEVOPS_ENGINEER` loses `GATEWAY_ENROLL` / `GATEWAY_MANAGE` (per discussion). `GATEWAY_OPERATOR` folded into `CERT_MANAGER`.
- New permissions: `CERT_IMPORT`, `APPROVAL_DECIDE`, `POLICY_MANAGE`, `PROJECT_MANAGE`, `SSO_MANAGE`, `BILLING_READ`.
- Replace per-endpoint `@Roles(...)` lists with `@RequirePermission(Permission.X)` + `ROLE_PERMISSIONS` from shared-types (single source of truth). Add **scope guard** for `APPROVER`: query filters by `project_id IN (user's projects)`.
- `project_members (project_id, user_id, role: OWNER|APPROVER|MEMBER)` — a user can be approver in some projects only.

### 7.2 Keycloak as identity broker
- Upgrade container to **Keycloak 26.x** (Organizations feature GA) — one realm `clm`, one **Organization per tenant**, customer IdPs (Entra ID OIDC, AD via LDAP federation or ADFS SAML, Google Workspace, AWS IAM Identity Center SAML, Okta) attached to the organization; home-IdP discovery by email domain.
- Portals use OIDC Authorization Code + PKCE (`oidc-client-ts`); backend validates JWT via JWKS (`passport-jwt` with `jwks-rsa`). Token claims: `tenant_id` (org attribute), `roles`, `projects`.
- Keep local password login as **fallback** for tenants without IdP (Keycloak local users), then remove `password_hash` login path from `auth.service.ts`.
- JIT provisioning: first login creates `users` row with default role `AUDITOR`; group → role mapping configurable per tenant (e.g. Entra group `CLM-Approvers-Payments` → `APPROVER` in project `Payments`).
- Vendor-side (Super Admin / SaaS Controller) uses a separate realm `clm-platform` with mandatory MFA.
- Tenant Portal **Settings → SSO**: wizard to add IdP (metadata URL / client id+secret), test login, domain verification (reuse `verified_domains`), group-mapping table.

### 7.3 Inline RBAC UI (action item #2)
- `TeamRbac.tsx`: role dropdown inline per row, project-membership chips (add/remove inline), "Approver for…" multi-select, invite with role + projects, SSO-managed badge (roles from IdP mapping are read-only unless overridden).
- Certificate request wizard step 7: shows resolved approvers; tenant admin can add approver inline (writes `approval_policies` / `project_members`).

---

## 8. WS5 — Cloud marketplace billing (SaaS Controller)

### 8.1 Data model
```sql
CREATE TABLE marketplace_listings (       -- one per cloud product listing
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider VARCHAR(16) NOT NULL,          -- AWS | AZURE | GCP | OCI
  product_ref VARCHAR(255) NOT NULL,      -- AWS product code / Azure offer+plan / GCP service name
  pricing_model VARCHAR(24) NOT NULL,     -- CONTRACT | USAGE | CONTRACT_WITH_USAGE
  dimensions JSONB NOT NULL,              -- [{key:"active_certificates", unit:"cert-month"}, {key:"gateways", ...}]
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT', UNIQUE (provider, product_ref));

CREATE TABLE private_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES marketplace_listings(id),
  tenant_id UUID REFERENCES tenants(id),  -- null while prospect
  buyer_name VARCHAR(255) NOT NULL, buyer_account_id VARCHAR(128) NOT NULL,   -- AWS acct / Azure tenant / GCP billing acct
  payment_schedule VARCHAR(16) NOT NULL,  -- ONE_TIME | MONTHLY | QUARTERLY | ANNUAL | USAGE
  term_months INT NOT NULL,               -- 12 | 36 | 120
  discount_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  pricing JSONB NOT NULL,                 -- per-dimension price, installments
  offer_url TEXT, external_offer_id VARCHAR(255),
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT', -- DRAFT | PUBLISHING | PUBLISHED | ACCEPTED | EXPIRED | WITHDRAWN
  expires_at TIMESTAMPTZ NOT NULL, created_by UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

CREATE TABLE marketplace_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id), listing_id UUID NOT NULL REFERENCES marketplace_listings(id),
  private_offer_id UUID REFERENCES private_offers(id),
  customer_identifier VARCHAR(255) NOT NULL,   -- AWS CustomerIdentifier / Azure subscriptionId / GCP entitlement
  status VARCHAR(24) NOT NULL,                 -- PENDING_ACTIVATION | ACTIVE | SUSPENDED | CANCEL_REQUESTED | CANCELLED | EXPIRED
  plan_tier VARCHAR(64), entitlements JSONB NOT NULL DEFAULT '{}',
  term_start TIMESTAMPTZ, term_end TIMESTAMPTZ, auto_renew BOOLEAN NOT NULL DEFAULT false,
  last_event_at TIMESTAMPTZ, UNIQUE (listing_id, customer_identifier));

CREATE TABLE metering_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES marketplace_subscriptions(id),
  tenant_id UUID NOT NULL, dimension VARCHAR(64) NOT NULL, quantity NUMERIC(18,4) NOT NULL,
  period_start TIMESTAMPTZ NOT NULL, period_end TIMESTAMPTZ NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL UNIQUE,      -- sub+dimension+period
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING',     -- PENDING | SENT | ACCEPTED | REJECTED | DUPLICATE
  provider_record_id VARCHAR(255), error_message TEXT, sent_at TIMESTAMPTZ);

CREATE TABLE subscription_change_requests (   -- formal cancellation / modification requests
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), subscription_id UUID NOT NULL REFERENCES marketplace_subscriptions(id),
  tenant_id UUID NOT NULL, type VARCHAR(16) NOT NULL,  -- CANCEL | UPGRADE | DOWNGRADE | EXTEND
  reason TEXT, status VARCHAR(16) NOT NULL DEFAULT 'OPEN', requested_by UUID, decided_by UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

CREATE TABLE marketplace_events (             -- raw inbound webhooks / SNS / Pub/Sub, for replay & audit
  id BIGSERIAL PRIMARY KEY, provider VARCHAR(16) NOT NULL, event_type VARCHAR(64), payload JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), processed_at TIMESTAMPTZ, error TEXT);
```
`billing_invoices` becomes a read model for "direct" customers only (or is dropped if all billing is via marketplaces).

### 8.2 Provider adapters (`modules/marketplace/providers/`)
| Provider | Onboarding / entitlement | Private offers | Metering |
|---|---|---|---|
| **AWS** | Fulfillment URL → `ResolveCustomer` (Metering API) → create/link tenant; `GetEntitlements` (Entitlement API) for contracts; SNS topics for subscribe/unsubscribe/entitlement-updated | Marketplace **Catalog API** `StartChangeSet` (CreateOffer / UpdatePricingTerms / UpdatePaymentScheduleTerms / ReleaseOffer) → offer URL | `BatchMeterUsage` hourly, per dimension, idempotent by timestamp |
| **Azure** | SaaS **Fulfillment API v2**: landing page → `resolve` → `activate`; webhook for Change/Suspend/Unsubscribe/Reinstate | Created in Partner Center (private offers API where available); CLM records offer + URL | Marketplace **Metering Service API** `usageEvent` / batch (hourly, within 24 h) |
| **GCP** | **Procurement API** (accounts/entitlements approve), Pub/Sub notifications | Created in Producer Portal; CLM records offer + URL | **Service Control API** `services.report` |
| **OCI** | Phase 2 — listing + manual reconciliation first | Manual | Manual / later |

Notes:
- Seller registration on each marketplace (and partner enablement workshops) is a **business prerequisite** — not code. Use each marketplace's test/limited listing for development.
- Metering worker (pg-boss hourly): compute usage per subscription from source of truth (`certificates` active, `gateways` with health `HEALTHY` in period), write `metering_records`, send, mark result. Never re-send an `ACCEPTED` key. Late-usage cutoffs per provider handled by alerting if a record is still `PENDING` past the window.
- Cancellation: buyers' cancel events from marketplaces update status; for multi-year contracts the UI only allows *"Request cancellation"* → `subscription_change_requests` reviewed by SaaS Operator.
- Entitlement enforcement: plan limits (`max_certificates`, `max_gateways`) derived from active subscription entitlements; soft-limit warnings at 80 %, hard block on new requests at 100 % (never block renewals of existing certs).

### 8.3 SaaS Controller UI
- **Listings:** per provider, dimensions, status.
- **Private offers:** create form (buyer name, cloud account ID, pricing model One-Time/Monthly/Quarterly/Annual/Usage, term 1/3/10 years, discount %, per-dimension prices, expiry) → preview → publish → copy offer URL; status tracking (Published → Accepted).
- **Subscriptions:** table across providers with status, term, renewal date, entitlements; drill-down with event history.
- **Metering:** per-subscription usage chart, records table (status, provider id, errors), "resend failed" action.
- **Change requests:** cancellation/modification queue.
- Tenant Portal → Settings → **Subscription** (read-only): plan, term, usage vs limits, "request change/cancellation".

> For the next review sync, ship these screens against the new API with seeded data (no fake IDs in production paths — the seed is labelled as demo).

---

## 9. WS6 — Key custody hardening & behavioural anomaly detection

### 9.1 Platform hardening (lessons from the pod-compromise incident)
- No central secret store containing customer private keys (see §2.3). Hub DB holds only public certs, CSRs, ARNs and sealed blobs.
- Separate service identities: `api`, `gateway-ingress`, `workers-procurement`, `workers-metering` each with their own DB role (RLS still applies) and their own minimal cloud IAM role; only `workers-procurement` can decrypt CA API credentials (KMS key policy with `aws:PrincipalTag` / encryption context = tenant id).
- CA/cloud credentials: move from app-level AES key to **KMS envelope encryption** with per-tenant encryption context; prefer **role assumption (STS / workload identity federation)** over stored access keys for customer clouds.
- Terraform state and infra secrets in a separate account; no runtime role can read them.
- Egress allow-list for workers (CA APIs, cloud APIs, marketplace APIs only).

### 9.2 Behavioural detection (CLM-level, feeds the SOC)
- Emit structured security events (`security_events` table + stream to SIEM via webhook / OpenTelemetry logs): every gateway poll (source IP, cert fp, latency), job result, credential decrypt (who/why), login, role change, approval.
- Baselines per principal (gateway, user, service identity) computed daily: usual source IPs/ASNs, poll cadence, job types, active hours, decrypt rate.
- Rules first, ML later: alert on new source IP for a gateway, poll cadence anomaly, decrypt from unexpected service, approval outside business hours, mass export/list of certificates, gateway requesting jobs for another tenant (should be impossible — alert anyway).
- Tenant Portal → Alerts gets a "Security" category; Super Admin gets a platform-level view. Integration targets: Splunk HEC, Microsoft Sentinel, AWS Security Lake (OCSF format).

---

## 10. Open decisions (need answers before WS2/WS5 start)
1. **Central secret store vs. gateway-generated keys** for non-cloud CAs (plan recommends gateway-generated keys + sealed import; no hub secret store).
2. **Prefetch window**: *resolved by manual notes: default 90 days, max 120.* (Jobs scheduled "3 months ahead" can only carry a certificate once it has been issued; the plan renews early — default 30 days before expiry — then prefetches the scheduled deploy.)
3. **Multi-gateway same-key**: duplicate certs per site (default) vs. sealed key transfer.
4. **Renewal approvals**: auto-approve renewals with unchanged parameters?
5. **Keycloak 26 upgrade** and whether vendor admins use a separate realm.
6. **Marketplace scope for v1**: AWS + Azure first, GCP next, OCI later?
7. **Poll interval default**: 5 min (discussion said 5–10).

---

## 11. Testing & rollout
- **Unit:** state-machine transition table (every from/event pair), policy evaluator, signature canonicalization, metering idempotency.
- **Integration:** Testcontainers Postgres for RLS (each new table: tenant A cannot read tenant B), pg-boss workers, mTLS guard (valid / expired / wrong-CA / revoked cert).
- **Agent:** Go tests for adapters with temp dirs + fake `nginx -t`; offline-continuity test (hub down, scheduled job runs, outbox flushes).
- **E2E (Playwright):** replace suite-5 (gateway portal) with gateway-dashboard suite; add request→approve→deploy, manual import, approver scoping, private offer creation.
- **Sandbox accounts:** DigiCert/GlobalSign test environments, Let's Encrypt staging, AWS Marketplace limited listing, Azure test offer.
- **Rollout:** feature flags `INGRESS_V2`, `CERT_REQUESTS_V2`, `KEYCLOAK_LOGIN`, `MARKETPLACE_BILLING`. Agent 2.0.0 supports v1 + v2 ingress for one release; hub alerts on any gateway still on v1 after 30 days.

---

## 12. Immediate action items for the next review sync (from the discussion)

| Action item | Deliverable for the sync | Owner | Plan ref |
|---|---|---|---|
| 1. Remove Edge Console; consolidate job counts, mTLS status, Manual Import into main portal | `gateway-portal` app + SSO jump removed; gateway list/detail with Allocated/Completed/Pending/In-Progress, health, mTLS cert expiry; Manual Import option in request wizard (UI + backend endpoint) | Dev 2 (UI), Dev 1 (jobs API, counters) | §4.4–4.5, §5.5 |
| 2. RBAC & approval mapping inline | New roles (`CERT_MANAGER`, `APPROVER`), projects, inline role/approver controls in Team settings + request wizard, real approval inbox | Dev 2 (UI), Dev 1 (approvals API) | §5.1, §5.4, §7 |
| 3. Marketplace & billing | Seller registration started (business); SaaS Controller screens for Listings, Private Offers, Subscriptions, Metering against new API with demo seed | Business + Dev 2 | §8 |
| Pre-req (not in discussion, but blocking) | WS0: authenticate gateway ingress, fix RLS gaps, remove hard-coded keys, migrations | Dev 1 | §3 |

---

## Appendix A — File-level change map

| Path | Change |
|---|---|
| `apps/backend/migrations/*` | **new** — versioned SQL |
| `apps/backend/src/shared/database/database.module.ts` | remove DDL/seeds, keep pool + RLS context |
| `apps/backend/src/modules/discovery/discovery.service.ts` | remove `CREATE TABLE`; discovery jobs become `gateway_jobs(kind=DISCOVERY)` |
| `apps/backend/src/modules/gateways/*` | portal API for summary/jobs; legacy ingress behind flag |
| `apps/backend/src/modules/gateway-ingress-v2/*` | **new** — mTLS listener, identity guard, poll/claim/result |
| `apps/backend/src/modules/jobs/*` | **new** — job creation, signing (KMS), health evaluator |
| `apps/backend/src/modules/cert-requests/*` | **new** — workflow, policy evaluator, approvals, projects |
| `apps/backend/src/modules/issuers/*` | **new** — split `ca-driver.service.ts` into drivers; DNS providers |
| `apps/backend/src/modules/marketplace/*` | **new** — listings, offers, subscriptions, metering, webhooks |
| `apps/backend/src/shared/auth/*` | OIDC/JWKS validation, permission guard, scope guard; remove jump tokens |
| `apps/backend/src/modules/certificates/certificates.service.ts` | remove fake PEM, stop passing private keys, bindings |
| `apps/backend/src/modules/lifecycle-scheduler/*` | pg-boss cron; renewal creates `certificate_requests(RENEWAL)` |
| `apps/gateway/*` (Go) | v2.0.0: identity, mTLS client, jobstore, executors/adapters, no web UI |
| `apps/gateway/runner.js` | dev simulator only; remove local web server |
| `apps/gateway-portal/` | **delete** |
| `apps/tenant-portal/src/features/gateways/*` | dashboard, job tables, remove SSO jump |
| `apps/tenant-portal/src/features/certificates/*` | request wizard, manual import, request detail timeline |
| `apps/tenant-portal/src/features/compliance/*` | real approval inbox, policy editor |
| `apps/tenant-portal/src/features/settings/*` | TeamRbac inline roles/projects, SSO setup, Subscription view |
| `apps/saas-controller/src/features/*` | listings, private offers, subscriptions, metering, change requests |
| `apps/super-admin/src/features/fleet/*` | fleet health uses new health_state + versions |
| `packages/shared-types/src/*` | roles/permissions, jobs, cert-requests, approvals, marketplace, CaProvider additions |
| `infra/docker/docker-compose.yml` | Keycloak 26, dev Gateway CA, second (mTLS) port |
| `infra/cloudformation/clm-satellite-gateway.yaml`, `apps/gateway/scripts/install.sh` | v2 enrollment, name/env/region params |
| `CLM_ARCHITECTURE_DIAGRAM.*` | update per §2.1 |
| `e2e/*` | replace suite-5; add workflow, import, approver-scope, offers suites |
