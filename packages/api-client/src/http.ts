import { ApiClientError } from './errors';

export interface HttpClientConfig {
  baseUrl: string;
  getAuthToken?: () => string | null | Promise<string | null>;
  onUnauthorized?: () => void;
  defaultHeaders?: Record<string, string>;
  /** Which portal this is. Keeps each portal's session and refresh cookie separate. */
  appId?: 'tenant' | 'saas' | 'admin';
  /** Called with a new access token after a silent refresh; store it where getAuthToken reads. */
  onTokenRefreshed?: (accessToken: string, user?: { id: string; email: string; tenantId: string; role: string }) => void;
}

/** Tells the UI whether the server can be reached (a banner listens; see @clm/ui ConnectionBanner). */
function announce(state: 'down' | 'up' | 'gave-up', healthUrl: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('clm:server', { detail: { state, healthUrl } }));
}

/** Routes that must never trigger a silent refresh (they create or end the session). */
const NO_REFRESH = /^(auth\/(login|register|refresh|logout|forgot-password|reset-password|sso\/)|marketplace\/aws\/onboarding)/;

export class HttpClient {
  private baseUrl: string;
  private getAuthToken?: () => string | null | Promise<string | null>;
  private onUnauthorized?: () => void;
  private defaultHeaders: Record<string, string>;
  private appId: 'tenant' | 'saas' | 'admin';
  private onTokenRefreshed?: HttpClientConfig['onTokenRefreshed'];
  private refreshing: Promise<boolean> | null = null;

  constructor(config: HttpClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.getAuthToken = config.getAuthToken;
    this.onUnauthorized = config.onUnauthorized;
    this.defaultHeaders = config.defaultHeaders || {};
    this.appId = config.appId || 'tenant';
    this.onTokenRefreshed = config.onTokenRefreshed;
  }

  /**
   * Exchanges the httpOnly refresh cookie for a new access token. Concurrent
   * callers share one refresh. Returns false when the session is over.
   */
  public refreshSession(): Promise<boolean> {
    if (!this.refreshing) {
      this.refreshing = (async () => {
        try {
          const res = await fetch(`${this.baseUrl}/auth/refresh`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CLM-App': this.appId },
          });
          if (!res.ok) return false;
          const body = await res.json().catch(() => null);
          if (!body?.accessToken) return false;
          this.onTokenRefreshed?.(body.accessToken, body.user);
          return true;
        } catch {
          return false;
        } finally {
          setTimeout(() => { this.refreshing = null; }, 0);
        }
      })();
    }
    return this.refreshing;
  }

  /**
   * fetch() with the API base URL, the bearer token and a silent refresh on 401.
   * For callers that need the raw Response (file downloads, custom error handling).
   */
  public async raw(endpoint: string, init: RequestInit = {}): Promise<Response> {
    const path = endpoint.replace(/^\//, '');
    const send = async () => {
      const headers = new Headers(init.headers || {});
      headers.set('X-CLM-App', this.appId);
      const token = this.getAuthToken ? await this.getAuthToken() : null;
      if (token) headers.set('Authorization', `Bearer ${token}`);
      return fetch(`${this.baseUrl}/${path}`, { ...init, headers, credentials: 'include' });
    };
    let res = await send();
    if (res.status === 401 && !NO_REFRESH.test(path)) {
      if (await this.refreshSession()) res = await send();
      else this.onUnauthorized?.();
    }
    return res;
  }

  public setBaseUrl(url: string) {
    this.baseUrl = url.replace(/\/$/, '');
  }

  public setDefaultHeaders(headers: Record<string, string>) {
    this.defaultHeaders = { ...this.defaultHeaders, ...headers };
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}/${endpoint.replace(/^\//, '')}`;
    const headers = new Headers(options.headers || {});

    // Set default JSON headers
    if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    headers.set('Accept', 'application/json');

    // Add custom default headers
    for (const [key, value] of Object.entries(this.defaultHeaders)) {
      if (!headers.has(key)) {
        headers.set(key, value);
      }
    }

    headers.set('X-CLM-App', this.appId);

    // Attach Bearer token if available
    const explicitAuth = headers.has('Authorization');
    if (this.getAuthToken && !explicitAuth) {
      const token = await this.getAuthToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    const isIdempotent = !options.method || options.method === 'GET' || options.method === 'HEAD';
    // While the server boots or restarts (a dev start, a Render wake-up) reads wait and retry
    // quietly for about 20 seconds instead of failing straight away.
    const maxRetries = isIdempotent ? 14 : 0;
    const healthUrl = `${this.baseUrl}/health/liveness`;
    let attempt = 0;
    let response: Response;

      while (true) {
        try {
          response = await fetch(url, {
            ...options,
            headers,
            credentials: 'include', // Ensures httpOnly refresh cookies are sent per security rules
          });
          if (attempt > 0) announce('up', healthUrl);
          break;
        } catch (networkErr: any) {
          attempt++;
          announce('down', healthUrl);
          if (attempt <= maxRetries) {
            // Backoff: 0.5s, 1s, 1.5s, then 2s between tries.
            await new Promise((resolve) => setTimeout(resolve, Math.min(attempt * 500, 2000)));
            continue;
          }
          announce('gave-up', healthUrl);
          throw networkErr;
        }
      }

      if (response.status === 401 && !NO_REFRESH.test(endpoint.replace(/^\//, ''))) {
        // Access tokens are short-lived: renew once from the refresh cookie and retry.
        if (!explicitAuth && !(options as any)._retried && (await this.refreshSession())) {
          return this.request<T>(endpoint, { ...options, _retried: true } as RequestInit);
        }
        this.onUnauthorized?.();
      }

      if (!response.ok) {
        let errorBody: any = null;
        try {
          errorBody = await response.json();
        } catch {
          errorBody = await response.text().catch(() => null);
        }
        throw ApiClientError.fromResponse(response, errorBody);
      }

      if (response.status === 204) {
        return undefined as unknown as T;
      }

      return (await response.json()) as T;
    }

  public get<T>(endpoint: string, params?: Record<string, any>): Promise<T> {
    let url = endpoint;
    if (params) {
      const searchParams = new URLSearchParams();
      for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null && val !== '') {
          searchParams.append(key, String(val));
        }
      }
      const query = searchParams.toString();
      if (query) {
        url += (url.includes('?') ? '&' : '?') + query;
      }
    }
    return this.request<T>(url, { method: 'GET' });
  }

  public post<T>(endpoint: string, body?: any): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  public put<T>(endpoint: string, body?: any): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  public patch<T>(endpoint: string, body?: any): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  public delete<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE' });
  }
}

