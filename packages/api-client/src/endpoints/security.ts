import { type HttpClient } from '../http';
import type { ChainVerification, SecurityAlert, SecurityEvent, SecurityOverview, SecuritySeverity } from '@clm/shared-types';

/** SOC: security events, anomaly alerts, SIEM forwarding (tenant) and the owner's cross-tenant view. */
export class SecurityEndpoint {
  constructor(private http: HttpClient) {}

  overview() {
    return this.http.get<SecurityOverview>('security');
  }
  events(q: { category?: string; severity?: string; limit?: number } = {}) {
    const s = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();
    return this.http.get<SecurityEvent[]>(`security/events${s ? `?${s}` : ''}`);
  }
  verify() {
    return this.http.get<ChainVerification>('security/events/verify');
  }
  updateAlert(id: string, status: SecurityAlert['status'], note?: string) {
    return this.http.patch<SecurityAlert>(`security/alerts/${id}`, { status, note });
  }
  updateSiem(data: { webhookUrl?: string; minSeverity?: SecuritySeverity; rotateSecret?: boolean }) {
    return this.http.put<{ secret?: string }>('security/siem', data);
  }
  testSiem() {
    return this.http.post<{ ok: boolean }>('security/siem/test', {});
  }

  // owner
  ownerOverview() {
    return this.http.get<SecurityOverview>('admin/security');
  }
  ownerUpdateAlert(id: string, status: SecurityAlert['status'], note?: string) {
    return this.http.patch<SecurityAlert>(`admin/security/alerts/${id}`, { status, note });
  }
}
