# Keycloak Identity & Enterprise SSO Architecture Guide

> **Status:** Reference & Implementation Roadmap (Current production launch uses built-in JWT + Argon2 + Signed SSO Jump Tokens in `SsoService`; Keycloak can be enabled when enterprise IdP federation or centralized MFA is required.)

---

## 1. What is Keycloak?

**Keycloak** is an open-source Identity and Access Management (IAM) server. In the **CLM Platform**, Keycloak acts as a **centralized Single Sign-On (SSO) & Identity Broker** sitting in front of all four portals:

1. **Tenant Portal** (`clm-tenant-portal`)
2. **SaaS Controller** (`clm-saas-controller`)
3. **Super Admin** (`clm-super-admin`)
4. **Edge Gateway Console (`:8080`)** (`clm-gateway-portal`)

Instead of every customer managing separate passwords, Keycloak allows enterprise users to log in once using their corporate credentials (Microsoft Entra ID / Azure AD, Okta, Google Workspace, PingIdentity) and seamlessly access authorized CLM portals.

---

## 2. Current State vs. Future Keycloak State

| Capability | Current Setup (Launch / MVP) | With Keycloak Enabled (Enterprise Phase) |
| :--- | :--- | :--- |
| **User Login** | Email + Argon2id password verified by NestJS (`AuthService`) | OIDC / OAuth 2.0 Authorization Code Flow + PKCE via Keycloak |
| **Enterprise SSO (Okta / Entra ID)** | Not federated | Native SAML 2.0 & OIDC Identity Brokering per Tenant |
| **Portal-to-Gateway Jump (`:8080`)** | Signed 5-min JWT Jump Token (`SsoService.generateGatewayJumpToken`) | OIDC Token Exchange (`KEYCLOAK_OIDC_TOKEN_EXCHANGE`) |
| **MFA / 2FA Policies** | Optional / app-level | Enforced TOTP, WebAuthn / YubiKey, and conditional access policies |
| **Hosting Cost & Complexity** | Zero extra servers (built into Render backend) | Dedicated Keycloak container/cluster + PostgreSQL realm store |

### Existing Hooks in Codebase
The backend already includes foundational Keycloak configuration and SSO jump endpoints:
* [`apps/backend/src/shared/auth/sso.service.ts`](apps/backend/src/shared/auth/sso.service.ts):
  * `getKeycloakConfig()` — returns `realm` (`KEYCLOAK_REALM`), `authServerUrl` (`KEYCLOAK_URL`), and client IDs (`clm-super-admin`, `clm-saas-controller`, `clm-tenant-portal`, `clm-gateway-portal`).
  * `generateGatewayJumpToken()` & `verifyGatewayJumpToken()` — issues and validates short-lived signed jump tokens for 1-click Edge Gateway Console access.
* [`apps/backend/src/shared/auth/auth.controller.ts`](apps/backend/src/shared/auth/auth.controller.ts):
  * Exposes `/api/v1/auth/sso/keycloak-config`, `/api/v1/auth/sso/gateway-jump`, and `/api/v1/auth/sso/verify-gateway-jump`.

---

## 3. Architecture Diagram

```mermaid
flowchart TB
    subgraph Enterprise["Customer Corporate Identity Providers"]
        Entra["Microsoft Entra ID (Azure AD)"]
        Okta["Okta / PingIdentity"]
        Google["Google Workspace"]
    end

    subgraph KeycloakLayer["Keycloak IAM Server (clm-realm)"]
        KC["Keycloak OIDC / SAML Broker<br/>• MFA & Passwordless Policies<br/>• Tenant Organization Mapping<br/>• RBAC Role Claims"]
    end

    subgraph Portals["CLM Web Portals"]
        TP["Tenant Portal<br/>(clm-tenant-portal)"]
        SC["SaaS Controller<br/>(clm-saas-controller)"]
        SA["Super Admin<br/>(clm-super-admin)"]
    end

    subgraph Backend["CLM Control Plane (NestJS)"]
        API["Auth & SsoService<br/>• Validates Keycloak JWKS<br/>• Sets PostgreSQL RLS (app.tenant_id)<br/>• Signs Gateway Jump Token"]
    end

    subgraph VPC["Customer Private VPC / On-Premises"]
        GW["Edge Gateway Console (:8080)<br/>(clm-gateway-portal)<br/>• Zero-Trust Keystore (0600)<br/>• Local X.509 Discovery<br/>• NGINX / ACM Deployment"]
    end

    Entra & Okta & Google -->|"SAML 2.0 / OIDC Federation"| KC
    KC -->|"1. OIDC Login + JWT Access Token"| TP & SC & SA
    TP & SC & SA -->|"2. API Calls with Bearer JWT"| API
    TP -->|"3. Click SSO Jump (:8080)"| API
    API -->|"4. Signed Jump Token (?token=...)"| GW
    GW -->|"5. Verify Jump Token"| API
```

