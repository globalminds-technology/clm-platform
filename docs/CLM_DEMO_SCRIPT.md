# CertFlow Demo Script

**Length:** about 12 minutes + Q&A
**Audience:** prospective customers, partners, internal reviewers
**Story:** one company, *Acme Global Corp*, going from "we don't know where our certificates are" to "renewals happen by themselves".

> **Note for the presenter:** this script describes the **target product**. Each scene is tagged with when it can be shown live:
> - **[Live today]**
> - **[Phase N]**: build it before showing it live
> - **[Slides]**: show the diagram instead
>
> Until a phase is built, use the diagrams (`CLM_ARCHITECTURE_V3.png`, `CLM_PURCHASE_APPLY_FLOW.png`) for that scene. Never present a mock screen as a working feature.

---

## Before you start (setup checklist)
- [ ] Logged in to the three portals in separate tabs: Super Admin, SaaS Controller, Tenant Portal (Acme Global Corp).
- [ ] One substation running on a Linux VM labelled **NetMagic DC1**, a second labelled **DR1**.
- [ ] A test domain in Route 53, plus one certificate that expires in a few days (for the "risk" moment).
- [ ] Architecture and flow diagrams open in another tab.
- [ ] Phone on silent, notifications off.

---

## 1. Opening: the problem (1 min) [Slides]

> "Let me start with a simple question: does anyone here know exactly how many TLS certificates your company has, and when each one expires?
>
> Most teams don't. Certificates are spread across data centers, AWS, Azure, Kubernetes and old Windows servers. They're bought by different people, from different vendors, and tracked in spreadsheets. And when one expires, the website or API simply goes down.
>
> And it's getting harder. Since March 2026, public certificates can only last 200 days. From March 2027 it's 100 days, and by 2029 it's just 47 days. So a renewal that used to happen once a year will soon happen almost every month, for every certificate. Doing that by hand isn't realistic anymore.
>
> That's the problem CertFlow solves."

---

## 2. The big picture (1.5 min) [Slides: `CLM_ARCHITECTURE_V3.png`]

> "If you've used AWS, you already understand how CertFlow is organised.
>
> At the top, that's us, the platform owner, like AWS itself.
>
> Each customer is a tenant, like an AWS account. Acme Global is our tenant today. They only ever see their own data.
>
> Inside their account they turn on products, the way you turn on EC2 or CloudWatch. Today the product is CLM, certificate lifecycle management. Monitoring is coming next.
>
> Here's the important part. Every tenant gets a **main gateway**, our hub. In their own networks they install small agents we call **substations**: one in the data center, one in the DR site, one in AWS.
>
> Substations only ever make outgoing connections, over mutual TLS. They ask the hub every few minutes, 'do you have any work for me?' If yes, they do it locally. We never open a connection into the customer's network. And private keys are created on the substation itself. They never come to us."

---

## 3. Scene 1: a new customer arrives (1 min) [Phase 6, today: Slides]

*Screen: SaaS Controller, owner area → Private offers.*

> "Acme found us on AWS Marketplace. Our sales team creates a private offer here: their AWS account ID, a yearly plan paid quarterly, and a discount.
>
> Acme accepts it inside their own AWS console. Their tenant is created here automatically, and their main gateway is ready.
>
> Notice there's no invoice and no payment gateway. AWS bills Acme and pays us."

---

## 4. Scene 2: Acme logs in and installs substations (1.5 min) [Phase 2 + 5, partly live today]

*Screen: Tenant Portal login → company SSO → SaaS Controller tenant area → Substations.*

> "Alice is Acme's admin. She logs in with her normal company account. We connect to Microsoft Entra ID, Active Directory, Google or AWS through Keycloak, so there's no new password to remember.
>
> She goes to Substations and clicks *Add substation*. She names it by where it lives, 'NetMagic DC1, production', and copies a one-line install command.
>
> *(run the command on the VM)*
>
> In a few seconds it shows up here: online, version, location, last check-in. Her network team didn't have to open a single inbound port.
>
> She adds a second one for the DR site. And this toggle shows which products run on each substation. CLM is on for both. Monitoring, once it's available, she can enable only where she wants it."

---

## 5. Scene 3: finding every certificate (1 min) [Live today: discovery; Phase 2: as jobs]

*Screen: Tenant Portal → Inventory.*

> "Now the first useful thing: Alice schedules a discovery job. The substations scan their own networks and cloud accounts and send back what they find: certificates, expiry dates, which load balancer uses what, and the subdomains.
>
> And here's the inventory. Every certificate, in which cloud, when it expires, who issued it and where it was bought.
>
> *(point to the red row)* This one expires in four days. Nobody knew about it. That's an outage we just avoided."

---

## 6. Scene 4: requesting a certificate (2 min) [Phase 3 + 4, today: Slides `CLM_PURCHASE_APPLY_FLOW.png`]

*Screen: Tenant Portal → Purchase → New certificate.*

