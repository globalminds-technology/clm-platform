# CertFlow CLM v2: Consolidated Requirements, Clarifications and Cross-Check

**Date:** 2026-12-08
**Sources:** (1) Manual meeting notes, (2) AI meeting summary, (3) [Implementation plan](IMPLEMENTATION_PLAN_2026_12_08_ARCHITECTURE_V2.md).
**Diagrams:** [Architecture v2](../CLM_ARCHITECTURE_V2.png) · [Purchase & apply flow](../CLM_PURCHASE_APPLY_FLOW.png)

This document puts the manual notes in a logical order, answers the open questions in them, and lists what the first plan missed and how it is now handled.

---

## 1. Terminology

| Term in notes | Term used in code and docs | Meaning |
|---|---|---|
| Main station / main gateway / main satellite / hub | **Hub** (NestJS control plane + Tenant Portal) | Where jobs are defined, scheduled, approved and monitored. Never connects *to* a substation. |
| Sub station / sub gateway / local satellite | **Substation** (satellite gateway agent) | Small service installed in the customer's network or cloud. It only makes outgoing connections and executes jobs locally. |
| CLM admin portal | **Tenant Portal** (:3000) | The customer's workspace. |
| SaaS controller / SaaS portal | **SaaS Controller** (:3001) and **Super Admin** (:3002) | Vendor-side portals. |
| Edge console | Removed | Replaced by the gateway details page in the Tenant Portal. |

---

## 2. Requirements, in order

### R1. Tenant Portal (CLM admin portal) modules
1. Customer certificates: inventory, details, renew, revoke.
2. Gateway installation management: register, install, upgrade and monitor substations.
3. Compliance policies.
4. Alerts.
5. Purchase: new, renew, manual import.
6. Approvals, integrations, team/SSO and subscription view (from later sections).

### R2. Why substations exist
- Customers have separate environments (on-prem, private networks, other clouds) that the hub cannot reach directly.
- A substation is deployed there and **registered with the hub**.
- **Credentials stay in the substation.** Example: the GCP project's credentials or IAM role live with the substation in that project, not in the hub.

### R3. Communication model (pull, never push)
1. The user defines and schedules the job in the hub: which substation, what to do, how, and when.
2. The substation **polls the hub every 5–10 minutes**.
   - If there is no job, it stays idle and does nothing.
   - If there is a job, it downloads the full instruction and executes it locally.
3. **Only outgoing connections** from the substation. No incoming connection from hub to substation.
4. **mTLS** between hub and substation for every call.
5. Each substation is an independent microservice.
6. **Single-dependency cut.** Jobs can be scheduled up to about 3 months ahead. The substation stores them locally, so they still execute on time if the hub is down.

### R4. A substation has exactly two responsibilities
1. **Check whether a job is available** (poll).
2. **Execute the job as instructed**: steps for Windows, Linux, each service and each cloud, then report the result.

Job types:
- **Certificate apply (execution) jobs:** install or re-apply a certificate at a given path, using given commands, at a given time.
- **Data collection (discovery) jobs:** collect load balancers, subdomains, certificates and expiry dates in the substation's environment, and push the output back to the hub.

### R5. Execution path configuration (per OS / service / cloud / database)
The customer fills these in, and they are stored as reusable **execution profiles**:
- **Linux:** NGINX, Apache, Tomcat/Java keystore, HAProxy, Postfix, generic file path.
- **Windows:** IIS binding, Windows Certificate Store, Exchange/RDP (later), PowerShell reload.
- **Databases:** PostgreSQL, MySQL, MongoDB, MS SQL. Paths can differ per server even for the same engine.
- **Cloud:** AWS (ACM import, ALB/CloudFront attach), GCP (Certificate Manager / LB), Azure (Key Vault / App Gateway), OCI (Certificates / LB).
- **Kubernetes:** TLS secret plus ingress reload.

