# CertFlow vs. Market CLM Products: Standards & Capability Comparison

**Date:** 2026-12-09
**Status:** Steps 1–2 of the validation method (standards baseline + vendor documentation review). Hands-on trials (step 3) and customer interviews (steps 4–5) are not done yet.
**Compared against:** our planned v2/v3 design ([plan](IMPLEMENTATION_PLAN_2026_12_08_ARCHITECTURE_V2.md), [requirements](CLM_V2_REQUIREMENTS_CONSOLIDATED.md), `CLM_ARCHITECTURE_V3.png`).

---

## 1. Method and limits

| Step | What was done | Limits |
|---|---|---|
| 1. Standards baseline | Read the primary sources for CA/B Forum SC-081v3, RFC 9773 (ARI), NIST SP 1800-16 | Some SC-081 details confirmed from CA blogs, not the ballot text |
| 2. Vendor documentation | Public docs and datasheets for Keyfactor, Venafi (now Palo Alto "Next-Gen Trust Security"), DigiCert Trust Lifecycle Manager, Sectigo Certificate Manager, AppViewX, plus AWS ACM and AWS Marketplace docs | Much of it is **vendor marketing**. A missing feature means **"not found in public docs"**, not "does not exist" |
| 3. Hands-on trials | *Not done* | Needed before final decisions |
| 4–5. Buyer / customer check | *Not done* | |

**Legend:** ✅ documented · 🟡 partial / planned · ❌ missing · ❔ not verified · ⚪ different by design

**Market note:**
- CyberArk bought Venafi in 2024.
- **Palo Alto Networks completed its acquisition of CyberArk on 11 Feb 2026.**
- Venafi's SaaS (with VSatellite) is now documented as Palo Alto **"Next-Gen Trust Security"**.

So the market leader is now part of a large security platform vendor, which is the same "one platform, many products" direction as our v3.

---

## 2. Standards baseline (what any CLM must handle)

| Standard | What it requires | Impact on us |
|---|---|---|
| **CA/B Forum SC-081v3** (approved Apr 2025) | Max public TLS validity **200 days from 15 Mar 2026** (already in force), **100 days from 15 Mar 2027**, **47 days from 15 Mar 2029**. DCV reuse shrinks in parallel, to ~10 days by 2029. | Renewals happen every ~6 months now, ~3 months in 2027 and ~monthly in 2029. **Every manual step per renewal multiplies.** DNS validation runs almost every time. |
| **RFC 8555 – ACME** | Standard protocol for automated issuance and renewal | The protocol every DevOps tool speaks (cert-manager, certbot, Caddy, load balancers) |
| **RFC 9773 – ACME ARI** (Jun 2025) | The server tells clients *when* to renew. Used for mass early renewal during incidents | Cheap to add once we have an ACME server. Lets us force fleet-wide early renewal |
| **RFC 7030 EST / SCEP** | Enrollment for devices and network gear | Needed later for IoT/network customers |
| **NIST SP 1800-16** (TLS server certificate management) | Formal certificate policy, complete inventory, owner per certificate, automation, monitoring, CA agility | Our policy engine, discovery and product-owner model map well |

---

## 3. Capability matrix