> "Bob is a DevOps engineer. He's a *Certificate Creator* in CertFlow. He needs a wildcard certificate for the payments product.
>
> He picks the type, wildcard. He picks where to buy it. DigiCert, GoDaddy, Namecheap, or the cloud's own certificate service like AWS ACM, Azure or Google. He can even switch vendors at renewal if another one is cheaper.
>
> Then the important part: *where it goes*. He ticks the DC substation, the NGINX path on those servers, and the DR substation, which uses a different path. One certificate, two sites, in parallel.
>
> And *when*: auto, manual with an Apply button, or scheduled. He picks Saturday 2 AM, the maintenance window.
>
> When he submits, CertFlow checks the company's rules automatically: validity, key strength, wildcard allowed. It also notices 'pay.acme.com' isn't linked to any product yet, so it creates that entry and links it to the Payments product."

---

## 7. Scene 5: approval (1 min) [Phase 3, today's approval screen is mock: use Slides]

*Screen: switch user → Priya, Payments product owner → Approvals.*

> "Because it's a new purchase and it costs money, the Payments product owner has to approve it. That's the person whose budget pays for it.
>
> Priya sees the request, the cost, how much budget is left, and exactly where it'll be deployed. One click: approve. If a product needs two approvers, both must approve.
>
> Renewals are different. If nothing changed (same domain, same vendor, same places), they're approved automatically. With certificates soon renewing every month, nobody wants to click approve forty times a year."

---

## 8. Scene 6: issued in minutes (1 min) [Phase 4; DNS automation live today for Route 53]

*Screen: request timeline.*

> "After approval, CertFlow checks the vendor balance and places the order. For this vendor the private key is generated *on the substation*, and only the signing request travels.
>
> The CA asks us to prove we own the domain. Because Acme's DNS is in Route 53, CertFlow adds the validation record by itself. If the DNS were somewhere we can't reach, we'd show the record here for them to add.
>
> *(timeline turns green)* Five to ten minutes later: issued."

---

## 9. Scene 7: Saturday 2 AM (1.5 min) [Phase 2 + 3]

*Screen: Tenant Portal → Substations → NetMagic DC1 → Jobs.*

> "Nobody has to be awake at 2 AM.
>
> The substations already picked up the job ahead of time. At 2 AM each one backs up the old certificate, writes the new one to the right path, tests the config, reloads NGINX, and checks the live site serves the new certificate. If anything fails, it rolls back on its own and alerts the team.
>
> Here's the substation page: jobs allocated, completed, in progress, failed. Here's the log of exactly what ran.
>
> And one more thing. *(stop the hub)* Suppose our platform is down at that moment. The job still runs, because the substation already has it. When the hub comes back, the result is reported."
>
> *Presenter note: if asked, explain the hold rule. A job can only wait as long as its certificate is valid. For longer plans we schedule the renewal, not the certificate.*

---

## 10. Scene 8: Kubernetes teams and renewals (45 s) [Phase 4]

> "The Kubernetes team doesn't want a portal at all. They point cert-manager at our ACME endpoint, the same standard Let's Encrypt uses, and get certificates automatically, still under Acme's company rules.
>
> And when renewal time comes, CertFlow starts it early, approves it automatically, validates DNS, and the substations deploy it again. The cycle just repeats."

---

## 11. Closing (45 s)

> "So in about ten minutes Acme went from not knowing where their certificates were to:
> - a full inventory across clouds and data centers,
> - approvals that match how the company spends money,
> - certificates deployed on schedule, even with our platform offline,
> - private keys that never leave their network,
> - and billing that simply goes through their AWS account.
>
> Next on the platform is Monitoring: logs, metrics and alarms, using the same substations they've already installed.
>
> Happy to take questions."

---

## Likely questions (short answers)

| Question | Answer |
|---|---|
| "Do you ever see our private keys?" | No. Keys are generated on the substation or stay inside the cloud provider. We handle signing requests and public certificates only. |
| "Do we need to open firewall ports?" | No inbound ports. Substations only make outgoing HTTPS (mTLS) connections. |
| "What if your platform goes down?" | Jobs already on the substation still run on time. New certificates need the platform and the CA, so issuance resumes when we're back. |
| "Is GoDaddy/Namecheap a CA?" | GoDaddy runs its own CA. Namecheap resells Sectigo certificates. We record both "bought from" and "issued by". |
| "One certificate in two AWS accounts?" | ACM certificates are tied to one account and region, so we create one per place and show them as one certificate. |
| "How does this compare to Keyfactor or Venafi?" | Same core model (outbound agent, key on device, discovery, policies). We add product-owner budget approvals, purchase from resellers, and offline scheduled execution, at mid-market pricing via AWS Marketplace. |
| "Kubernetes support?" | Yes, through the standard ACME protocol with cert-manager. |
| "Windows / IIS?" | Yes, a Windows substation for IIS and the Windows certificate store (Phase 7). |
| "How is it priced?" | Through AWS Marketplace: monthly, quarterly, yearly or multi-year contracts, or usage-based. |