Each profile defines file paths (cert, key, chain), owner and permissions, the command to run, and how to verify.

### R6. Hub view per location (the "main satellite" screen)
- Which certificates exist, in which cloud (AWS, Azure, GCP, OCI, on-prem).
- When each one expires.
- **Where it was purchased** (vendor/reseller) and **who issued it** (CA).
- The current subscription plan.
- Monitoring, alerts, and heartbeat health checks.
- **Descriptive substation names** registered by origin: `SELF Gateway 1`, `On-prem NetMagic`, `DR1`, `GCP`, `Azure`.
- **Per certificate, the user chooses which substation(s) deploy and re-apply it.** Scheduled jobs (including renewals) are routed to those substations automatically.

### R7. Gateway details page (replaces the Edge Console)
1. Jobs received, succeeded and failed.
2. Where it is running, and its current agent version.
3. Job tracking: Allocated, Finished, In-Progress, Pending, Failed.
4. mTLS status: identity certificate expiry and last secure poll.

### R8. Integrations and issuers
- Existing CAs/resellers: GoDaddy, Namecheap, DigiCert, GlobalSign, Sectigo, Let's Encrypt.
- Add **cloud issuers**: AWS ACM (exportable and non-exportable), GCP (Certificate Manager; Google Public CA for exportable certs), Azure (Key Vault / App Service Certificate), **Oracle OCI Certificates**.
- The CA can be **changed at renewal time**, for example GoDaddy last year and Namecheap this year because it is cheaper. See Q1.

### R9. Purchase flow
1. **Certificate type:** single domain, wildcard, multi-domain (SAN), internal.
2. **Issuer options:**
   - AWS: with export / without export.
   - GCP: classic / regional (see Q4).
   - Azure.
   - Oracle.
   - CA/resellers.
3. **Placements:**
   - The same certificate can be used in several places. For DC/DR, select **DC account + region** and **DR account + region** and the certificate is applied in both.
   - The same parameters apply when buying from GoDaddy (DC and DR substations). See Q2.
4. **DNS validation:**
   - Register DNS providers: Route 53, GoDaddy, Cloudflare and others.
   - If the domain is in a registered provider, the CNAME entry is created automatically.
   - For a third-party DNS, the CNAME is shown to the user to add manually.
   - Activation takes about 5–10 minutes.
5. **After issue:**
   - **Cloud-native** certificates stay in the cloud and are shown as **"Activated"**.
   - **Non-cloud** certificates (GoDaddy, Namecheap) are stored for deployment. See Q3 for where the private key lives.

### R10. Approval and apply flow (detailed diagram: `CLM_PURCHASE_APPLY_FLOW.png`)
1. Applies to generation, renewal and deployment.
2. Each product, domain or subdomain has an **owner** (product manager). The owner must approve requests for their product, because the purchase uses their budget.
3. **One or many approvers** per product or certificate.
4. Approval happens **before purchase**.
5. The system **automatically creates an entry for a new domain or subdomain** when a request references one that the platform doesn't know yet. It is linked to a product and owner, or flagged for the Tenant Admin to assign.
6. After approval and purchase or renewal, the configured **apply mode** runs:
   - **Auto apply:** jobs are created immediately.
   - **Manual apply:** an "Apply" button appears.
   - **Scheduled apply:** a date and time is chosen.

### R11. Manual import
- The customer buys the certificate elsewhere and uploads: **domain/subdomain, certificate, chain, private key**.
- It is then applied through the same approval and apply flow, skipping purchase and DNS validation.

### R12. SSO
- Keycloak is the central broker. Customers connect **Azure Entra ID, GCP (Cloud Identity / Workspace), AWS (IAM Identity Center), on-prem AD**.
- Each customer registers once and gets credentials for our platform.

### R13. RBAC
**Tenant side:**

