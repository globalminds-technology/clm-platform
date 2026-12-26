# Plan: Coverage levels (make clear what CertFlow does with each certificate)

## Goal
Every certificate shows how far CertFlow goes with it and what the user must set up first, so nobody has to guess.

## The three levels
1. **Watch** - CertFlow only tracks the certificate and sends expiry alerts (7/30/90 days). Types: Monitored (external or imported). Needs: nothing.
2. **Renew and hand over** - CertFlow renews (with approval for paid CAs) and stores it. A person installs it (Apply button, "Ready to deploy"). Types: request with no target, manual apply, databases/mail/VPN with the generic FILE profile. Needs: nothing or a substation.
3. **Fully automatic** - CertFlow renews, installs, reloads and checks HTTPS. Types: substation (nginx tested; Apache, HAProxy, Tomcat, IIS, DB profiles built but untested), cloud store (AWS ACM etc.), private PKI, ACME client (the client installs). Needs: a substation, a cloud account, or an ACME client.

## What exists today (verified in code)
- Tracking modes: MONITORED, MANAGED_CLOUD, MANAGED_GATEWAY, PRIVATE_PKI, ACME_CLIENT (`packages/shared-types/src/certificates/cert-status.ts`).
- Scheduler renews on `auto_renew`, not on tracking mode. A certificate with placements renews through the request workflow; one without placements renews directly (`lifecycle-scheduler.service.ts`).
- Substation talks to the hub over outbound mTLS only, with signed jobs, no listening ports (`apps/gateway`: `identity.go`, `hubclient/client.go`, `agent.go`). Legacy substations use a non-mTLS path that is off by default in production (`legacy-ingress.guard.ts`).
- Not supported: network appliances (F5 etc.), code-signing, email-signing, automatic web-server setup other than nginx.

## Steps
1. **Define the levels in one place** (shared type): map each tracking mode + placement state to Watch / Renew and hand over / Fully automatic.
2. **Badge on every certificate** (list and detail): level name plus one line on what CertFlow does.
3. **"What you need first" checklist** per level on the certificate detail and the request form (substation online? cloud account connected? ACME client pointed at CertFlow?). Warn when the chosen level can't work yet.
4. **Choose the level on purpose** in the new-request and import forms (target picker: "No target - issue and hold", substation, cloud account).
5. **Help page / table in the portal**: scenario table (what is watched, renewed, installed) and a supported-servers table showing built vs tested.
6. **Verify the unproven paths before promising them**: request with no target (issue and hold); renewal of each type; Apache/HAProxy/Tomcat/IIS on a real server.
7. **Later**: renewal threshold that scales with certificate lifetime (47-day certificates); network-appliance targets.

## Open points to confirm
- Wording of the three level names.
- Whether "Renew and hand over" should also cover certificates that are renewed but not tracked to a place.
- Whether to show levels to all roles or only admin/manager.
