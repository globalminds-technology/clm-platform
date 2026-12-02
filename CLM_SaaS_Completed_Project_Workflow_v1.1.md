# CERTIFICATE LIFECYCLE MANAGEMENT
## CLM SaaS Platform — Completed Product Workflow & Operating Model

**Future-state product documentation**  
A practical description of how the finished CLM platform is used, how its services work together, and how certificate operations run from customer onboarding through renewal, deployment, edge console management, and retirement.

| Field | Value |
| :--- | :--- |
| **Document purpose** | Product workflow and operational reference |
| **Product type** | Multi-tenant Certificate Lifecycle Management (CLM) SaaS |
| **Intended readers** | Product team, engineering, security, operations, enterprise customers and marketplace reviewers |
| **Document version** | 1.1 (Updated) |
| **Prepared** | 27 November 2026 |
| **Status** | Target-state workflow — aligned with Tenant Portal, Gateway Portal (SSO Jump), and CT Surveillance |

> **Important scope note:** This document describes the intended end-to-end experience after the product has been fully developed. It is deliberately organised around customer outcomes and operational workflows rather than repeating the original technical specification. Provider support and automation are described as target-state capabilities; they must be validated in implementation and certification testing before being advertised as generally available.

---

## Target Audience

The CLM SaaS platform is designed for organisations that manage digital certificates across websites, APIs, applications, cloud environments and private infrastructure. It is most valuable when certificate ownership and operations are distributed across multiple teams or systems.

### Primary Target Customers
* **Enterprise IT and infrastructure teams:** manage certificates across servers, applications, environments and business units.
* **Cybersecurity and information security teams:** reduce certificate-related outages, enforce cryptographic policies, monitor CT logs for shadow IT and maintain security visibility.
* **PKI and certificate management teams:** manage certificate authorities, requests, renewals, key policies and trust relationships.
* **DevOps, SRE and platform engineering teams:** automate certificate deployment across cloud workloads, load balancers, containers, Kubernetes and edge gateways.
* **Cloud and network operations teams:** operate hybrid or multi-cloud infrastructure, private networks and data centres.
* **Managed service providers (MSPs):** manage certificate operations for multiple customer environments, subject to the platform's delegated-access model.

### Industry Segments
| Industry | Typical CLM Use Case |
| :--- | :--- |
| **Banking, financial services and fintech** | Manage certificates protecting customer portals, payment APIs, internal services and critical infrastructure. |
| **Healthcare and medtech** | Maintain certificate visibility and renewal processes for patient-facing portals, integrations and clinical applications. |
| **Technology and SaaS providers** | Manage certificates across product domains, APIs, microservices, cloud platforms and customer-facing services. |
| **E-commerce and digital platforms** | Reduce expiry risk across storefronts, payment integrations, APIs and high-availability services. |
| **Telecommunications and large networks** | Coordinate certificates across distributed services, network platforms and private infrastructure. |
| **Government, education and public infrastructure** | Support controlled certificate operations across internal systems and public digital services, subject to procurement and security requirements. |

### Key Users Within a Customer Organisation
| Persona | What They Need from CLM |
| :--- | :--- |
| **CISO / Head of Security** | Risk visibility, policy enforcement, CT shadow-IT alerts, audit evidence and confidence that critical certificates are monitored. |
| **PKI Manager / Security Architect** | Control over CA integrations, certificate profiles, key algorithms, validation methods and lifecycle policies. |
| **Infrastructure / Cloud Architect** | Visibility across deployment locations and safe integration with cloud and private infrastructure via Satellite Gateways. |
| **DevOps / SRE Engineer** | Repeatable issuance and renewal workflows, deployment automation, 1-click Edge Console access, status feedback and recovery. |
| **Application Owner** | Clear ownership, expiry notifications and confidence that service certificates are current. |
| **Compliance / Audit Team** | Traceable activity, inventory reports, ownership records and evidence of operational controls. |