| Role | Can do |
|---|---|
| **Admin** (Tenant Admin) | Substation registration, substation updates, user management, certificate management, everything |
| **Certificate Manager** | Create new certificates, **allocate them to substations**, import certificates |
| **Certificate Creator** | Purchase, import, and choose where to apply (cannot re-allocate existing certificates or manage substations) |
| **Approver** | Approve or reject only, for their products/domains |
| **Auditor / Read-only** | View inventory, expiry and compliance |

**Vendor side:** user access control in **both** vendor portals (Super Admin and SaaS Controller): Platform Admin, SaaS Operator, Billing Manager, Support (read-only).

### R14. Subscription and billing (AWS Marketplace first)
- **No payment gateway.** Integrate the AWS Marketplace APIs with our billing portal.
- **Listings:** public marketplace listing **and** private offers (private deal signing).
- **Pricing:** one-time, monthly, **quarterly**, yearly, auto-renewing subscriptions, plus usage-based.
- When a tenant subscribes, the system links their AWS account and subscription to our DB and enables the plan.
- The billing portal shows what was charged.
- **AWS bills the customer, and AWS pays us.** See Q6.

---

## 3. Answers to the questions in the notes

> ### Q1. "GoDaddy or Namecheap won't generate the SSL/TLS certificate, the CA will, right?"
> **Mostly right, with one exception.**
> - **Namecheap is a reseller, not a CA.** Its certificates (PositiveSSL, EssentialSSL and so on) are **issued by Sectigo**. Namecheap takes the order and payment, and Sectigo signs the certificate.
> - **GoDaddy is both a seller and a CA.** It runs its own certificate authority (GoDaddy Secure CA / Starfield), so a GoDaddy certificate is issued by GoDaddy's own CA.
> - Other examples: DigiCert, GlobalSign and Sectigo are CAs. SSLs.com and TheSSLStore are resellers. AWS ACM issues through Amazon's own CA. Google uses Google Trust Services.
>
> **What this means for the product:**
> 1. Each certificate stores two separate fields: **Purchased from** (vendor/reseller account, price, order ID) and **Issued by** (the actual CA, from the certificate's issuer field).
> 2. Switching from GoDaddy to Namecheap at renewal **changes the issuing CA** (GoDaddy to Sectigo), so the certificate chain changes. The policy step must check:
>    - the domain's **DNS CAA record** allows the new CA (otherwise issuance fails);
>    - no clients pin the old intermediate.
>
>    The platform checks CAA automatically before ordering.

> ### Q2. "Use the same certificate in 2–3 components: what does it mean and how does it work?"
> It means **one logical certificate** (same domain names, same policy, one renewal date) is **installed in several places**. For example, `api.acme.com` served by the DC load balancer, the DR load balancer and a CDN. The CLM tracks one *certificate* with several *placements* (account, region, substation, path). How each placement is fulfilled depends on the issuer:
>
> | Issuer | How "one certificate in DC + DR" works |
> |---|---|
> | **AWS ACM** | ACM certificates are **locked to one AWS account and one region** and can't be shared. The CLM creates **one ACM certificate per placement** (DC account/region, DR account/region). Each is free, auto-renewed and holds its own key, and the CLM shows them grouped as one certificate. Alternative: one **exportable** ACM certificate imported into the other account. Imported certificates don't auto-renew, so the CLM re-imports at renewal. (CloudFront always needs `us-east-1`.) |
> | **GCP / Azure** | Same idea: one managed certificate per project/region (GCP) or per Key Vault (Azure). The CLM groups them. |
> | **GoDaddy / Namecheap / DigiCert** (file-based) | Buy once. Then either (a) **default:** request a free **duplicate/reissue** per site, each with its own key generated on that site's substation; or (b) generate the key on the DC substation and send it **encrypted** to the DR substation through the hub (the hub can't read it). Either way both sites serve the same domain. |
>
> **In the purchase form:** the user ticks **DC (account + region / substation)** and **DR (account + region / substation)**. The system creates one job per placement and runs them in parallel. Status is tracked per placement (DC deployed, DR deployed).

