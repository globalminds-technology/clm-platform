# CertFlow Platform: Phase-by-Phase Roadmap

**Date:** 2026-12-09 · **Branch:** `Ashok` (commit `2f190f5`)
**Builds on:**
- [Architecture v3](../CLM_ARCHITECTURE_V3.png)
- [Purchase & apply flow](../CLM_PURCHASE_APPLY_FLOW.png)
- [Requirements](CLM_V2_REQUIREMENTS_CONSOLIDATED.md)
- [Implementation plan](IMPLEMENTATION_PLAN_2026_12_08_ARCHITECTURE_V2.md)
- [Market comparison](CLM_MARKET_COMPARISON_2026_12.md)

---

## 1. Where we are today

### 1.1 Design work: done ✅
| Item | Status |
|---|---|
| Architecture v3 (platform owner → tenant → products → main gateway → substations) | Done |
| Purchase → approval → apply flow (16 steps, swimlanes) | Done |
| Meeting notes + manual notes consolidated, questions answered | Done |
| Market comparison vs Keyfactor, Venafi/Palo Alto, DigiCert, Sectigo, AppViewX | Done (desk research; trials pending) |
| Decisions taken | Hub/substation model, pull-only over mTLS, Edge Console removed, Keycloak SSO, products enabled per substation, Monitoring as a later product, **ACME support added**, **main gateway and substation written in Go (main gateway as a separate service)**, **renewals auto-approve by default (humans approve new certificates and exceptions)**, job hold rules (below) |

**Job hold rules (agreed):**
1. A job can only wait as long as its certificate is still valid. It must run before the certificate expires, with a safety margin.
2. For longer plans, schedule the renewal, not the certificate. The hub sends a fresh certificate just before each deploy.

### 1.2 Code: what exists vs. what is demo-only
| Area | In code today | Real or demo? |
|---|---|---|
| 3 portals (Tenant :3000, SaaS Controller :3001, Super Admin :3002) + Gateway Portal :8080 | Yes | Real UI, PostgreSQL-backed |
| Tenant isolation (RLS) | Yes | Real, but **some newer tables are not isolated** |
| Gateway enrollment + heartbeat + commands | Yes (30 s heartbeat) | Works, but **gateway endpoints are not authenticated** and there is no mTLS |
| Gateway agent | Go daemon + Node runner | Linux only; Node runner has a local web UI (to be removed) |
| Certificate inventory, renew, revoke, deploy | Yes | Partly real; **creating a cert without a PEM makes a fake one** |
| CA drivers | DigiCert, Sectigo, Let's Encrypt, Vault, AWS PCA, internal | Real code paths |
| DNS automation | Route 53, Azure DNS, GCP DNS, Cloudflare (TXT) | Real |
| Discovery (network scan, heartbeat ingest) | Yes | Real |
| Approval queue | UI only | **Mock data, no backend** |
| Billing / metering | Invoice table | **Synthetic AWS IDs, no marketplace integration** |
| Keycloak | Container + gateway jump token | Not used for portal login yet |
| AWS gateway provisioning (CloudFormation) | Yes | Real |

**In one line:** the portals and the basic gateway loop are working. The security model, the approval workflow, real billing and the new hub/substation design are **not built yet**.

---

## 2. Phase plan

Estimates assume **2 developers** (Dev 1 = backend/agent, Dev 2 = frontend). Each phase ends with something that can be demoed.

```
Phase:   1        2            3            4             5          6           7          8
Weeks:   1-2      3-5          6-8          9-12          13-15      16-18       19-21      later
         Found.   Main GW &    Cert         Issuers,      Identity & Marketplace Windows &  Monitoring
         & sec.   substations  workflow     DNS & ACME    accounts   billing     hardening  product
```

### Phase 1: Foundations & security fixes (weeks 1–2)
**Goal:** a safe base to build on.

**Scope:**
- Versioned database migrations.
- Tenant isolation on every table.
- Remove hard-coded keys and fake data paths.
- Background job runner (pg-boss).
- **Lock down gateway endpoints** so nobody can pull jobs with just a gateway ID.

**Done when:**
- A fresh database builds from migrations only.
- The tenant-isolation check passes for every table.
- Unauthenticated calls to gateway endpoints are rejected.

**Demo:** none to customers (internal milestone).

### Phase 2: Main Gateway & Substations (weeks 3–5)
**Goal:** the new pull-only model working end to end on Linux.

