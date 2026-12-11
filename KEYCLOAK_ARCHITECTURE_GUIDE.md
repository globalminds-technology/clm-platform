# Keycloak Identity & Enterprise SSO Architecture Guide

> **Status:** Reference & Implementation Roadmap (Current production launch uses built-in JWT + Argon2; Keycloak can be enabled when enterprise IdP federation or centralized MFA is required.)

---

## 1. What is Keycloak?

**Keycloak** is an open-source Identity and Access Management (IAM) server. In the **CLM Platform**, Keycloak acts as a **centralized Single Sign-On (SSO) & Identity Broker** sitting in front of the three portals:

1. **Tenant Portal** (`clm-tenant-portal`)
2. **SaaS Controller** (`clm-saas-controller`)
3. **Super Admin** (`clm-super-admin`)

Instead of every customer managing separate passwords, Keycloak allows enterprise users to log in once using their corporate credentials (Microsoft Entra ID / Azure AD, Okta, Google Workspace, PingIdentity) and seamlessly access authorized CLM portals.

---

## 2. Current State vs. Future Keycloak State

| Capability | Current Setup (Launch / MVP) | With Keycloak Enabled (Enterprise Phase) |
| :--- | :--- | :--- |
| **User Login** | Email + Argon2id password verified by NestJS (`AuthService`) | OIDC / OAuth 2.0 Authorization Code Flow + PKCE via Keycloak |
| **Enterprise SSO (Okta / Entra ID)** | Not federated | Native SAML 2.0 & OIDC Identity Brokering per Tenant |
| **MFA / 2FA Policies** | Optional / app-level | Enforced TOTP, WebAuthn / YubiKey, and conditional access policies |
| **Hosting Cost & Complexity** | Zero extra servers (built into Render backend) | Dedicated Keycloak container/cluster + PostgreSQL realm store |

### Existing Hooks in Codebase
The backend already includes foundational Keycloak configuration and SSO jump endpoints:
* [`apps/backend/src/shared/auth/sso.service.ts`](apps/backend/src/shared/auth/sso.service.ts):
  * `getKeycloakConfig()` — returns `realm` (`KEYCLOAK_REALM`), `authServerUrl` (`KEYCLOAK_URL`), and client IDs (`clm-super-admin`, `clm-saas-controller`, `clm-tenant-portal`).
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
        API["Auth & SsoService<br/>• Validates Keycloak JWKS<br/>• Sets PostgreSQL RLS (app.tenant_id)"]
    end


    Entra & Okta & Google -->|"SAML 2.0 / OIDC Federation"| KC
    KC -->|"1. OIDC Login + JWT Access Token"| TP & SC & SA
    TP & SC & SA -->|"2. API Calls with Bearer JWT"| API
```

---

## 4. Substations

Substations (the Go agent in customer networks) have no local console and no user login. They authenticate to the hub with client certificates; operators manage them from the Tenant Portal.

---

## 5. Key Use Cases in CLM Platform

### Use Case 1: Enterprise Corporate Login (IdP Brokering)
* **Scenario:** A banking customer requires all engineers to authenticate with their corporate Microsoft Entra ID (with hardware MFA) and forbids creating separate SaaS passwords.
* **How Keycloak Solves It:** Create an Identity Provider link inside `clm-realm` for that organization's domain (`@acmebank.com`). When a user enters their email, Keycloak redirects them to Microsoft Entra ID, maps their AD security groups to CLM roles (`TENANT_ADMIN`, `SECURITY_LEAD`, `DEVOPS_ENGINEER`), and issues a CLM token.

### Use Case 2: Unified Single Sign-On Across All 4 Portals
* **Scenario:** Platform operators or multi-role admins switch between **Tenant Portal**, **SaaS Controller**, and **Super Admin**.
* **How Keycloak Solves It:** Because all clients share `clm-realm`, logging in once gives an active SSO session across all authorized portals. Logging out from one portal revokes the session everywhere (Single Logout).

### Use Case 3: Enforced MFA & Compliance Auditing (SOC 2 / PCI-DSS / NIST)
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
