# CertFlow: module-by-module demo script

The order follows what depends on what. In a shop you create the category and brand before the product. In CertFlow you set up plans, people, servers and certificate authorities before the first certificate, so that they are already in the dropdowns when you request one.

**Say** is your narration. **Show** is what to click.

## 0. Opening

**Say:** "Every secure website uses a certificate, and every certificate expires. When one is missed, the site or app stops working. A company has hundreds of them, on different servers and clouds, tracked in spreadsheets. CertFlow finds them, renews them and installs them, with approval and a full record."

**Say:** "There are three portals:

- **SaaS Controller**: we, the provider, sell and manage the service.
- **Tenant Portal**: the customer manages their certificates.
- **Super Admin**: our operations team keeps the platform healthy."

## The order at a glance

| Step | You set up | Which is later used in |
|---|---|---|
| 1 | Plan | The customer's organization |
| 2 | Organization | Everything the customer does |
| 3 | Modules and users | Who can request and approve |
| 4 | Cloud accounts and certificate authorities | The Issuer dropdown, cloud discovery |
| 5 | Main gateway and substations | The Placement dropdown |
| 6 | Products and domains | The Product dropdown and approval routing |
| 7 | Alert settings | Expiry warnings |
| 8 | Request, approve, install | The certificate list |
| 9 | Monitor, audit, report | Daily work |

---

## Part 1: SaaS Controller (the provider)

### 1.1 Subscription Tiers
**Show:** Subscription Tiers, then Add New Subscription Plan.
**Say:** "We start by defining what we sell. Each plan sets limits, such as how many certificates and substations a customer gets."

### 1.2 Organizations & RLS
**Show:** The organization list and the approvals section.
**Say:** "Each customer is an organization with its own workspace. The database itself keeps them apart, so one customer can never read another's data. Here we see who signed up, approve enterprise customers and see their plan."

### 1.3 Gateway Releases
**Show:** Publish Gateway Daemon Version.
**Say:** "The substation is our small program on the customer's server. We publish its versions here."

### 1.4 Main Gateway
**Show:** Customer main gateways, substations, job queue.
**Say:** "The main gateway is the post office between CertFlow and customer servers. Here we see every gateway, every substation and every job, including stuck and failed ones."

### 1.5 AWS Metered Billing
**Show:** AWS Marketplace invoicing.
**Say:** "Customers who buy through AWS Marketplace are billed by usage. Usage records and plan change requests appear here."

### 1.6 Global Audit & SOC2
**Show:** Security events and the compliance page.
**Say:** "Sign-ins, blocked actions and admin changes across all customers are recorded here, and can be sent to our security monitoring system."

---

## Part 2: Tenant Portal (the customer)

Use one story: **your company runs an online shop, `shop.example.com`.**

### 2.1 Sign up and first-run setup
**Show:** Sign-up, then the setup wizard.
**Say:** "A new company signs up and the wizard does three things: reads the certificate of one of their websites, sets where warnings go, and optionally sets up automatic renewal."

### 2.2 Account: who you are and who works here

| Tab | Show | Say |
|---|---|---|
| **Organization** | Plan and sign-in details | "Our company, our plan and how people sign in." |
| **Modules** | The Certificate Lifecycle switch and substation ticks | "We choose which features we use and which servers run them." |
| **Users & Roles** | Invite a user | "Each person gets a role: Tenant Admin, Cert Manager, Cert Creator, Approver or Auditor. The one who asks and the one who approves can be different people." |
| **Identity & SSO** | Add identity provider | "Staff can sign in with the company's Microsoft, Okta or other account." |
| **Plan & Billing** | Current plan | "Our plan, limits and plan changes." |
| **Security** | Events and alerts | "Come back to this at the end." |

### 2.3 Settings
**General**
**Show:** Organization profile.
**Say:** "Company name, department, city and country are written into every certificate request, so nobody types them again. We also set how early renewal starts."

**Cloud Providers**
**Show:** Connect Cloud Account: AWS, Azure, GCP, Cloudflare, Oracle Cloud.
**Say:** "We connect our clouds once. CertFlow signs in to check the details, stores them encrypted, and uses them to find certificates and prove domain ownership."

### 2.4 Integrations (certificate authorities)
**Show:** The catalog: Public CAs, Free & ACME, Cloud, Private CAs, Connected.
**Say:** "A certificate authority is who issues the certificate. Paid ones such as DigiCert, free ones such as Let's Encrypt, cloud services, or our own internal CA. What we connect here appears in the **Issuer** dropdown later."

### 2.5 Main Gateway
**Show:** The four tabs: Overview, Main gateways, Substations, Scheduled jobs.
**Say:** "CertFlow runs a shared main gateway for everyone. A company that wants its own can add one, run by us in a region or installed in their own network."