**Technology (decided 2026-12-09):** both the main gateway and the substation are **Go**.
- **Main gateway:** a separate Go service. It terminates mTLS from substations, signs jobs, hands out queued jobs and receives results. NestJS stays the brain (approvals, policy, CAs, billing, portals) and writes jobs to the shared PostgreSQL job table. The `/ingress/gateway/*` endpoints move out of NestJS.
- **Substation:** a single Go binary for Linux, with Windows in Phase 7. It replaces `runner.js`. Port its real features: file-path deploy with backup and rollback, network scan, HTTP-01, self-upgrade. Drop the local web UI.
- Estimate impact: likely +2 weeks on this phase; later phases shift accordingly.

**Scope:**
- One main gateway per tenant.
- Substation enrollment with its own certificate (mTLS).
- Poll every 5–10 minutes.
- Signed jobs, with local job cache and **job hold rules**.
- Execution profiles (NGINX, Apache, PostgreSQL, MongoDB, file paths).
- Discovery jobs.
- Gateway details page: allocated, done, in progress, failed; version; location; health.
- **Remove the Edge Console.**

**Done when:**
- A substation with no inbound ports gets a job, installs a certificate, reloads NGINX and reports back.
- A held job still runs while the hub is stopped.
- An expired certificate job is refused.

**Demo:** "Install a substation in a private network and watch it work."

### Phase 3: Certificate workflow (weeks 6–8)
**Goal:** the full Request → Approve → Procure → Deploy flow.

**Scope:**
- Products and owners.
- Auto-created entries for unknown subdomains.
- Policy check.
- Approvals by product owners (1 or many), with **renewals auto-approved by default**.
- Placements (DC + DR).
- Apply modes: auto, manual (Apply button), scheduled.
- Manual import (certificate, chain, private key encrypted for the substation).
- Real approval inbox, replacing the mock.

**Done when:** a wildcard request with DC + DR placements goes through approval, is issued, and is deployed by both substations on schedule.

**Status (2026-12-09): implemented.** Products/owners/approvers with budgets, auto-created UNASSIGNED names, policy check (names, type, key, placements, schedule, CAA), N-of-M approvals with self-approval blocked and renewals auto-approved, per-placement keys generated on each substation (GENERATE_CSR -> per-tenant internal CA or CA integration -> INSTALL_CERT), apply modes AUTO / SCHEDULED / MANUAL (Apply button), manual import with the key encrypted per substation (X25519-HKDF-SHA256-A256GCM, IMPORT_KEY job), real approval inbox. Verified: wildcard DC + DR request approved, issued and deployed by both substations on schedule. Also verified: renewal (auto-approved, new keys, redeployed on DC + DR) and import up to Apply. Still to test in the testing phase: the imported certificate landing on the host after Apply.

**Demo:** the full purchase-and-apply story.

### Phase 4: Issuers, DNS & ACME (weeks 9–12)
**Goal:** buy or issue from any supported source and validate automatically.

**Scope:**
- **Issuers:**
  - AWS ACM (with/without export, multi-account/region)
  - GCP Certificate Manager
  - Azure Key Vault
  - Oracle OCI
  - DigiCert, GlobalSign, Sectigo, GoDaddy, Namecheap
- Record "purchased from" vs "issued by".
- **CAA check** before ordering.
- Wallet balance check.
- **DNS:** CNAME/TXT automation for Route 53, GoDaddy, Cloudflare and others, or show the record for manual entry.
- **ACME server**, so cert-manager, certbot and load balancers can request certificates under our policies.

**Done when:**
- An ACM certificate in two accounts shows as one certificate.
- A Namecheap order completes with an automatic CNAME.
- Kubernetes cert-manager gets a certificate from our ACME endpoint.

**Demo:** "Pick any CA; DNS validation happens by itself; Kubernetes teams self-serve via ACME."