> ### Q3. "Store non-cloud certificates in a Secret Manager?"
> - The **certificate and chain are public** and can be stored anywhere.
> - The **private key** is the sensitive part. Recommended order:
>   1. **Generate the key on the substation** (CSR flow). The CA only needs the CSR. The key never leaves the customer network, so nothing needs storing centrally. This is the default.
>   2. If a key must be stored (manual import, or the same key needed on several sites), store it in **the customer's own secret manager** (AWS Secrets Manager / Azure Key Vault / GCP Secret Manager / HashiCorp Vault in their account). The substation reads it with its local identity.
>   3. Fallback: the hub stores the key **encrypted for the target substation**, so the hub can't decrypt it.
> - **Avoid** a single hub-side secret manager holding all tenants' keys. That is exactly the high-value target the pod-compromise incident showed.

> ### Q4. "AWS: with export / without export, classic certificate manager, regional certificate manager"
> These are two different clouds' options:
> - **AWS ACM:** **exportable** vs **non-exportable** public certificates. Exportable certificates cost extra and the key can be downloaded for EC2/on-prem use. ACM is always regional, so the user picks the region.
> - **GCP:** **classic** (Compute Engine SSL certificate resources / classic load balancer) vs **Certificate Manager**, which is global or **regional**.
>
> The form shows the right options when the user picks AWS or GCP.

> ### Q5. "SSO with AWS IAM user"
> IAM *users* can't act as an SSO login source. For AWS customers, use **AWS IAM Identity Center** (SAML) through Keycloak. Azure uses **Entra ID**, GCP uses **Cloud Identity / Google Workspace**, and on-prem uses **AD (LDAP or ADFS)**.

> ### Q6. "We generate the bill and send the request; AWS bills the customer"
> - **Contract plans** (one-time, monthly, quarterly, yearly, multi-year private deals): the price and **payment schedule are set in the offer**, and AWS charges the customer automatically. We don't send a bill.
> - **Usage plans:** we send **metering records** (hourly, via the AWS Marketplace Metering API) saying how much was used, and AWS charges for it.
> - In both cases AWS collects and pays us (minus the marketplace fee). Our billing portal shows offers, subscriptions, metered usage and AWS disbursement reports. It never invoices directly.

---

## 4. Cross-check: manual notes vs first plan