### Ideal Customer Profile & Qualification
An organisation with a growing or distributed certificate estate, multiple infrastructure teams or environments, and a business need to reduce manual certificate administration and prevent service disruption caused by expired or incorrectly deployed certificates. Smaller organisations may primarily use inventory and alerts; larger enterprises are more likely to require integrations, 4-Eyes approval workflows, Satellite Gateways, CT surveillance, audit reporting and automated deployment.

---

## Contents
1. Product overview and value
2. Users, roles and responsibilities
3. Complete customer journey
4. Certificate lifecycle workflow
5. Discovery, CT surveillance and inventory management
6. Certificate request, validation and issuance
7. Deployment workflow and supported targets
8. Automated renewal and failure recovery
9. Monitoring, alerts and audit history
10. Integrations, credential handling and Gateway Edge Console
11. Tenant administration and platform operations
12. Security, privacy and compliance operating model
13. Subscription, onboarding and marketplace customer experience
14. Operational scenarios and exception handling
15. Service boundaries, assumptions and release acceptance
16. Glossary

---

## 1. Product Overview and Value

CLM is a central service for managing the operational life of digital certificates used by websites, APIs, applications, load balancers, containers and internal infrastructure. It gives an organisation one place to understand what certificates it has, who owns them, where they are installed, when they expire and what action is required.

### The Business Problem
Certificates are often managed separately by application teams, infrastructure teams, cloud accounts and external certificate authorities. This creates fragmented inventories, manual renewal reminders, inconsistent deployment procedures and avoidable service interruptions when a certificate expires or is installed incorrectly.

### What the Completed Product Delivers
* **Central inventory:** a consolidated view of discovered and registered certificates across connected environments.
* **Lifecycle visibility:** status, issuer, domain names, validity, algorithm, ownership, environment and deployment location.
* **Discovery & CT surveillance:** active network scanning via Satellite Gateways plus passive public Certificate Transparency (RFC 6962) monitoring to catch shadow IT.
* **Controlled issuance:** certificate requests are routed through an approved certificate authority (CA), policy guardrails and domain-control validation process.
* **Managed deployment & Edge Console:** approved certificate material is delivered to a selected deployment target through a secure integration or customer-side Satellite Gateway, with 1-click SSO Jump access to the Gateway Portal (Edge Console).
* **Renewal automation:** certificates approaching expiry enter a renewal workflow, with progress, exceptions and deployment confirmation visible to operators.
* **Governance:** role-based access, protected integration credentials, 4-Eyes approval controls and a traceable activity history.

> **Product outcome:** The organisation moves from scattered, calendar-driven certificate administration to a governed lifecycle process with a current inventory, repeatable operations and clear evidence of what happened.

---

## 2. Users, Roles and Responsibilities

The platform separates responsibilities between the CLM service operator and the customer organisation. Access is scoped to each tenant so that one customer cannot view or manage another customer's assets.

| Role | Primary Responsibilities | Typical Permissions |
| :--- | :--- | :--- |
| **CLM Platform Administrator (`SUPER_ADMIN`)** | Operate the SaaS service; review tenant onboarding; manage platform-wide configuration, gateway release rollouts, service health and support cases. | Platform-level tenant status, service configuration, release publishing and operational diagnostics. No routine access to customer private keys. |
| **Tenant Owner / Organisation Admin (`TENANT_ADMIN`)** | Set up the organisation, invite users, configure integrations, approve operational policies and manage subscription settings. | Manage tenant settings, users, integrations, gateways, certificates and policies. |
| **PKI / Security Administrator (`SECURITY_LEAD`)** | Manage CA connections, certificate profiles, key policies, validation methods, CT shadow-IT alerts and 4-Eyes approvals. | Configure issuance and lifecycle controls; approve high-risk requests; review sensitive audit events. |
| **Infrastructure / DevOps Operator (`DEVOPS_ENGINEER`)** | Connect infrastructure, enrol Satellite Gateways, launch Edge Console via SSO Jump, run scanners, select deployment targets and monitor deployment results. | Register targets, initiate permitted requests, approve or execute deployments, access Gateway Portal. |
| **Application / Service Owner** | Declare the domains and services requiring certificates; confirm ownership and maintenance windows. | View assigned certificates, receive alerts and request changes within scope. |
| **Auditor / Read-Only User (`AUDITOR` / `VIEWER`)** | Review certificate inventory, configuration evidence, audit history and compliance reports. | Read-only access to authorised tenant records and reports. |

