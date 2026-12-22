import { type HttpClient } from '../http';

export interface AdminFleetOverview {
  gateways: {
    total: number;
    online: number;
    offline: number;
    terminated_in_aws: number;
    degraded: number;
  };
  cloudAccounts: {
    total: number;
    aws: number;
    gcp: number;
    azure: number;
  };
  certificates: {
    total: number;
    active: number;
  };
  tenants: {
    total: number;
    active: number;
  };
  infrastructure: {
    database: {
      status: string;
      latencyMs: number;
      poolTotal: number;
      poolIdle: number;
      poolWaiting: number;
      rlsEnforced: boolean;
    };
    timestamp: string;
  };
}

export interface AdminFleetGateway {
  id: string;
  tenantId: string;
  tenantName: string;
  name: string;
  hostname: string;
  ip: string;
  version: string;
  status: string;
  provider: string;
  targetTypesSupported: string[];
  labels: Record<string, any>;
  certsCount: number;
  lastHeartbeat: string;
}

export interface AdminCaProviderHealth {
  id: string;
  provider: string;
  /** OPERATIONAL | DEGRADED | FAILING | NO_RECENT_ORDERS, from the last 24 hours of orders. */
  status: string;
  connectedTenantAccounts: number;
  tenants: number;
  accountsWithErrors: number;
  issued24h: number;
  failed24h: number;
  pendingOrders: number;
  lastIssuedAt: string | null;
  lastError: string | null;
}

export interface AdminOperationalAuditEntry {
  id: string;
  tenantId: string;
  tenantName: string;
  actor: string;
  action: string;
  target: string;
  metadata: Record<string, any>;
  status: string;
  timestamp: string;
}

export class AdminEndpoint {
  constructor(private http: HttpClient) {}

  getFleetOverview(): Promise<AdminFleetOverview> {
    return this.http.get<AdminFleetOverview>('admin/fleet/overview');
  }

  listFleetGateways(): Promise<AdminFleetGateway[]> {
    return this.http.get<AdminFleetGateway[]>('admin/fleet/gateways');
  }

  syncGatewayAwsStatus(gatewayId: string): Promise<any> {
    return this.http.post<any>(`admin/fleet/gateways/${gatewayId}/sync-aws-status`, {});
  }

  upgradeGateway(gatewayId: string, targetVersion: string): Promise<any> {
    return this.http.post<any>(`admin/fleet/gateways/${gatewayId}/upgrade`, { targetVersion });
  }

  getCaProvidersHealth(): Promise<AdminCaProviderHealth[]> {
    return this.http.get<AdminCaProviderHealth[]>('admin/ca-providers/health');
  }

  listOperationalAudit(params?: { limit?: number; action?: string }): Promise<AdminOperationalAuditEntry[]> {
    return this.http.get<AdminOperationalAuditEntry[]>('admin/audit/operational', params);
  }

  listTenants(): Promise<any[]> {
    return this.http.get<any[]>('admin/tenants');
  }

  updateTenantTier(
    tenantId: string,
    data: { tier: string; maxCertificates?: number; maxGateways?: number },
  ): Promise<any> {
    return this.http.patch<any>(`admin/tenants/${tenantId}/tier`, data);
  }

  updateTenantStatus(tenantId: string, status: string): Promise<any> {
    return this.http.patch<any>(`admin/tenants/${tenantId}/status`, { status });
  }

  getBillingOverview(): Promise<any> {
    return this.http.get<any>('admin/billing/overview');
  }

  generateBillingInvoices(): Promise<{ generatedCount: number }> {
    return this.http.post<{ generatedCount: number }>('admin/billing/generate-invoices', {});
  }

  listRegulatoryAudit(limit = 150): Promise<any[]> {
    return this.http.get<any[]>('admin/audit/regulatory', { limit });
  }
}