**Status (2026-12-09): built, not yet tested against live accounts (testing phase).**
- Issuers: Namecheap (create/activate with DNS CNAME validation, balance), GoDaddy, GlobalSign Atlas (mTLS, quota), AWS ACM (exportable or not), Google Certificate Manager (DNS authorizations, key stays in Google), Azure Key Vault (exportable), OCI Certificates (private CA). DigiCert and Sectigo still issue through the existing CA driver; DigiCert also gets a balance check.
- Every external order is tracked in `issuer_orders`. CAA and wallet balance are checked right before ordering. Validation records are published automatically or shown for manual entry. A poller finishes pending orders. Each certificate records "purchased from" and "issued by".
- Cloud-exported keys are encrypted for the substation at once (IMPORT_KEY). Cloud-only issuers need no placements; the certificate's cloud location is recorded.
- DNS automation: Route 53, Cloudflare, GoDaddy, Namecheap, Azure DNS, Cloud DNS, OCI DNS (zones discovered automatically). ACME dns-01 uses these first.
- Cloud inventory: AWS ACM (all configured regions), Google Certificate Manager, Azure Key Vault, OCI. Runs daily and on demand. Certificates are matched by fingerprint, so one certificate in two accounts shows as one certificate with two locations.
- ACME server (RFC 8555) at `/api/v1/acme/directory`. EAB is required. Each key is bound to a product or an allow-list, an issuer (internal CA by default) and a maximum validity. Supports http-01 and dns-01, finalize and revoke. The portal shows ready-to-use cert-manager and certbot snippets.
- To verify in the testing phase (needs sandbox accounts and a cluster): ACM certificate in two accounts shows once; a Namecheap order completes with an automatic CNAME; cert-manager gets a certificate from the ACME endpoint.


### Phase 5: Identity & platform accounts (weeks 13–15)
**Goal:** proper login and the AWS-style account model.

**Scope:**
- Keycloak 26 with one organization per tenant: Entra ID, AD, Google, AWS IAM Identity Center.
- **Tenant roles:** Tenant Admin, Cert Manager, Cert Creator, Approver, Auditor (per product).
- **Owner roles:** Super Admin, Operator, Billing.
- **SaaS Controller split** into an owner area and a tenant area (account console).
- **Products enabled per tenant and per substation.**

**Done when:**
- A tenant user logs in with their company SSO and sees only their permitted product screens.
- Owner screens are unreachable for tenants.

**Demo:** "Log in with your company account; enable products per substation."

**Status (2026-12-09): built; the live SSO login is checked in the testing phase (needs Keycloak 26 and a test IdP).**
- Keycloak 26 (`infra/docker`, realm `clm`, Organizations on). The backend creates one organization per tenant and pushes each tenant IdP to it: Entra ID, Google, Okta, generic OIDC (client secret encrypted at rest) and AWS IAM Identity Center, AD FS, generic SAML (metadata URL). Only verified email domains are routed, so a tenant cannot capture another company's users.
- Login: the portal and the SaaS Controller find the IdP from the email domain and redirect with PKCE. The backend exchanges the code, checks the ID token (signature, issuer, audience, expiry), the organization and the domain, creates the user on first login, maps IdP groups to a role and to product memberships, then issues the normal CertFlow session. Password sign-in can be turned off per tenant (Tenant Admins keep it for emergencies).
- Roles: Tenant Admin, Cert Manager, Cert Creator, Approver, Auditor; owner roles Super Admin, Operator, Billing. Permissions come from one shared table (`ROLE_PERMISSIONS`) used by the API guard and the screens. Cert Creators and Approvers only see certificates and requests of their products. Owner roles cannot be granted by tenants or through SSO.
- Products: CLM and Monitoring (coming soon) per tenant and per substation. CLM endpoints refuse tenants without CLM; jobs are refused for substations that do not run it.
- SaaS Controller: owner area tabs depend on the owner role (Billing sees plans and billing only) and show product switches per tenant. Tenant Admins get an account console: organization, products and substations, identity & SSO (IdPs, group mappings, password sign-in), users & roles, plan.
- Update (2026-12-10): the account console moved into the Tenant Portal as the **Account** page (Tenant Admin only). The SaaS Controller is now for platform staff only; Settings' old Team & RBAC tab was replaced by Account > Users & Roles.
- Update (2026-12-11): the SaaS Controller has a view-only **Main Gateway** page (SaaS Operator and Super Admin): hub up/down from a 30-second heartbeat (`hub_instances`), hub certificate expiry, every tenant's substations, and the job queue (upcoming, stuck, failed) with a job timeline. Job payloads and keys are never shown; staff cannot change tenant jobs.
- Update (2026-12-11): the Tenant Portal has a **Main Gateway** overview (same readers as Substations): connection to the main gateway, certificates by location (cloud provider or substation location), expired/expiring certificates with where they were purchased and which substations hold them, current plan and usage, substations with their heartbeat, and scheduled/late/failed jobs. The old Gateways menu item is now called **Substations**.
- Fixed on the way: since Phase 4 the ACME body parser stopped Nest from parsing JSON bodies on every other endpoint.

