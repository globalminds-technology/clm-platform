# Execution Plan: External Domain WHOIS / TLS Check, Ownership Proof & Issuance Cleanup

This plan covers the next set of UX and security improvements for **Tenant Portal** (`apps/tenant-portal`) and **NestJS Backend** (`apps/backend`), following the **Import Paid CA Cert** upgrade in **Gateway Portal** (`apps/gateway-portal`).

---

## Phase 1: External Domain Quick Check (Live TLS + Domain WHOIS Data)
Allow tenants to inspect any public domain's certificate and registration health **before** onboarding it permanently:
1. **Backend Lookup Endpoint (`GET /certificates/domain-lookup?domain=...`):**
   - Perform a live TLS handshake on port `443` to extract CN, SANs, Issuer, `notBefore`, `notAfter`, days remaining, and key algorithm.
   - Query RDAP / WHOIS (`whois.verisign-grs.com` / RDAP JSON API) to return Registrar, Registry Expiry Date, Created/Updated dates, Nameservers, and Domain Status.
2. **Tenant Portal Quick Lookup Modal / Drawer:**
   - Accessible from **Certificates** (`Check External Domain`).
   - Displays **Live TLS Certificate** + **Domain WHOIS Data** (matching the ManageEngine Key Manager Plus WHOIS modal).
   - Read-only preview — does **not** add the domain to permanent monitoring or allow renewal until ownership is verified.

---

## Phase 2: Domain Ownership Proof Gate (For Permanent Monitoring & Renewal)
Prevent tenants from permanently monitoring or issuing/renewing certificates for domains they do not own:
1. **PostgreSQL `verified_domains` Table:**
   - Columns: `id`, `tenant_id`, `domain`, `verification_method` (`DNS_TXT` | `HTTP_01` | `CLOUD_DNS`), `verification_token`, `verified_at`, `expires_at`, `created_at`.
2. **Verification Endpoints:**
   - `POST /domains/challenge` — generates a unique TXT record (`_clm-verify.<domain> = clm-verify=<token>`) or HTTP-01 file token.
   - `POST /domains/verify` — resolves live DNS TXT / HTTP token and marks the domain `VERIFIED` for that tenant.
3. **Enforcement:**
   - Clicking **"Add to Permanent Monitoring"** from the External Domain Lookup requires a `VERIFIED` domain (or an active Gateway inside the VPC for `.internal` / private endpoints).

---

## Phase 3: Clean Up `Issue Certificate` (`AddCertificatePage.tsx`)
1. **Rename UI Labels:**
   - Rename `+ Add Certificate` / `Add & Issue Certificate` → **`+ Issue Certificate`** / **`Issue Certificate`**.
2. **Fix Cloud DNS Account Dropdown:**
   - Filter out Gateway-provisioned EC2 IAM roles (`CLM-SatelliteGateway-InstanceRole`) so only real DNS integrations (Route53 / Cloudflare / Azure DNS) appear under **Auto Cloud DNS**.
3. **Smart Private CA & DCV Handling:**
   - Include **CLM Internal Private CA** as a selectable option for `.internal` / private domains.
   - Automatically hide public **Domain Control Validation (DCV)** when issuing for `Client mTLS`, `.internal` domains, or Private CAs.
4. **Default to Active Satellite Gateway:**
   - Pre-select the tenant's first `ONLINE` Satellite Gateway in Section 4 instead of `None (Cloud ALB / Inventory Tracking Only)`.
