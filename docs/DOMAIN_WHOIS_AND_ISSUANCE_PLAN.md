# Plan: External Domain WHOIS / TLS Check, Ownership Proof & Issuance Cleanup

This plan covers the remaining Tenant Portal & Backend refinements to align the certificate workflow with your **Gateway-first + BYO-CA** architecture:

---

## Phase 1: Clean Up `Issue Certificate` (`AddCertificatePage.tsx`)
1. **Rename UI Labels:**
   - Rename `+ Add Certificate` / `Add & Issue Certificate` → **`+ Issue Certificate`** / **`Issue Certificate`** (clarifying that this page is for issuing new certificates, while existing VPC certs are imported via `Gateway → Scan VPC Now` and manual paid certs via `Gateway Portal → Import Paid CA Cert`).
2. **Filter Gateway EC2 Roles Out of Cloud DNS Dropdown:**
   - Exclude gateway-provisioned IAM roles (e.g., `CLM-SatelliteGateway-InstanceRole` / `(Gateway Role)`) from **Section 3 → Select Connected Cloud DNS Account** so only real Route53 / Cloudflare / Azure DNS accounts appear.
3. **Smart DCV & Built-in Private CA Support:**
   - Add **CLM Internal Private CA** as a selectable option in Section 2 for `.internal` / `.local` domains.
   - Automatically hide/skip Section 3 (**Domain Control Validation**) when issuing via Private CA, `.internal` domain, or **Client mTLS**.
4. **Default Deployment Target to Active Gateway:**
   - In Section 4, pre-select the first `ONLINE` Satellite Gateway when available instead of defaulting to `None (Cloud ALB / Inventory Tracking Only)`.

---

## Phase 2: External Domain Quick Check (TLS + WHOIS Lookup)
*Inspired by the Domain WHOIS Data & availability check flow:*

1. **Backend Endpoint (`GET /api/v1/domains/inspect?domain=...`):**
   - Performs a live **TLS handshake probe** (returns issuer, CN, SANs, validity dates, days remaining, SHA-256, and whether a cert is active).
   - Performs a **Domain WHOIS / RDAP lookup** (returns registrar, creation date, registry expiry date, nameservers, and domain status).
   - Does **not** persist the domain into permanent managed inventory until ownership is verified.
2. **Tenant Portal UI (`Check External Domain` Drawer/Modal):**
   - Allows entering any public domain (e.g. `globalminds-tech.com`) to inspect its live **TLS Certificate** + **Domain WHOIS Data** on demand.

---

## Phase 3: Domain Ownership Proof Gate for Permanent Monitoring & Renewal
1. **PostgreSQL `verified_domains` Table:**
   - Stores `id`, `tenant_id`, `domain`, `verification_method` (`DNS_TXT` | `HTTP_01`), `verification_token`, `status` (`PENDING` | `VERIFIED`), `verified_at`, `created_at`.
2. **Verification Flow:**
   - When a user clicks **Monitor & Manage Permanently** on an external domain, the backend generates a unique DNS TXT record (e.g. `_clm-verify.<domain> TXT "clm-verify=<token>"`) or HTTP-01 challenge file.
   - Once the user clicks **Verify Ownership**, the backend checks DNS TXT / HTTP-01; only after `VERIFIED` is the domain added to permanent **Certificates** monitoring & auto-renewal.
   - *(Domains discovered inside the customer's own VPC via an enrolled **Satellite Gateway** are already implicitly trusted and auto-imported without public DNS proof.)*