### Phase 6: Marketplace billing, AWS first (weeks 16–18)
**Goal:** no invoices; AWS bills and pays us.

**Scope:**
- AWS Marketplace public listing and private offers (one-time, monthly, quarterly, yearly, multi-year).
- Customer onboarding from the marketplace.
- Subscriptions and change/cancel requests.
- Hourly usage metering.
- Billing views in both SaaS Controller areas.

**Done when:** a test buyer accepts a private offer, the tenant is created automatically, and metering records are accepted by AWS.

**Demo:** "Sell through AWS in minutes."

*Business prerequisite (start now): AWS Marketplace seller registration.*

**Status (2026-12-09): built; live AWS checks are in the testing phase (needs a published listing, a test buyer and IAM permissions).**
- Fulfillment URL `POST /api/v1/marketplace/aws/register` resolves the buyer (ResolveCustomer: AWS account id + license ARN, the current integration model) and sends them to `/marketplace/onboard` in the tenant portal. One form creates the organization and its Tenant Admin, linked to the AWS agreement (sign-up link is single-use, 24 h).
- Entitlements (GetEntitlements) set the plan: each contract dimension in the listing maps to a tier and limits (editable in the owner Billing tab). Contracts of any term (one-time, monthly, quarterly, yearly, multi-year, private offers) arrive the same way. A tenant whose agreement ends is suspended.
- Hourly metering: a job records usage per metered dimension (managed certificates, online substations, paid CA orders) once per hour and sends it with BatchMeterUsage (LicenseArn + account id, 25 per call). Records are idempotent per hour, retried until AWS accepts them, and marked expired after AWS's 6-hour window. Units included in a contract are not billed again.
- Events: SNS topics (signature checked, topic allow-list, auto-confirm) and EventBridge (API destination with a shared key) for subscribe, unsubscribe and entitlement/agreement changes. On "unsubscribe pending" the last hour is metered at once.
- Change and cancel requests: tenants ask from the account console (upgrade, downgrade, renewal, term change, cancel); owners answer with an AWS private offer and track the request in the owner Billing tab.
- Billing views: owner area (subscriptions, metering health, problems, dimensions, requests, AWS events) and account console (plan, channel, contract, hourly usage sent to AWS, requests). Direct tenants still get invoices; marketplace tenants no longer do (AWS bills them).
- Also fixed: tenants created after migration 0010 had no products, so CLM was blocked for new sign-ups; a trigger now enables CLM for every new tenant.
- Backend env: `AWS_MARKETPLACE_PRODUCT_CODE`, `AWS_MARKETPLACE_SNS_TOPIC_ARNS`, `AWS_MARKETPLACE_EVENTS_KEY`; the AWS identity needs `aws-marketplace:ResolveCustomer`, `aws-marketplace:BatchMeterUsage` and `aws-marketplace:GetEntitlements`.

### Phase 7: Windows & hardening (weeks 19–21)
**Goal:** enterprise readiness.

**Scope:**
- Windows substation: IIS, Windows certificate store, MS SQL.
- More adapters (Tomcat/Java keystore, HAProxy, Kubernetes secrets).
- Security event logging and anomaly alerts for the SOC.
- Key protection hardening.

**Done when:** an IIS binding is renewed and rolled back automatically on failure.