| # | Requirement (from manual notes) | First plan | Now |
|---|---|---|---|
| 1 | Hub & substation, pull every 5–10 min, outgoing only | Covered (§4) | Kept; hub/substation naming adopted |
| 2 | mTLS hub ↔ substation | Covered (§2.2, §4.2) | Kept |
| 3 | Jobs scheduled ~3 months ahead, run if hub down | Partially (default 7-day prefetch) | **Fixed:** prefetch window configurable up to 90 days, default 90 for deploy jobs whose certificate is already issued |
| 4 | Substation does only 2 things: poll + execute | Covered | Kept |
| 5 | Discovery jobs: LBs, subdomains, certs → hub | Covered (§4.3) | Kept |
| 6 | **Windows** execution | **Missed** (Linux only) | **Added:** Windows agent build + IIS / Windows Cert Store / PowerShell adapters |
| 7 | Execution path configuration per OS/service/cloud/DB | Partial (deploy_targets config) | **Added:** reusable *execution profiles* library |
| 8 | Credentials stay in the substation (e.g., GCP project) | Covered (cloud-account scans use local IAM) | Made explicit for issuance and deploy too |
| 9 | Per-certificate choice of deploying substation(s), auto-routing of scheduled/renewal jobs | Partial (per request only) | **Added:** default placements stored on the certificate; renewals reuse them |
| 10 | Descriptive gateway names by origin | Covered (§4.1) | Kept |
| 11 | Hub view: cloud, expiry, **where purchased**, **current plan** | Partial | **Added:** `purchased_from` + `issued_by` fields; plan widget on dashboard |
| 12 | Gateway details: jobs, success/failed, location, version, allocated/finished/in-progress | Covered (§4.5) | Kept |
| 13 | **Oracle** as issuer/integration | **Missed** | **Added:** OCI Certificates driver + OCI LB deploy |
| 14 | Cloud exportable certs (AWS/GCP/Azure) | Partial (ACM only) | **Added:** GCP Public CA (ACME/EAB), Azure App Service Certificate via Key Vault |
| 15 | Wildcard / multi-domain / single / internal | Covered | Kept |
| 16 | DC + DR account/region in one request | Covered for gateways | **Extended:** cloud placements (account + region) explained in Q2 |
| 17 | Change CA at renewal (GoDaddy → Namecheap) | Implicit | **Added:** CA selectable on renewal + **CAA check** + "purchased from / issued by" (Q1) |
| 18 | DNS: registered provider auto-CNAME, 3rd party manual, 5–10 min | Covered (§6.2) | Kept |
| 19 | Cloud-native → "Activated"; non-cloud → stored | Covered with different storage | **Clarified:** customer-side secret manager option (Q3) |
| 20 | Approval by product/domain owner, 1 or many | Covered (projects + policies) | Renamed **projects → products** to match business language |
| 21 | **Auto-create entry for new subdomain** | **Missed** | **Added** to the workflow (owner lookup step) |
| 22 | **Budget**: approve before purchase | Partial (cost estimate) | **Added:** product budget + spend tracking shown to approver |
| 23 | Auto / manual / scheduled apply | Covered | Kept |
| 24 | Manual import (domain, cert, chain, key) | Covered | Kept |
| 25 | SSO via Keycloak: Azure, GCP, AWS, on-prem | Covered | Kept; AWS = IAM Identity Center (Q5) |
| 26 | Roles: Admin, **Certificate Creator**, Certificate Manager, Approver | Partial (no Creator) | **Added** `CERT_CREATOR` |
| 27 | **User access control in both vendor portals** | **Missed** | **Added:** vendor RBAC (Platform Admin, SaaS Operator, Billing Manager, Support) + user management screens in Super Admin and SaaS Controller |
| 28 | Marketplace: **public listing** + private offers, one-time/monthly/**quarterly**/yearly, auto-subscription | Partial (private offers only) | **Added:** public listing, payment-schedule presets, auto-renew |
| 29 | Detailed diagram of purchase → apply flow | **Missing** | **Added:** `CLM_PURCHASE_APPLY_FLOW.svg/.png` |

---

## 5. Plan additions (details for the items marked "Added")

### 5.1 Windows substation (WS1)
- Build the Go agent for `windows/amd64` and run it as a Windows Service (`golang.org/x/sys/windows/svc`). Install with an MSI or a PowerShell bootstrap script.
- Identity key in the Windows certificate store (non-exportable, CNG/TPM where available).
- Adapters:
  - `windows_certstore`: import PFX into `LocalMachine\My`.
  - `iis_binding`: update the HTTPS binding's thumbprint via `netsh http` / IIS PowerShell.
  - `mssql`: certificate thumbprint + service restart.
  - `powershell_hook`: pre-registered scripts only.
- Verification: TLS handshake against the bound endpoint. Rollback: re-bind the previous thumbprint.

### 5.2 Execution profiles (WS1/WS2)
```sql
CREATE TABLE execution_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL,
  name VARCHAR(128) NOT NULL,                -- "NGINX prod default", "Mongo rs0 nodes"
  os VARCHAR(16) NOT NULL,                   -- LINUX | WINDOWS | CLOUD | K8S
  service_type VARCHAR(32) NOT NULL,         -- NGINX | APACHE | IIS | POSTGRESQL | MONGODB | MYSQL | MSSQL | AWS_ALB | GCP_LB | AZURE_APPGW | OCI_LB | K8S_SECRET | FILE
  config JSONB NOT NULL,                     -- paths, owner, mode, format (PEM/PFX/JKS), reload, verify
  UNIQUE (tenant_id, name));
```
A placement references a profile plus per-server overrides, for example a different path on server B for the same engine.

