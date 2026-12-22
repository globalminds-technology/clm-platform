# CLM production readiness: gap review (12 Dec 2026)

Every backend module, the hub, the substation, the three portals and the infrastructure were reviewed in code. Every API call the portals make was cross-checked against the routes the backend serves (148 calls checked against 198 routes).

**Priority:** **P0** = must fix before production · **P1** = fix before scaling to many customers · **P2** = improvement

---

## 1. Platform security (backend core)

| # | Pri | Gap | Where |
|---|---|---|---|
| 1.1 | P0 | **No rate limiting anywhere.** Login, forgot-password, reset-password, register, check-email and hub enrolment can be hammered. The reset code is 6 digits (1 million options) with no attempt limit, so it can be brute-forced inside its 15-minute life. | `main.ts`, `auth.controller.ts` |
| 1.2 | P0 | **Tokens cannot be revoked.** The access token lives 7 days by default and the refresh token 30 days, and both are stateless. Logout, password reset, user deactivation, role change and tenant suspension do not end existing sessions. The JWT check never re-reads the user or tenant. | `auth.service.ts`, `jwt.strategy.ts` |
| 1.3 | P0 | **CORS allows any origin with credentials** when `CORS_ORIGINS` is not set (it falls back to `true`). | `main.ts` |
| 1.4 | P0 | **Database TLS does not verify the server** (`rejectUnauthorized: false`), so the connection is open to man-in-the-middle attacks. | `database.module.ts`, `admin-pool.ts` |
| 1.5 | P1 | No multi-factor sign-in for password users (only through company SSO). | auth |
| 1.6 | P1 | `GET /auth/check-email` is public and tells anyone whether an email has an account. | `auth.controller.ts` |
| 1.7 | P1 | The API docs (`/api/docs`) are always public, including in production. | `main.ts` |
| 1.8 | P1 | The SaaS Controller and Super Admin keep the 7-day access token in `localStorage`, where any XSS can read it. | both `AuthContext.tsx` |
| 1.9 | P1 | Production can start with missing URLs: `API_URL`, `PORTAL_URL` and `KEYCLOAK_URL` silently fall back to `localhost`, so emails and install scripts would carry localhost links. They should fail at startup like the secrets do. | 8 places |
| 1.10 | P1 | The encryption master key is a plain environment variable. There is no KMS or Vault, and no envelope encryption per tenant. | `crypto.service.ts` |
| 1.11 | P2 | No global auth guard. Every controller adds its own guard today (all do), but a new controller is open by default. | `app.module.ts` |

## 2. Reliability and operations

| # | Pri | Gap |
|---|---|---|
| 2.1 | P0 | **The readiness check is fake.** `/health/readiness` always returns database UP and Redis UP without checking anything, so a load balancer would send traffic to a broken instance. |
| 2.2 | P0 | **No CI pipeline.** `.github/workflows` is empty: nothing runs typecheck, lint, tests or builds on a push or PR. |
| 2.3 | P0 | **No backend container image.** The hub and substation have Dockerfiles, but the backend has none, and there is no deployment definition for it (`infra/terraform` is empty). |
| 2.4 | P1 | No monitoring: no metrics, no tracing, no error tracking (no Sentry or OpenTelemetry), and plain-text logs instead of structured JSON. |
| 2.5 | P1 | No data retention. `audit_logs`, `security_events`, `gateway_jobs`, job events, hub heartbeats and the pg-boss archive grow forever. |
| 2.6 | P1 | Migrations run automatically on every backend start (`DB_AUTO_MIGRATE` defaults to on). In production they should run once, as a release step. |
| 2.7 | P1 | No database statement timeout, and the pool size is fixed at 20 per instance. |
| 2.8 | P1 | Backup and restore are not documented or tested (Neon point-in-time recovery window, restore drill). |
| 2.9 | P2 | Redis is in docker-compose but the backend does not use it. Either remove it or use it for rate limiting (1.1). |

## 3. Tests

| # | Pri | Gap |
|---|---|---|
| 3.1 | P0 | **Zero backend unit or integration tests** across all 20 modules, and no `test` script. |
| 3.2 | P1 | Hub: 0 tests. Substation: 2 test files (keystore sealing, Tomcat keystore). |
| 3.3 | P1 | Portals: 0 component tests. There are 35 Playwright end-to-end tests, but they leave test data in the database. |
| 3.4 | P1 | No end-to-end run of the real chain: hub, substation, CA, renewal, install and rollback. |

## 4. Backend modules, one by one

