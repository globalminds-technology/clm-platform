import { api } from '../../config/api';

const KEY = 'clm_sso_pending';
const CALLBACK_PATH = '/sso/callback';

const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function random(n: number) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return b64url(a);
}

export const ssoRedirectUri = () => `${window.location.origin}${CALLBACK_PATH}`;
export const isSsoCallback = () => window.location.pathname === CALLBACK_PATH;

/**
 * Company SSO (authorization code + PKCE through Keycloak). Asks the backend which IdP owns the
 * email's domain and, when one does, redirects the browser to it. Returns false when there is none.
 */
export async function startSso(email: string, client: 'tenant-portal' | 'saas-controller' = 'saas-controller'): Promise<boolean> {
  const verifier = random(48);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = random(16);
  const res = await api.auth.ssoDiscover({ email: email.trim(), client, redirectUri: ssoRedirectUri(), codeChallenge: challenge, state });
  if (!res.sso || !res.authorizationUrl) return false;
  sessionStorage.setItem(KEY, JSON.stringify({ verifier, state, client }));
  window.location.assign(res.authorizationUrl);
  return true;
}

/** Finishes the redirect back from Keycloak and returns the CertFlow session. */
export async function completeSso() {
  const q = new URLSearchParams(window.location.search);
  const pending = JSON.parse(sessionStorage.getItem(KEY) || 'null');
  sessionStorage.removeItem(KEY);
  if (q.get('error')) throw new Error(q.get('error_description') || q.get('error') || 'Sign-in was cancelled');
  const code = q.get('code');
  if (!code || !pending) throw new Error('This sign-in link is incomplete or was already used. Start again.');
  if (q.get('state') !== pending.state) throw new Error('Sign-in state did not match. Start again.');
  return api.auth.ssoCallback({ code, codeVerifier: pending.verifier, redirectUri: ssoRedirectUri(), client: pending.client });
}
