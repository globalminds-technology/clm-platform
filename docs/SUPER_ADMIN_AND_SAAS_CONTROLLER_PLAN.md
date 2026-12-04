# Execution Plan: Super Admin & SaaS Controller Portals (100% Real & Connected)

This plan covers everything needed to connect **Super Admin Portal** (`apps/super-admin`) and **SaaS Controller Portal** (`apps/saas-controller`) end-to-end to the NestJS backend (`apps/backend`) and PostgreSQL—with zero mock data.

---

## Phase 1: Audit, Auth & Environment Foundation
1. **Codebase Audit:**
   - Scan `apps/super-admin/src` and `apps/saas-controller/src` for any hardcoded mock arrays, `localStorage`-only state, or stubbed handlers.
   - Verify all API calls go through `packages/api-client` or authenticated `VITE_API_URL` endpoints.
2. **RBAC & Auth Enforcement:**
   - Enforce `Role.SUPER_ADMIN` on Super Admin endpoints and `Role.SAAS_OPERATOR` / `Role.SUPER_ADMIN` on SaaS Controller endpoints.
   - Verify login flow (JWT + Keycloak OIDC) works cleanly in both portals and respects token refresh/logout.
3. **CORS & Env Vars:**
   - Ensure backend `CORS_ORIGINS` includes both deployed portal URLs and local dev ports (`3001`, `3002`, etc.).

---

## Phase 2: Super Admin Portal (Platform Tech & Infra Ops)
1. **Cross-Tenant Fleet Health & Endpoints (Real DB + AWS):**
   - Add backend admin endpoints (`GET /admin/fleet/overview`, `GET /admin/fleet/gateways`, `GET /admin/fleet/cloud-accounts`) aggregating all tenants' gateways (`ONLINE`, `OFFLINE`, `TERMINATED_IN_AWS`), AWS/GCP/Azure endpoints, and on-prem VMs from PostgreSQL.
   - Allow Super Admin to trigger `sync-aws-status` or `upgrade` on any gateway in the fleet.
2. **SSL Vendor Purchasing & Reseller Ledger (PostgreSQL):**
   - Create `ssl_vendor_orders` / `vendor_accounts` tables in PostgreSQL to track commercial CA reseller balances, DigiCert/Sectigo/Entrust vendor integrations, and paid certificate purchase orders.
3. **Operational Audit Logs:**
   - Connect the Super Admin Audit view to PostgreSQL `audit_logs` filtered by operational events (`GATEWAY_ENROLLED`, `GATEWAY_OFFLINE`, `GATEWAY_UPGRADED`, `COMMAND_DISPATCHED`, `CERT_DEPLOY_FAILED`).

---

## Phase 3: SaaS Controller Portal (Business Ops, Billing & Governance)
1. **Organizations & Subscription Management (PostgreSQL):**
   - Connect Organizations list to real `tenants` table (`GET /admin/tenants`, `PATCH /admin/tenants/:id/tier`, `PATCH /admin/tenants/:id/status` for `ACTIVE` / `SUSPENDED` and `max_certificates` / `max_gateways` quotas).
   - Verify quota/tier changes immediately reflect in the **Tenant Portal** (e.g., Paid CA access, cert limits).
2. **Plans & Metered Cloud Billing (PostgreSQL):**
   - Connect subscription plans (`plans` table) and metered usage calculation (active certificates, online gateways, paid CA orders per tenant) to real PostgreSQL queries.
   - Persist billing records / invoices (`billing_invoices` table) so metered billing is real and auditable.
3. **Gateway Version Release Manager (Move In-Memory → PostgreSQL):**
   - Replace the in-memory `this.releases` array in `apps/backend/src/modules/gateways/gateways.service.ts` with a PostgreSQL `gateway_releases` table (`GET /gateways/releases`, `POST /gateways/releases`).
   - Ensure publishing a release in SaaS Controller persists across backend restarts and appears immediately in Tenant Portal for 1-click `UPGRADE_VERSION` rollouts.
4. **Legal & Regulatory Global Audit:**
   - Connect Regulatory Audit view to PostgreSQL `audit_logs` filtered for compliance/legal events (`CERT_ISSUED`, `CERT_REVOKED`, `CERT_RENEWED`, `USER_ROLE_CHANGED`, `TENANT_CREATED`) with real CSV/JSON export.
5. **Multi-Product Sidebar & Remaining `localStorage` Cleanup:**
   - Ensure multi-product navigation (CLM, Observability, Post-Quantum Crypto) routes cleanly.
   - Migrate the last 2 Tenant Portal `localStorage` settings (Alert notification preferences in `AlertsView.tsx` and Compliance policy toggles in `CryptoPolicyList.tsx`) to PostgreSQL (`tenant_settings`).

---

## Phase 4: Build & End-to-End Verification
1. **Full Monorepo Build Check:**
   - Verify `pnpm --filter @clm/shared-types build`, `@clm/backend`, `tenant-portal`, `gateway-portal`, `super-admin`, and `saas-controller` all pass with zero TypeScript/Vite errors.
2. **End-to-End Cross-Portal Test Checklist:**
   - **Test 1 (Release Rollout):** Publish `v1.2.0` in **SaaS Controller** → Verify it persists after backend restart → Trigger 1-click upgrade in **Tenant Portal** → Verify EC2 gateway self-upgrades.
   - **Test 2 (Tier & Quota Enforcement):** Upgrade/downgrade a tenant in **SaaS Controller** → Verify **Tenant Portal** immediately reflects new cert limits & Paid CA access.
   - **Test 3 (Fleet & Ops Audit):** View live EC2 gateway health & operational audit trail in **Super Admin Portal**.
   - **Test 4 (Regulatory Audit):** Export legal/compliance audit report from **SaaS Controller** and verify it matches PostgreSQL records.