| Module | Pri | Finding |
|---|---|---|
| **auth** | P0 | See 1.1 and 1.2. Also: forgot-password returns the reset code in the response whenever `NODE_ENV` is not exactly `production`. |
| **account** | P2 | No defect found beyond the missing tests. |
| **acme** (ACME server) | P1 | `revoke-cert` marks the certificate revoked in the database only. Nothing is published for clients to check (see internal CA). |
| **admin** | P2 | Quotas can be edited, but see the plan limits finding under **plans**. |
| **audit-logs** | P1 | No retention or export. Deleting a tenant fails because of the `no_delete_audit_logs` rule, so a customer cannot be offboarded without manual database work. |
| **ca-integrations** | P1 | Provider credentials are encrypted only with the shared master key (1.10). |
| **certificates** | P0 | **Revoke only changes the database row.** It does not revoke at the public CA, and the internal CA publishes no CRL or OCSP, so a revoked certificate is still trusted everywhere. |
| **certificates** | P1 | The certificate limit is checked on manual add with two different rules (one ignores the plan). Certificates created by requests, imports, discovery and cloud inventory are not counted, so the limit can be bypassed. |
| **cloud-accounts** | P1 | Same master-key-only encryption for cloud credentials. |
| **discovery** | P1 | Discovered certificates bypass the certificate limit (see certificates). |
| **domains** | P2 | No defect found beyond the missing tests. |
| **gateways** | P1 | Still serves the old Node `runner.js` (`GET ingress/gateway/runner.js`), and `apps/gateway/runner.js` and `gateway-src.tar.gz` are still committed, although the Go substation replaced them. |
| **hub-monitor** | P2 | No defect found. |
| **identity** (Keycloak) | P1 | Keycloak runs from docker-compose only. There is no production setup: high availability, database, backups, admin credential rotation. |
| **issuance** | P1 | Higher-assurance (OV/EV) orders wait on a person at the CA with no reminder or timeout alert. |
| **lifecycle-scheduler** | P0 | **Expiry alerts ignore the tenant's alert settings.** They always go to the first admin, always at 7 days, and never to Slack or Teams. The "Alert threshold", "Recipient email" and "Slack/Teams webhook" saved on the Alerts screen are not used for certificate alerts. |
| **lifecycle-scheduler** | P1 | **No maintenance window for auto-renewals.** A renewal of a certificate whose request was "Scheduled" is switched to install immediately (`requests.service.ts:210`). |
| **marketplace** | P1 | AWS Marketplace is the only way to pay. Direct customers cannot be billed (no card or invoice billing). |
| **plans** | P1 | See the certificate limit bypass. The gateway limit is checked at enrolment only. |
| **security** | P2 | Slack and SIEM webhooks are sent for security events, but there is no delivery retry queue. |
| **tenants** | P1 | Tenant delete fails (audit rule). No customer data export for GDPR or an exit request. |
| **users** | P0 | Deactivating a user or changing their role does not take effect until their token expires (1.2). |
| **workflow** | P2 | No defect found beyond the missing tests. |

## 5. Hub (main gateway, Go)

| # | Pri | Gap |
|---|---|---|
| 5.1 | P1 | No rate limit on enrolment or polling. |
| 5.2 | P1 | No metrics endpoint. The health route says "ok" without checking the database. |
| 5.3 | P1 | Production certificates and the job signing key are read from files. There is no KMS or HSM and no rotation runbook. `devpki` must never be used in production. |
| 5.4 | P2 | Good already: mTLS, Ed25519-signed jobs, timeouts, graceful shutdown, a distroless non-root image. |

## 6. Substation (Go)

| # | Pri | Gap |
|---|---|---|
| 6.1 | P1 | Install targets today: PEM files with a reload command (nginx, Apache, HAProxy and similar), Kubernetes secrets, Tomcat keystore, and the Windows store / IIS. Missing: F5, Citrix ADC, AWS/Azure load balancers from the substation, and generic Java keystores. |
| 6.2 | P1 | No signed release pipeline. Upgrades check an HTTPS URL plus SHA-256, but nothing builds, signs or publishes the binaries. |
| 6.3 | P2 | Good already: signed jobs, allowed-path checks, backup and rollback on install, and sealed key storage. |

## 7. Portals

| # | Pri | Gap | Where |
|---|---|---|---|
| 7.1 | P0 | **"Send test alert" is broken.** It calls `POST /alerts/test`, which does not exist. The real route is `POST /lifecycle-scheduler/send-test-alert`. | `AlertsView.tsx:73` |
| 7.2 | P1 | No error boundary in any of the three portals: one crashing component blanks the whole app. | all |
| 7.3 | P1 | No security headers on the hosted frontends (CSP, HSTS, frame options). `vercel.json` only has a rewrite. | `vercel.json` |
| 7.4 | P2 | Dead client code: `deployments.*` and `gateways.getCommands` call routes that do not exist. Nothing in the UI uses them. | `packages/api-client` |
| 7.5 | P2 | React warning: a button nested inside a button. | tenant portal |
| 7.6 | P2 | The "Monitoring" product is listed as "Coming soon". | products |
| 7.7 | P2 | The legacy compliance check for unmanaged certificates only covers the old gateway setup. | compliance |

---

## Suggested order

1. **Week 1 (security P0):** rate limiting (1.1), token revocation and short access tokens (1.2), strict CORS (1.3), DB TLS verification (1.4), user deactivation taking effect (users).
2. **Week 2 (broken features P0):** expiry alerts using the tenant settings and Slack (lifecycle-scheduler), the test alert button (7.1), real revocation with an internal CA CRL/OCSP (certificates).
3. **Week 3 (ship P0):** real readiness check (2.1), CI pipeline (2.2), backend Dockerfile and deployment (2.3), backend tests for auth, workflow, renewal and RLS (3.1).
4. **Then P1:** monitoring, retention, quota enforcement, maintenance windows, KMS, error boundaries and security headers, legacy runner removal, tenant offboarding.