| # | Capability | Keyfactor | Venafi / PANW | DigiCert TLM | Sectigo SCM | AppViewX | **CertFlow (planned)** | Verdict |
|---|---|---|---|---|---|---|---|---|
| 1 | Agent in customer network, **outbound-only, pull** | ✅ Orchestrator, 443 outbound | ✅ VSatellite always initiates | ✅ agents & sensors pull over outbound HTTPS | ✅ agents / gateway | ❔ | ✅ substation, mTLS, poll | **Match** |
| 2 | **Key generated on the device/agent** | ✅ on-device key gen (ODKG) | 🟡 platform-generated keys, encrypted in VSatellite with a DEK | ❔ | ❔ | ❔ | ✅ key + CSR on substation | **Match / ahead** |
| 3 | Encrypted key store in the agent, **HSM-protected** option | ❔ | ✅ DEK, optional HSM | ❔ | ❔ | ❔ | 🟡 sealed to substation key, no HSM/TPM option | **Partial: add HSM/TPM option** |
| 4 | **Agent high availability** (several agents per site) | ❔ (not confirmed for orchestrators) | ✅ "High Availability VSatellite" | ❔ | ❔ | ❔ | ❌ one substation per placement | **Gap** |
| 5 | Network discovery (scan segments) | ✅ | ✅ | ✅ sensors | ✅ | ✅ | ✅ | **Match** |
| 6 | Host-level discovery (agent on server) | ✅ | ✅ | ✅ agents | ✅ | ✅ | ✅ | **Match** |
| 7 | Cloud services (ACM, GCP, LBs) | ✅ | ✅ | ✅ sensors manage cloud services | ✅ | 🟡 a reviewer reports no AWS public CA support | ✅ | **Match** |
| 8 | **ACME server for third-party clients** | ✅ Keyfactor ACME server | ✅ | ✅ ACME profiles | ✅ | ❔ | ❌ | **Gap: critical** |
| 9 | **Kubernetes cert-manager** integration | ✅ ACME + Command issuer | ✅ | ✅ | ✅ | ❔ | 🟡 K8s secret adapter only | **Gap** |
| 10 | EST / SCEP | ❔ | ❔ | ✅ sensor proxies ACME/EST/SCEP | ✅ | ❔ | ❌ | Gap (later) |
| 11 | ACME ARI (RFC 9773) | ❔ | ❔ | ❔ | ❔ | ❔ | ❌ | Gap (cheap after #8) |
| 12 | CA-agnostic connectors (DigiCert, Sectigo, GlobalSign, **MS ADCS**, AWS PCA, **Google CAS**, **EJBCA**) | ✅ | ✅ | ✅ (incl. Sectigo connector) | ✅ full list published | ✅ | 🟡 public CAs + ACM/GCP/Azure/OCI. ADCS, Google CAS, EJBCA, Entrust not planned | **Partial: add ADCS first** |
| 13 | **Buy via resellers** (Namecheap, GoDaddy) with wallet & budget | not found | not found | not found | not found | not found | ✅ | ⚪ **Different by design**: mid-market differentiator, not an enterprise expectation |
| 14 | Policy + approval workflows | ✅ (via ServiceNow) | ✅ | ✅ | ✅ | ✅ approve / implement / reject | ✅ product-owner approvals 1..N | **Match** |
| 15 | **Approval on every renewal** | optional (ServiceNow approver can stop a renewal) | ❔ | ❔ | ❔ | optional | 🟡 approval per request; auto-approve for renewals is "optional" | **Adjust**: market treats renewal approval as optional; SC-081 makes it unworkable as a default |
| 16 | **ServiceNow / ITSM** | ✅ app (enroll, renew, revoke + approval) | ✅ | ✅ Store app + CMDB connector | ❔ | ✅ | ❌ | **Gap** (enterprise RFP item) |
| 17 | **Bulk "CA switch"** (replace all certificates from CA X) | ✅ advocated | ❔ | ✅ advocated | ✅ advocated | ✅ **"CA Switch"** feature | ❌ | **Gap** (Entrust distrust lesson) |
| 18 | Expiry alerts, escalation | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | Match |
| 19 | Windows / IIS | ✅ IIS orchestrator | ✅ | ✅ | ✅ | ✅ | ✅ planned | Match |
| 20 | Sold on **AWS Marketplace** (contract + private offer) | ✅ contract listings + private offers | ❔ | ❔ | ❔ | ✅ listing | ✅ planned | Match |
| 21 | Hub-offline execution with long job prefetch | not found | not found | not found | not found | not found | ✅ 90 days | ⚪ **Different by design**: needs adjusting (see §4.3) |
| 22 | Monitoring product sharing the agent | n/a | n/a (part of a platform vendor now) | n/a | n/a | n/a | ⚪ later | ⚪ Platform strategy |

---

## 4. Findings

### 4.1 Confirmed: we are aligned with the market on
- Outbound-only agent architecture (#1). DigiCert describes exactly our model: *pull over outbound HTTPS, no inbound access*.
- On-agent key generation (#2). This matches Keyfactor's ODKG. Venafi instead encrypts platform-generated keys inside the satellite.
- Discovery, cloud integration, policy and approvals, alerts, Windows, and marketplace distribution.

### 4.2 Confirmed gaps (ranked)
1. **ACME server and cert-manager** (#8, #9). Every major competitor has this. Without it, DevOps and Kubernetes users can't plug in.
2. **Renewal approvals must default to automatic** (#15). With 200→100→47-day certificates, a human approval per renewal won't scale. Competitors treat renewal approval as optional.
3. **ServiceNow integration** (#16). Keyfactor and DigiCert both ship ServiceNow Store apps. It is a common enterprise requirement.
4. **Bulk CA switch** (#17). AppViewX markets it explicitly. Everyone cites the 2024 Entrust distrust.
5. **Agent HA** (#4). Venafi documents HA VSatellite. One substation per site is a single point of failure.
6. **HSM/TPM protection for keys at the substation** (#3).
7. **Microsoft ADCS** connector (#12). Common private CA in enterprises.
8. EST/SCEP and ARI (#10, #11). Later.

### 4.3 Corrections to our own design found by this research
- **"Schedule jobs 3 months ahead" conflicts with SC-081.**
  - From March 2027 public certificates last at most 100 days, and from 2029 at most 47.
  - A deploy job prefetched 90 days ahead can carry a certificate that expires before or soon after it runs.
  - **Fix:** prefetch *schedules and renewal triggers*. A certificate payload is only attached once it is issued, and the job must be refused if the certificate expires before `not_before` + a margin.
  - Rule: prefetch window ≤ certificate remaining validity − renewal buffer.
- **AWS ACM exportable certificates:**
  - current docs say **198-day validity**, **$7 per FQDN / $79 per wildcard**, charged at issuance and again at renewal;
  - ACM auto-renews **45 days before expiry**;
  - **deploying the exported certificate is the customer's job**.

  That last point is a **clear opportunity**: the substation can auto-redeploy renewed exportable ACM certificates to EC2/on-prem. That is the missing piece in AWS's own offering.
- **AWS Marketplace contracts** cannot be reduced mid-term (only at renewal). This matches the "can't cancel multi-year contracts" note from the meeting. Overage above a contract is billed via metering records.

### 4.4 Where we are different, and that's OK
- **Reseller purchasing with wallet + product budget** (#13). Not found in any enterprise CLM. Position it as a mid-market / India-market differentiator. Large enterprises will expect direct CA contracts (DigiCert, Sectigo, GlobalSign) instead.
- **Hub-offline execution** (#21). Unusual and a good resilience story, once the §4.3 fix is applied.
- **Monitoring on the same agent.** Valid platform play (compare Palo Alto absorbing CyberArk/Venafi), but it increases the agent's privileges and attack surface. Keep product modules separately permissioned.

---

## 5. Next validation steps
1. **Hands-on trials** of Keyfactor Command, Venafi/PANW Next-Gen Trust Security and DigiCert TLM. Run the same scripts:
   - wildcard to DC + DR
   - IIS on Windows
   - ACM in two accounts
   - renewal with approval
   - substation offline
   - CA switch

   Record steps, time and failures.
2. **Confirm the ❔ cells** with vendor docs or support. In particular: Keyfactor orchestrator HA, Venafi key generation location, and Sectigo/AppViewX ServiceNow support.
3. **RFP checklist**: collect 2–3 public enterprise CLM RFP templates and score us against must-haves.
4. **Customer interviews** (3–5 target customers) using the flow diagram.

---

## Sources
- CA/B Forum SC-081v3: https://cabforum.org/2025/04/11/ballot-sc081v3-introduce-schedule-of-reducing-validity-and-data-reuse-periods/ · DigiCert summary: https://www.digicert.com/faq/tls-ssl-certificate-validity · SSL.com DCV reuse: https://www.ssl.com/guide/certificate-renewal-and-the-dcv-200-day-domain-reuse-policy-what-changes-for-renewals/
- RFC 9773 (ARI): https://www.rfc-editor.org/info/rfc9773 · Let's Encrypt: https://letsencrypt.org/2025/09/16/ARI-RFC
- NIST SP 1800-16: https://www.nccoe.nist.gov/publication/1800-16/ · Vol B: https://www.nccoe.nist.gov/sites/default/files/library/sp1800/tls-serv-cert-mgt-nist-sp1800-16b-final.pdf
- Keyfactor Universal Orchestrator: https://software.keyfactor.com/Core/Current/Content/InstallingAgents/NetCoreOrchestrator/OrchestratorOverview.htm · ODKG: https://software.keyfactor.com/Core-OnPrem/v11.2/Content/ReferenceGuide/Agents.htm · IIS orchestrator: https://github.com/Keyfactor/iis-orchestrator · Test drive (443 outbound): https://docs.keyfactor.com/test-drives/latest/command-test-drive-use-cases-test-guide · ACME + cert-manager: https://software.keyfactor.com/Guides/ACME/Content/ACME/cert-manager_intro.htm · Command issuer: https://github.com/Keyfactor/command-cert-manager-issuer · ServiceNow: https://www.keyfactor.com/blog/self-service-certificate-automation-keyfactor-servicenow/
- Venafi VSatellite (PANW): https://docs.paloaltonetworks.com/content/techdocs/en_US/next-gen-trust-security/next-gen-trust-security/about-vaas/c-VSatellite-Management-about.html · DEK: https://docs.paloaltonetworks.com/next-gen-trust-security/next-gen-trust-security/about-vaas/c-VSatellite-Management-about/c-VSatellite-BackupRestore-about/what-is-the-data-encryption-key-dek · HSM DEK: https://docs.paloaltonetworks.com/next-gen-trust-security/next-gen-trust-security/about-vaas/c-VSatellite-Management-about/t-VSatellite-deployNew/t-VSatellite-hsm-protected-dek · HA: https://docs.paloaltonetworks.com/content/techdocs/en_US/next-gen-trust-security/next-gen-trust-security/about-vaas/c-VSatellite-Management-about/c-ha-vsat-overview.html
- Palo Alto completes CyberArk acquisition: https://investors.paloaltonetworks.com/news-releases/news-release-details/palo-alto-networks-completes-acquisition-cyberark-secure--ai-era
- DigiCert TLM agents & sensors: https://docs.digicert.com/en/trust-lifecycle-manager/get-started/overview/agents-and-sensors.html · ServiceNow: https://docs.digicert.com/en/trust-lifecycle-manager/integration-guides/servicenow.html · cert-manager: https://docs.digicert.com/es/digicert-one/trust-lifecycle-manager/integration-guides/third-party-acme-integration/use-cert-manager-and-digicert-acme-service-with-kubernetes.html
- Sectigo SCM CA-agnostic: https://www.sectigo.com/uploads/resources/Sectigo_Datasheet_CA-Agnostic-Oct-2026.pdf · Automation: https://www.sectigo.com/enterprise-solutions/certificate-manager/ssl-automation
- AppViewX workflows: https://docs.appviewx.com/2026.1.0/oxy_ex/cert_automation_workflows_user_guide.html · CA Switch / Entrust lessons: https://www.appviewx.com/blogs/key-lessons-to-learn-from-entrust-certificate-distrust/ · AWS Marketplace listing: https://aws.amazon.com/marketplace/pp/B097YMPGZQ
- Entrust distrust: https://www.digicert.com/campaigns/entrust-certificate-distrust/faq · https://developers.cloudflare.com/ssl/reference/migration-guides/entrust-distrust/
- AWS ACM exportable certificates: https://docs.aws.amazon.com/acm/latest/userguide/acm-exportable-certificates.html · pricing: https://aws.amazon.com/certificate-manager/pricing/
- AWS Marketplace SaaS contracts: https://docs.aws.amazon.com/marketplace/latest/userguide/saas-contracts.html