### Responsibility Principle
The customer remains responsible for controlling its domains, cloud accounts, infrastructure and CA commercial relationship. CLM orchestrates configured actions on the customer's behalf within the permissions the customer has granted. The platform operator is responsible for the availability and security of the CLM service itself.

---

## 3. Complete Customer Journey

This is the normal journey from first purchase or trial through a working production deployment, matching the operational flow of the Tenant Portal and Gateway Portal.

1. **Subscription and workspace creation:** The customer enters through the Public Portal or marketplace listing. The subscription or entitlement is validated, and a tenant workspace is created with an initial organisation administrator.
2. **Organisation & team setup (`Settings`):** The tenant administrator confirms the legal organisation profile (CSR subject metadata), invites security, PKI, infrastructure and application owners, and assigns least-privilege RBAC roles.
3. **Connect infrastructure (`Gateways`):** The customer registers supported deployment destinations and installs Satellite Gateways inside private VPCs or on-prem networks using short-lived, single-use enrollment tokens (outbound Port `443` mTLS only).
4. **Connect CAs and Cloud/DNS providers (`Integrations`):** The customer connects approved Certificate Authorities (e.g., DigiCert, Let's Encrypt, HashiCorp Vault, AWS PCA) and Cloud/DNS accounts (AWS Route53/ACM, Azure, GCP, Cloudflare) and validates credentials with AES-256-GCM encryption.
5. **Set lifecycle & security guardrails (`Compliance & Policy`):** The organisation defines allowed issuers, minimum key sizes, maximum validity caps, 4-Eyes approval requirements (e.g., wildcard domains), renewal lead time and notification recipients.
6. **Discover & build the certificate inventory (`Discovery & CT`):** The customer runs Network Scanners (via Internet Edge or Satellite Gateways), monitors global CT logs for shadow IT, uses Live TLS Watchdog probes, or syncs AWS ACM / imports existing certificates.
7. **Issue, deploy and manage certificates (`Certificates`):** The customer requests new certificates (with automated DCV) or manages imported ones, monitors expiry timelines and deploys certificates safely to NGINX, Apache, AWS ALB/ACM or Kubernetes.
8. **Operate at the edge (`Gateway Portal / Edge Console`):** Operators launch the Gateway Portal via 1-click SSO Jump from any gateway to inspect the Zero-Trust local keystore (`chmod 0600`), run pre-flight checks, import external paid CA certificates and review gateway-scoped command execution logs.
9. **Operate and monitor (`Dashboard` & `Alerts`):** CLM tracks the Certificate Security Report score, sends SMTP/webhook alerts ahead of expiry, processes approved requests and renews eligible certificates automatically.
10. **Review and audit (`Audit Logs` & `Compliance Audits`):** Administrators and auditors review chronological activity logs, export PCI-DSS / NIST / SOC 2 audit reports and address policy exceptions.

> **Customer's first successful outcome:** A certificate is visible in the inventory, has a verified issuer and validation path, is associated with a known deployment target or Satellite Gateway, and has a monitored lifecycle policy. The customer can see its current status and the next required action.

---

## 4. Certificate Lifecycle Workflow

The lifecycle is managed as a sequence of controlled states. The dashboard makes the current state and next action clear rather than presenting certificate management as a single upload operation.

| Lifecycle State | What It Means | CLM Behaviour / Customer Visibility |
| :--- | :--- | :--- |
| **Discovered / Registered** | A certificate or endpoint has been added to the inventory. | Record the source, owner, domain names, issuer and observed validity where available. |
| **Needs configuration** | Required ownership, issuer, validation or target information is missing. | Show the missing fields and prevent an unsafe automated action. |
| **Request pending** | A user or policy has initiated a new certificate request. | Validate inputs, check permissions, evaluate policy guardrails (and 4-Eyes approval if required) and record the request. |
| **Validation pending** | The CA requires proof that the customer controls the domain or organisation. | Create or present the challenge instructions; perform supported DNS-01, HTTP-01 or Email validation steps. |
| **Issuing** | The CA has accepted the request and is processing it. | Poll or receive provider status updates; record order identifiers and errors. |
| **Issued** | The CA has returned the signed certificate and required chain. | Validate the returned material and associate it with the request. |
| **Deployment pending** | The certificate is ready but has not yet been installed at its destination. | Queue the deployment to the selected cloud integration or Satellite Gateway. |
| **Deployment successful** | The target confirms that the new certificate was installed and the service reload or update completed. | Record target, timestamp, version/fingerprint and acknowledgement. |
| **Active / Healthy** | The deployed certificate is in service and within policy. | Monitor expiry, validity and health signals. |
| **Renewal due** | The configured renewal window has been reached. | Start the renewal workflow if auto-renew is enabled and all prerequisites are satisfied. |
| **Renewal blocked / Failed** | A required step failed or approval/credentials are missing. | Preserve the active certificate, alert the responsible team and provide a recovery action. |
| **Expired / Revoked / Retired** | The certificate is no longer suitable for use or has been intentionally removed. | Mark status, hide active deployment/renewal actions, retain audit evidence and follow the customer's replacement procedure. |

> **State transition rule:** A certificate must not be marked as successfully deployed merely because the CA issued it. Issuance and deployment are separate events. The platform shows each result independently and only reports the deployment as successful after the target integration or gateway acknowledges the operation.

---

## 5. Discovery, CT Surveillance and Inventory Management

The inventory is the operational foundation of CLM. It answers: what certificates exist, what do they protect, where are they used, who owns them and what is their risk of expiry or misconfiguration?

### Inventory Entry Methods
* **Network Scanners & Endpoint Inspection:** Configured discovery jobs probe reachable TLS endpoints across specified ports via the Internet Gateway or an in-VPC Satellite Gateway and read the presented public certificate.
* **Certificate Transparency (CT) Log Surveillance:** Passive RFC 6962 monitoring polls public CT streams for customer domain roots to detect Shadow IT, unauthorized contractor certificates or unapproved CAs in real time.
* **Live TLS Watchdog (Single-Endpoint Probe):** On-demand real-time TLS probe inside *Add Certificate* to inspect and immediately onboard a live endpoint for expiry monitoring.
* **Cloud and Platform Integrations:** Supported APIs (such as AWS ACM Sync) list and import certificate resources from connected cloud accounts.
* **Gateway-Assisted Inventory & Paid CA Import:** An enrolled Satellite Gateway reports bound certificates and allows importing third-party/externally purchased paid CA certificates directly via the Edge Console.
* **Manual Registration:** An administrator enters a domain, endpoint or certificate details when automated discovery is not available.

### Inventory Data Displayed
| Data Group | Examples |
| :--- | :--- |
| **Identity** | Common Name, Subject Alternative Names (SANs), organisation, environment, application/service owner. |
| **Certificate details** | Issuer, serial number, SHA-256 fingerprint, public-key algorithm and size, signature algorithm, validity dates. |
| **Location** | DNS name, endpoint, cloud account, region, server, load balancer, cluster or Satellite Gateway. |
| **Lifecycle** | Discovery source, current state, tracking mode (Managed vs. Monitored), renewal policy, last renewal attempt, next expiry milestone. |
| **Governance** | Business owner, technical owner, tags, criticality, approval status and audit references. |

### Discovery Limitations
A scan of a public hostname can inspect the certificate presented by that endpoint; it cannot guarantee discovery of every unused, offline, internal or unexposed certificate in the organisation. Complete inventory coverage therefore combines endpoint scanning, CT log surveillance, cloud/API integrations, gateway reporting and customer-provided records.

---

## 6. Certificate Request, Validation and Issuance

This workflow describes how a customer requests a new certificate after connecting an eligible CA and a domain-control validation method.

1. **Select the domain and names:** The requester enters the primary domain, certificate purpose (`WEB_SERVER`, `MTLS`, or `WILDCARD`) and any Subject Alternative Names (SANs). CLM checks formatting, duplicates, wildcard rules and policy guardrails.
2. **Choose certificate policy:** The requester selects an approved CA account, certificate profile, key algorithm, validity option where the CA supports it, and the intended deployment destination.
3. **Check readiness:** CLM confirms that the tenant has a usable CA integration, a permitted validation route, the required Cloud/DNS account permissions (or a direct link to connect one in Integrations) and an eligible target.
4. **Generate key material and CSR:** The platform follows the configured key-generation policy. The private key is protected throughout its lifecycle (and stays on-edge when using a Satellite Gateway). A Certificate Signing Request (CSR) containing the public key and requested identity is submitted to the CA; the private key is never included in the CSR.
5. **Complete domain-control validation (DCV):** For `DNS-01` (Auto Cloud DNS via Cloudflare, AWS Route53, or Azure DNS, or Manual TXT record), CLM obtains the challenge value from the CA and creates or presents the required TXT record. For `HTTP-01` or `Admin Email` (non-wildcard), the corresponding challenge is completed through the configured integration or Satellite Gateway. Internal Enterprise PKIs skip public DCV.
6. **CA validates and issues:** The CA independently checks the challenge and any additional organisation validation required. Once approved, the CA returns the signed certificate and chain.
7. **Verify certificate material:** CLM checks that the returned certificate matches the request and key, covers the requested names, has expected issuer and validity properties, and includes the required chain material.
8. **Prepare deployment:** The certificate package is associated with the selected target. Any required 4-Eyes approval or deployment window is checked before dispatch.

> **Key security distinction:** A CSR contains the public key and requested identity information; it does not contain the private key. The private key remains protected and is generated or stored only through the explicitly approved zero-trust workflow.

---

## 7. Deployment Workflow and Supported Targets

After issuance, the certificate must be installed at the place where TLS is terminated or consumed.

| Target Category | Examples | Deployment Approach |
| :--- | :--- | :--- |
| **Web servers** | NGINX, Apache HTTP Server | Satellite Gateway writes certificate/key files to approved paths, applies `chmod 0600` permissions, validates configuration (`nginx -t`, `apache2ctl`) and performs a graceful reload. |
| **Cloud load balancers** | AWS Application Load Balancer (ALB), AWS ACM, Azure Application Gateway, GCP | Use the cloud provider API and scoped IAM/service-principal permissions where supported. A gateway may be used for private or non-API targets. |
| **Container platforms** | Docker hosts, Kubernetes TLS Secrets & Ingress | Update the relevant secret or certificate resource, then trigger or allow the workload controller to reload/restart safely. |
| **Application platforms** | API gateways, reverse proxies and application runtimes | Use a product-specific adapter, deployment hook or documented manual export (`PEM Bundle`). |
| **Private data centres** | VMware-hosted workloads, Linux/Windows servers, bare-metal systems | Use a Satellite Gateway inside the customer private VPC or data centre. |

### Standard Deployment Sequence & Safe Replacement Rule
1. CLM creates a signed deployment job with target, certificate version, requested action and expiry.
2. The target integration or Satellite Gateway authenticates and confirms authorisation.
3. The new certificate is staged without deleting the currently active certificate (`.bak` rollback safeguard).
4. The target validates file format, key/certificate match, chain and service configuration where supported.
5. The target activates the new certificate using a safe reload or provider update and returns an acknowledgement.
6. A post-deployment check verifies the endpoint is presenting the expected certificate fingerprint.

> **Safe replacement rule:** Never remove the currently working certificate before the replacement is validated and activated. If the new deployment fails, retain the previous working certificate and raise an actionable incident.

---

## 8. Automated Renewal and Failure Recovery

Renewal is a repeat of the issuance and deployment process initiated by policy or an authorised user—not simply updating a database date.

### Normal Automatic Renewal
1. **Eligibility check:** The scheduler identifies certificates inside their renewal window and checks auto-renew status, sticky CA connection, domain validation permissions, key policy and target health.
2. **Create renewal job:** CLM creates a unique renewal job, locks against duplicate concurrent attempts and records the intended certificate and target.
3. **Generate replacement key/CSR:** A new key pair and CSR are created according to policy.
4. **Revalidate and request:** The CA request is submitted and the domain-control challenge is completed.
5. **Deploy and verify:** The replacement is deployed using the safe deployment sequence with target acknowledgement.
6. **Close renewal and notify:** The inventory is updated only after the new certificate is confirmed active, and stakeholders receive the result.

### Failure Handling & Retry Policy
| Failure | Expected Platform Response |
| :--- | :--- |
| **CA credential expired or revoked** | Stop the request, do not expose the secret, alert the integration owner and provide a reconnect/rotate action. |
| **DNS permission denied or challenge not visible** | Keep order in validation-pending/failed state, show DNS zone/challenge error, retry only under bounded policy. |
| **CA rejects request** | Capture provider error code and safe diagnostic message; do not repeatedly submit without correction. |
| **Gateway offline** | Keep the active certificate in place, queue or pause deployment safely, alert the owner and retry after reconnection. |
| **Target configuration invalid** | Do not activate the new certificate; retain the previous certificate and present validation output for remediation. |
| **Post-deployment health check fails** | Flag deployment as unverified/failed, preserve rollback information and notify the responsible operator. |

---

## 9. Monitoring, Alerts and Audit History

The **Dashboard (Certificate Security Report)** presents plain-English, actionable status rather than raw records:

| Dashboard / Monitoring View | Purpose / Key Information |
| :--- | :--- |
| **Certificate Security Report** | Overall score (`0–100`, Grade), clickable **Expiring Very Soon (<7d)**, **Auto-Renewal Protection**, **Encryption Strength Check**, encryption mix bar and next expiry countdown. |
| **Immediate Expiration Watchlist** | Upcoming expirations grouped by risk window and remaining days, with direct navigation to Certificates. |
| **Certificate Detail & Deep Inspector** | Full metadata, sticky CA binding, deployment locations, lifecycle timeline, SANs and PEM chain. |
| **Gateway Health** | Last heartbeat, baseline/agent version (`Up to Date` vs. upgrade available), enrolled targets, pending jobs and connectivity status. |
| **Integration Health** | CA and Cloud/DNS account connectivity, `Test Connection` status, `Sync ACM` status and masked credentials. |
| **Activity & Audit Trail** | Chronological, searchable ledger with full date/time timestamps showing who initiated or approved an action, what changed and the affected resource. |

### Notification Events & Audit Quality
* Alerts cover expiring certificates, failed renewals, gateway heartbeats going offline, unapproved CT log detections and policy violations via SMTP email and webhook endpoints.
* Audit records are append-oriented and include actor, tenant, full timestamp, action, resource type/domain and outcome—never logging secrets or private keys.

---

## 10. Integrations, Credential Handling and Gateway Edge Console

### Integration Classes
* **Certificate Authorities (CA):** Public CAs (DigiCert, Sectigo, GlobalSign, GoDaddy, The SSL Store, emSign), ACME directories (Let's Encrypt, ZeroSSL, Buypass, Telia, Custom ACME) and Enterprise/Private PKI (MSCA, AWS PCA, Azure Key Vault, HashiCorp Vault, Kubernetes cert-manager).
* **Cloud & DNS Providers:** AWS (IAM/Access Key, ACM Sync, Route53), Microsoft Azure, Google Cloud (GCP) and Cloudflare (Zone:DNS:Edit).
* **Notification Channels:** SMTP email recipients and webhook endpoints.

### Credential Lifecycle
Credentials are submitted over TLS, encrypted at rest using **AES-256-GCM** envelope encryption, displayed only in masked form in the UI and decrypted strictly in-memory for authorised operations.

### Gateway Trust & Edge Console (Gateway Portal)
* **Zero-Trust Enrollment:** A Satellite Gateway is enrolled using a short-lived, single-use token (via AWS CloudFormation Auto-Deploy, Existing EC2, or On-Prem/Docker). It communicates strictly **outbound over HTTPS/mTLS (Port 443)**—requiring zero open inbound ports in the customer's private VPC.
* **1-Click SSO Jump into Gateway Portal:** From the Tenant Portal, authorised operators can launch the dedicated **Gateway Portal (Edge Console)** using a short-lived signed SSO Jump Token. Inside the Edge Console, operators can:
  * View **Edge Console Telemetry** (daemon status, version, VPC topology, `0 Keys in Cloud DB` assurance).
  * Inspect the **Zero-Trust Keystore** (`chmod 0600` local edge bindings).
  * Review **Bound Certificates** & run **Pre-Flight Checks** (`NGINX` / `Apache`).
  * **Import Paid CA Certificates** directly onto the edge node with inline PEM validation.
  * Inspect gateway-scoped **Command Execution & Audit Logs** and **Edge RBAC & SSO** session boundaries.

---

## 11. Tenant Administration and Platform Operations

* **Tenant Workspace Operations:** Manage organisation profile, team members and RBAC roles (`Settings`); connect, test and rotate CA and Cloud/DNS integrations (`Integrations`); enroll and manage gateways (`Gateways`); manage certificates, policies, alerts and audit exports.
* **Platform Operator Operations (`Super Admin Portal`):** Monitor SaaS availability, review tenant registrations/status, publish new Satellite Gateway agent releases (`POST /gateways/releases`) and maintain backups and disaster recovery.
* **Tenant Isolation:** All tenant-owned records are scoped to the authenticated tenant with PostgreSQL **Row-Level Security (RLS)** and application-level authorisation checks.

---

## 12. Security, Privacy and Compliance Operating Model

| Control Area | Expected Operating Practice |
| :--- | :--- |
| **Identity and access** | Role-based permissions, short-lived SSO Jump tokens, session protection and least privilege. |
| **Tenant separation** | Tenant-scoped authorisation and database RLS; automated tests for cross-tenant denial. |
| **Secrets** | AES-256-GCM authenticated encryption at rest, secret masking, rotation and strict no-logging rules. |
| **Private keys** | Edge-only generation/custody (`chmod 0600`), `0 private keys` in Cloud DB, safe `.bak` rollback. |
| **Transport security** | Modern TLS for browser, API, CA, DNS and outbound-only Port 443 mTLS for gateways. |
| **Gateway hardening** | Signed/verified commands, replay protection, restricted local permissions and heartbeat monitoring. |
| **Audit and monitoring** | Centralised, searchable audit logs with full timestamps, alerting and incident investigation trails. |

> **Compliance positioning:** Standards such as ISO/IEC 27001, PCI-DSS v4.0, NIST SP 800-52r2 and SOC 2 Type II depend on organisation-wide controls. CLM provides automated gap checks and exportable QSA audit JSON reports, but does not by itself confer regulatory certification.

---

## 13. Subscription, Onboarding and Marketplace Customer Experience

1. Customer discovers the listing and subscribes or starts a trial.
2. CLM validates the commercial state/entitlement and provisions the isolated tenant workspace.
3. Customer completes technical onboarding (Gateways, Integrations, Policy, Discovery, Certificates).
4. Subscription lifecycle (renewals, upgrades, limits, offboarding export windows) is synchronised without silently deleting existing inventory or breaking active deployments.

---

## 14. Operational Scenarios and Exception Handling

| Scenario | Expected Workflow |
| :--- | :--- |
| **Certificate found on endpoint / CT log** | Create discovery/surveillance record; flag as unmanaged or shadow CA until imported and assigned. |
| **No Cloud/DNS account connected during issuance** | Provide direct `Connect Cloud Account` link to Integrations or fallback to Manual DNS TXT verification. |
| **Domain not controlled by customer** | Block issuance at DCV; show failed ownership validation and required customer DNS/HTTP action. |
| **Gateway offline during renewal** | Keep active certificate in place, queue/pause deployment safely, alert owner and retry on reconnect. |
| **CA issues cert but deployment fails** | Show Issued separately from Deployment Failed; retain previous working cert with rollback diagnostics. |
| **Certificate revoked by CA** | Mark `REVOKED`, exclude from active expiry watchlists, hide Deploy/Renew/Revoke actions and alert owners. |
| **Wildcard / high-risk request** | Hold in `4-Eyes Approvals` queue until a second authorised Security Lead or Tenant Admin signs off. |

---

## 15. Service Boundaries, Assumptions and Release Acceptance

### Service Boundaries
* CLM coordinates certificate lifecycle operations; it is not itself a public Certificate Authority.
* Discovery coverage depends on connected scanners, CT streams, cloud APIs and gateways; no single scan proves 100% enterprise coverage.
* Deployment coverage depends on implemented adapters (`NGINX`, `Apache`, `AWS ACM/ALB`, `Kubernetes`) and network reachability.

### Production Release Acceptance Checklist
| Area | Release Acceptance Evidence |
| :--- | :--- |
| **Customer onboarding** | Tenant creation, admin activation, user invitation, role checks and entitlement verification tested end-to-end. |
| **Gateway & Edge Console** | Single-use enrollment, outbound Port 443 heartbeat, SSO Jump token exchange, scoped logs, pre-flight and release baseline (`v1.0.0` / `Up to Date`) verified. |
| **CA & Cloud/DNS integrations** | Connected CA adapters and Cloud/DNS accounts (AWS, Azure, GCP, Cloudflare) tested for connect, test, sync, DNS-01 TXT lifecycle and rotation. |
| **Discovery & CT surveillance** | Multi-port endpoint probing, CIDR notices, CT log polling and duplicate-safe inventory import verified. |
| **Certificate lifecycle & deployment** | Issuance, renewal, revocation handling, safe deployment, rollback and monitoring alerts verified. |
| **Security & compliance** | Tenant RLS isolation, AES-256-GCM secret handling, zero cloud private-key custody and audit trails verified. |

---

## 16. Glossary

* **CA (Certificate Authority):** An organisation or service that validates certificate requests and digitally signs certificates.
* **CLM:** Certificate Lifecycle Management: inventory, discovery, issuance, deployment, monitoring, renewal and retirement of certificates.
* **CSR:** Certificate Signing Request: contains identity details and a public key, signed to prove possession of the private key.
* **CT (Certificate Transparency, RFC 6962):** Public append-only logs of issued TLS certificates used to detect Shadow IT and unauthorized CAs.
* **DCV (Domain Control Validation):** Process used by a CA to confirm domain ownership (`DNS-01`, `HTTP-01`, or Email).
* **Gateway / Satellite Gateway:** Customer-side service communicating outbound-only (`Port 443`) with CLM to perform local scans and deployments.
* **Gateway Portal (Edge Console):** Dedicated edge management console launched via 1-click SSO Jump Token from the Tenant Portal.
* **mTLS:** Mutual TLS: both communicating parties authenticate using certificates.
* **SAN:** Subject Alternative Name: additional DNS names or identities covered by a certificate.
* **Tenant:** A customer organisation's isolated workspace and data boundary within the multi-tenant SaaS platform.