### 2.6 Substations
**Show:** Add a substation, the install command, then the online server.
**Say:** "We run one command on our server. The substation connects outwards, so we open no incoming ports. The private key is created on our server and stays there. Each online server appears in the **Placement** dropdown."

### 2.7 Requests & Approvals, then Products & domains
**Show:** New product: name, domains, budget, owners, additional approvers, approvals required, automatic renewal approval.
**Say:** "A product is our application, such as Online Shop. We list its domains, who owns it and who must approve. After this, typing a domain finds the product and sends the request to the right people."

### 2.8 Alerts: notification settings
**Show:** Emails, Slack webhook, warning days, Send Test Alert.
**Say:** "We decide who is warned, and how early: by email or Slack."

### 2.9 Request a certificate
**Show:** New request. Fill in this order.

1. **Common name**: `shop.example.com`
2. **Product**: found from the domain
3. **Certificate type**: single name, several names or wildcard
4. **Issuer**: from Integrations, or the Internal CA
5. **Key algorithm**
6. **When to apply**: automatically, manually or at a set time
7. **Placement**: the substation and where the files go
8. **Justification**

**Say:** "Notice we are mostly selecting, not typing. The product, issuer and server were all set up earlier."

**Import** tab: "Certificates we already own can be brought in, so they are tracked too."

### 2.10 Approve
**Show:** Sign in as the approver, then Approval inbox.
**Say:** "The approver sees what is being asked, by whom and why, then approves or rejects. Nothing is issued before that."

### 2.11 Issue and install
**Show:** All requests, then the request details.
**Say:** "CertFlow gets the certificate and the substation installs it. It tests the web server configuration first. If the test fails, the old certificate is restored, the site keeps running, and we can press Retry."

### 2.12 Certificates
**Show:** All, Active, Expiring, Critical. Open one certificate.
**Say:** "This is the full inventory: who issued it, where it is installed and when it expires. We can renew or revoke it here. We can also watch a website we don't manage yet."

### 2.13 Issuance & ACME

| Tab | Say |
|---|---|
| **DNS automation** | "CertFlow can create the DNS record that proves we own a domain." |
| **Issuer orders** | "Orders placed with certificate authorities and their status." |
| **Cloud locations** | "Which cloud and region holds each certificate." |
| **ACME server** | "Our own tools, such as certbot and Kubernetes cert-manager, can request certificates from CertFlow by themselves." |

### 2.14 Dashboard
**Show:** Health, lifecycle watchlist, authorities, substations.
**Say:** "One screen: what is healthy, what expires soon and what needs action. This is where the day starts."

### 2.15 Alerts
**Show:** 7, 14 and 30 days.
**Say:** "Certificates that need attention, grouped by how urgent they are."

### 2.16 Compliance
**Show:** Run a compliance audit.
**Say:** "It checks our live certificates against the rules, such as weak keys or expired certificates."

### 2.17 Audit Logs and Security
**Show:** Audit Logs, then Account, Security.
**Say:** "Audit Logs answer *who did what*. Security answers *is anything suspicious*, such as repeated blocked actions. Both are records for the auditor."

---

## Part 3: Super Admin (platform operations)

**Say:** "This portal is for our own engineers."

| Screen | Say |
|---|---|
| **Platform Health** | "Are our services running?" |
| **CA Provider Health** | "Are the certificate authorities answering? If one is down, we know before customers do." |
| **Fleet Gateways** | "All substations across customers, and their status." |
| **On-Premises VMs** | "Customer data centre servers we know about." |
| **Operational Audit** | "Technical actions taken on the platform." |

---

## Closing

**Say:** "To sum up: we set up the organization, people, authorities, servers and products once. After that, a certificate is a request, an approval, and an automatic install. Renewal then runs on its own, and every step is recorded."

## Before you present: what not to promise

These are not ready or not yet tested:

| Item | State |
|---|---|
| Single sign-on | The identity broker (Keycloak) is not connected yet |
| Monitoring module | Coming soon |
| Cloud accounts | Wrong logins are rejected; a successful real login has not been tried |
| ACME server | Needs a real domain that you control |
| AWS Marketplace billing | Needs a Marketplace listing |
| Public certificate authorities | Need a real account with the authority |

Practise each screen once before the demo. The narration comes from the screens' labels and the product design, and not every screen has been tested end to end.

## Ready before you start

- A Tenant Admin and an Approver account, in two browser windows.
- One substation showing **Online**.
- The Online Shop product already created.
- No leftover `broken.conf` on the test server (`sudo nginx -t` passes).