### 5.3 Certificate placements (replaces "bindings")
```sql
CREATE TABLE certificate_placements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id UUID NOT NULL,
  certificate_id UUID NOT NULL REFERENCES certificates(id) ON DELETE CASCADE,
  label VARCHAR(64) NOT NULL,                -- "DC", "DR", "CDN"
  gateway_id UUID REFERENCES gateways(id),   -- substation that executes
  cloud_account_id UUID REFERENCES cloud_accounts(id), region VARCHAR(64),
  execution_profile_id UUID REFERENCES execution_profiles(id), overrides JSONB NOT NULL DEFAULT '{}',
  cloud_resource_id VARCHAR(512),            -- per-placement ACM ARN etc.
  deployed_fingerprint VARCHAR(64), status VARCHAR(24) NOT NULL DEFAULT 'PENDING', deployed_at TIMESTAMPTZ);
```
Renewal jobs are created **from the placements**, so they are routed to the chosen substations automatically (requirement R6).

### 5.4 Products, auto-created domain entries, budgets (WS2)
- Rename `projects` to **`products`** (owner(s), approvers, `budget_cents`, `budget_period`).
- On request submit: resolve every name in CN/SANs against `domain_ownership`.
  - Unknown names get a new entry with `status = UNASSIGNED` and `auto_created = true`. The request goes to the Tenant Admin to assign a product, then to that product's approvers.
- The approver sees: estimated cost, product budget remaining, spend this period.

### 5.5 Issuers (WS3)
Additional drivers:
- `gcp-public-ca`: ACME with External Account Binding. Exportable public certificates from Google Trust Services.
- `azure-appservice-cert`: purchased via Azure, stored in Key Vault, exportable.
- `oci-certificates`: OCI private CA issuance and import of public certificates for OCI Load Balancer.

Every certificate stores `purchased_from` and `issued_by`. A CAA lookup runs in the policy step.

### 5.6 RBAC (WS4)
- Tenant roles:
  - `TENANT_ADMIN`
  - `CERT_MANAGER`: create, allocate to substation, import, apply.
  - `CERT_CREATOR`: purchase, import, choose placements on own requests only.
  - `APPROVER`
  - `AUDITOR`
  - `READ_ONLY`
- Agent upgrades ("maintain updates") are a Tenant Admin action.
- Vendor roles:
  - `PLATFORM_ADMIN` (was SUPER_ADMIN)
  - `SAAS_OPERATOR`
  - `BILLING_MANAGER`
  - `SUPPORT_READONLY`

  Add a **Users & Roles** page to both Super Admin and SaaS Controller, backed by the Keycloak vendor realm.

### 5.7 Marketplace (WS5)
- Track listing visibility: `PUBLIC` or `PRIVATE`.
- Payment-schedule presets for private offers: upfront, monthly, quarterly, annual, custom installments.
- Subscription `auto_renew` flag.
- Ingest AWS disbursement and billed-revenue reports so the billing portal shows actual amounts.

### 5.8 Prefetch window (WS1)
`tenant_settings.job_prefetch_days`: default 90, max 120. Deploy jobs whose certificate is issued carry the full signed payload. Jobs that depend on a future renewal are created at issue time and prefetched then.

---

## 6. Decisions still needed from the team
1. Confirm the key-storage approach in **Q3**: generate on substation by default, customer-side secret manager as the option.
2. Confirm **Certificate Creator vs Certificate Manager** boundaries in §5.6.
3. For DC/DR with ACM: **separate ACM certificate per account/region** (recommended) or one exportable certificate imported?
4. Marketplace order: AWS first (per notes), then Azure, GCP, OCI?