**Status (2026-12-09): built; live Windows/IIS, SQL Server and Kubernetes checks are in the testing phase.**
- Windows substation: the Go binary runs as the `CertFlowSubstation` Windows service (installed by `install.ps1`, restarted by the SCM after failures and self-upgrades; the running .exe is renamed aside on upgrade). State lives in `%ProgramData%\CertFlow\Substation`, limited to SYSTEM and Administrators. The portal's enroll dialog shows the PowerShell install command.
- IIS: the certificate is imported into `LocalMachine\My` (or WebHosting) with a non-exportable key and intermediates in `CA`; the HTTPS binding (site, SNI host, IP, port) is switched to the new thumbprint, then a TLS handshake must serve it. If not, the binding goes back to the previous certificate (or the new binding is removed) automatically.
- Windows certificate store (import only) and MS SQL Server (registry thumbprint, private-key read access for the SQL service account, service restart; the previous certificate is restored if SQL Server does not come back).
- More adapters: HAProxy (PEM bundle, `haproxy -c`, reload), Tomcat (PKCS#12 keystore; password only in local config), Kubernetes TLS secrets (local kubectl; secrets passed on stdin; previous secret restored on failure). All PowerShell/kubectl calls are fixed scripts with validated values, never job-supplied commands.
- Key protection: substation private keys are sealed at rest (AES-256-GCM, key id as associated data). The master key is DPAPI machine-protected on Windows, a TPM-bound systemd credential on Linux when available (installer), else a 0600 file. Older plaintext keys are sealed on first read; an unreadable key-encryption key is never silently replaced.
- SOC: append-only, per-tenant hash-chained security event log (sign-ins, blocked sign-ins, permission denials, admin/SSO/CA changes, key uploads and imports, substation rollbacks, revocations), checked daily. Ten anomaly rules (brute force per account and per IP, sign-in after failures, admin from a new IP, access probing, rollback bursts, mass revocation, key-import bursts, admin-change bursts, broken log chain) open de-duplicated alerts with e-mail/Slack notice. SIEM: HMAC-signed HTTPS webhook per tenant (no private addresses), CEF/NDJSON export, and one JSON log line per event. Views: Security in the account console, cross-tenant SOC panel in the owner area. New permission `SECURITY_MANAGE` (Tenant Admin, Security Lead).
- Backend env (optional): `PLATFORM_SECURITY_EMAIL` for platform-level alerts. Run migration `0012` before deploying.

### Phase 8: Monitoring product (later)
CloudWatch-style logs, metrics, alarms and dashboards on substations where Monitoring is enabled, sharing the same agent, SSO and billing.

### Backlog (from the market comparison, not scheduled)
- ServiceNow integration
- Bulk "switch CA"
- Backup substations (high availability)
- HSM/TPM key protection
- Microsoft ADCS connector
- EST/SCEP
- ACME ARI

---

## 3. Dependencies and risks
| Item | Depends on / risk | Mitigation |
|---|---|---|
| Phase 2 | Phase 1 security fixes | Do not skip Phase 1 |
| Phase 3 approvals | Basic roles exist today; full SSO roles come in Phase 5 | Use current role system first, migrate in Phase 5 |
| Phase 4 CA sandboxes | DigiCert / GlobalSign / Namecheap sandbox accounts | Request accounts in Phase 1 |
| Phase 6 | AWS Marketplace seller approval takes weeks | Start registration now |
| Certificate lifetimes | Max 200 days now, 100 days from Mar 2027, 47 days from Mar 2029 | Automation and auto-approved renewals by default |
| Open decisions | Key storage choice; Cert Creator vs Cert Manager boundary; ACM DC+DR approach; marketplace order after AWS | Close before Phase 3 |

## 4. Testing phase status (2026-12-09)

Verified locally:
- Playwright suites 1–6 pass (suite 6 is new: billing, Marketplace, SOC security log and alerts).
- Phase 7 on a real hub and Linux Go substation (17/17): Tomcat PKCS#12 keystore installed; HAProxy and nginx installs rolled back on failure, with the previous certificate still served; substation keys and KEK sealed at rest; INSTALL_ROLLED_BACK events in the SOC log.
- Phase 5 company SSO on Keycloak 26: a customer OIDC IdP, home-IdP discovery by email domain, first login creates the user with the group-mapped role, SSO_LOGIN audited.
  Fixes found by this test: the realm export used scopes Keycloak did not create (`invalid_scope`); the organization lookup searched by alias, so a second sync failed with 409; a stale admin token after a Keycloak restart gave 401.

Still needs real accounts or hosts:
- AWS: `aws-marketplace:BatchMeterUsage` / `ResolveCustomer` for the backend IAM user, a Marketplace listing and a test buyer (private offer, tenant auto-created, metering accepted).
- Windows Server with IIS and SQL Server: binding renewal and rollback, SQL Server certificate swap.
- A Kubernetes cluster: TLS secret install and rollback.
- Live CA and cloud accounts: DigiCert/GlobalSign/Namecheap orders with automatic DNS CNAME, ACM in two AWS accounts, cert-manager through the ACME server.
