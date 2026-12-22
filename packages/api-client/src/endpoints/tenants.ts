import { type HttpClient } from '../http';
import { type Tenant, type CreateTenantRequest, type UpdateTenantRequest } from '@clm/shared-types';

export class TenantsEndpoint {
  constructor(private http: HttpClient) {}

  list(): Promise<Tenant[]> {
    return this.http.get<Tenant[]>('tenants');
  }

  getMetrics(): Promise<any> {
    return this.http.get<any>('tenants/metrics');
  }

  getMyStatus(): Promise<{ status: string; tenant: Tenant }> {
    return this.http.get<{ status: string; tenant: Tenant }>('tenants/my-status');
  }

  updateStatus(id: string, status: string): Promise<Tenant> {
    return this.http.patch<Tenant>(`tenants/${id}/status`, { status });
  }

  getById(id: string): Promise<Tenant> {
    return this.http.get<Tenant>(`tenants/${id}`);
  }

  create(data: CreateTenantRequest): Promise<Tenant> {
    return this.http.post<Tenant>('tenants', data);
  }

  update(id: string, data: UpdateTenantRequest): Promise<Tenant> {
    return this.http.patch<Tenant>(`tenants/${id}`, data);
  }

  getMySettings(): Promise<{
    tenantId: string;
    alertRecipientEmail: string;
    slackWebhookUrl: string;
    alertThresholdDays: number;
    cryptoPolicies: Record<string, boolean>;
    onboarding: TenantOnboardingState;
  }> {
    return this.http.get('tenants/my-settings');
  }

  updateMySettings(data: {
    alertRecipientEmail?: string;
    slackWebhookUrl?: string;
    alertThresholdDays?: number;
    cryptoPolicies?: Record<string, boolean>;
    /** First-run guide: true marks the step done now; false clears it. */
    onboarding?: { wizardDone?: boolean; checklistHidden?: boolean };
  }): Promise<any> {
    return this.http.patch('tenants/my-settings', data);
  }
}

/** When the tenant portal's first-run guide was finished or hidden (ISO times). */
export interface TenantOnboardingState {
  wizardDoneAt?: string;
  checklistHiddenAt?: string;
}