---

## 4. SSO Jump Flow (Tenant Portal to Edge Gateway)

```mermaid
sequenceDiagram
    actor User as DevOps Engineer
    participant TP as Tenant Portal (Cloud)
    participant API as CLM Backend (SsoService)
    participant GW as Edge Gateway Console (:8080)

    User->>TP: Clicks "SSO Jump (:8080)" on Gateway-04
    TP->>API: POST /api/v1/auth/sso/gateway-jump { gatewayId }
    API->>API: Signs 5-minute JWT Jump Token<br/>(sub, email, tenantId, gatewayId, role)
    API-->>TP: Returns jumpUrl (https://.../auth/sso?token=...)
    TP->>GW: Opens jumpUrl in new tab
    GW->>API: POST /api/v1/auth/sso/verify-gateway-jump { token }
    API-->>GW: Validated User Identity & RBAC Role
    GW-->>User: Grants immediate Edge Console access (no second login)
```

---

## 5. Key Use Cases in CLM Platform

### Use Case 1: Enterprise Corporate Login (IdP Brokering)
* **Scenario:** A banking customer requires all engineers to authenticate with their corporate Microsoft Entra ID (with hardware MFA) and forbids creating separate SaaS passwords.
* **How Keycloak Solves It:** Create an Identity Provider link inside `clm-realm` for that organization's domain (`@acmebank.com`). When a user enters their email, Keycloak redirects them to Microsoft Entra ID, maps their AD security groups to CLM roles (`TENANT_ADMIN`, `SECURITY_LEAD`, `DEVOPS_ENGINEER`), and issues a CLM token.

### Use Case 2: Unified Single Sign-On Across All 4 Portals
* **Scenario:** Platform operators or multi-role admins switch between **Tenant Portal**, **SaaS Controller**, and **Super Admin**.
* **How Keycloak Solves It:** Because all clients share `clm-realm`, logging in once gives an active SSO session across all authorized portals. Logging out from one portal revokes the session everywhere (Single Logout).

### Use Case 3: 1-Click Zero-Trust Edge Gateway Jump (`:8080`)
* **Scenario:** An engineer needs to inspect local private key metadata or NGINX deployment logs on a Satellite Gateway without entering credentials again.
* **How Keycloak Solves It:** Token Exchange / Signed Jump Token verifies the user's cloud session and maps their exact RBAC permissions (`READ_ONLY` vs `DEVOPS_ENGINEER`) inside the Gateway Console.

### Use Case 4: Enforced MFA & Compliance Auditing (SOC 2 / PCI-DSS / NIST)
* **Scenario:** Compliance auditors require proof that every certificate issuance or private key operation was performed by an MFA-verified user, and that terminated employees lose access immediately.
* **How Keycloak Solves It:** Enforces TOTP/WebAuthn at the realm level, emits detailed login/token audit events, and immediately blocks access when a user is disabled in the corporate directory (SCIM / LDAP sync).

---

## 6. When Should We Enable Keycloak?

* **Keep Current JWT Auth (Now):** Best for initial launch, fast onboarding, and zero extra infrastructure cost.
* **Enable Keycloak (Later):** When onboarding enterprise customers who require SAML/OIDC corporate login (Okta, Entra ID), centralized MFA enforcement, or Single Logout across all 4 portals.

### Environment Variables Needed When Enabling Keycloak
```env
KEYCLOAK_URL=https://auth.your-domain.com
KEYCLOAK_REALM=clm-realm
GATEWAY_SSO_SECRET=your-32-byte-sso-signing-secret
```
