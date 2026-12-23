
import { type HttpClient } from '../http';
import {
  type Gateway,
  type EnrollGatewayRequest,
  type EnrollmentTokenResponse,
  type GatewayCommand,
  type DirectCloudGatewayProvisionRequest,
  type DirectCloudGatewayProvisionResponse,
  type GatewayStackStatusResponse,
  type GatewayVersionRelease,
  type PublishGatewayReleaseRequest,
  type TriggerGatewayUpgradeResponse,
  type GatewaySummary,
  type GatewayJob,
  type GatewayJobDetail,
  type CreateDiscoveryJobRequest,
  type UpdateGatewayPlacementRequest,
} from '@clm/shared-types';

export class GatewaysEndpoint {
  constructor(private http: HttpClient) { }

  list(): Promise<Gateway[]> {
    return this.http.get<Gateway[]>('gateways');
  }

  getById(id: string): Promise<Gateway> {
    return this.http.get<Gateway>(`gateways/${id}`);
  }

  enroll(data: EnrollGatewayRequest): Promise<EnrollmentTokenResponse> {
    return this.http.post<EnrollmentTokenResponse>('gateways/enroll', data);
  }

  provisionCloud(data: DirectCloudGatewayProvisionRequest): Promise<DirectCloudGatewayProvisionResponse> {
    return this.http.post<DirectCloudGatewayProvisionResponse>('gateways/provision-cloud', data);
  }

  /** Installs the substation on an existing EC2 instance through AWS Systems Manager. */
  installViaSsm(data: { name: string; region: string; instanceId: string; awsRoleArn: string; mainGatewayId?: string }): Promise<{ gatewayId: string; commandId: string; instanceId: string }> {
    return this.http.post('gateways/install-via-ssm', data);
  }

  ssmSetup(): Promise<{ principalArn: string | null; externalId: string }> {
    return this.http.get('gateways/ssm-setup');
  }

  ssmStatus(data: { region: string; instanceId: string; awsRoleArn: string; commandId: string }): Promise<{ status: string; done: boolean; ok: boolean; output: string }> {
    return this.http.post('gateways/ssm-status', data);
  }

  getStackStatus(id: string): Promise<GatewayStackStatusResponse> {
    return this.http.get<GatewayStackStatusResponse>(`gateways/${id}/stack-status`);
  }

  getCommands(gatewayId: string): Promise<GatewayCommand[]> {
    return this.http.get<GatewayCommand[]>(`gateways/${gatewayId}/commands`);
  }

  preflight(gatewayId: string, data: { targetType: string; domain?: string }): Promise<{
    success: boolean;
    gatewayOnline: boolean;
    lastHeartbeatAt: string | null;
    heartbeatAgeSeconds: number;
    checks: { name: string; passed: boolean; details: string }[];
  }> {
    return this.http.post<{
      success: boolean;
      gatewayOnline: boolean;
      lastHeartbeatAt: string | null;
      heartbeatAgeSeconds: number;
      checks: { name: string; passed: boolean; details: string }[];
    }>(`gateways/${gatewayId}/preflight`, data);
  }

  delete(id: string): Promise<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>(`gateways/${id}`);
  }

  deleteOffline(): Promise<{ success: boolean; deletedCount: number }> {
    return this.http.delete<{ success: boolean; deletedCount: number }>('gateways/cleanup/offline');
  }

  getCertificates(id: string): Promise<any[]> {
    return this.http.get<any[]>(`gateways/${id}/certificates`);
  }

  // Go substation (hub jobs)
  getSummary(id: string): Promise<GatewaySummary> {
    return this.http.get<GatewaySummary>(`gateways/${id}/summary`);
  }

  updatePlacement(id: string, data: UpdateGatewayPlacementRequest): Promise<GatewaySummary> {
    return this.http.patch<GatewaySummary>(`gateways/${id}/placement`, data);
  }

  listJobs(id: string, filter: { status?: string; kind?: string; limit?: number } = {}): Promise<GatewayJob[]> {
    const qs = new URLSearchParams(
      Object.entries(filter).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]),
    ).toString();
    return this.http.get<GatewayJob[]>(`gateways/${id}/jobs${qs ? `?${qs}` : ''}`);
  }

  getJob(id: string, jobId: string): Promise<GatewayJobDetail> {
    return this.http.get<GatewayJobDetail>(`gateways/${id}/jobs/${jobId}`);
  }

  cancelJob(id: string, jobId: string): Promise<GatewayJob> {
    return this.http.post<GatewayJob>(`gateways/${id}/jobs/${jobId}/cancel`, {});
  }

  createDiscoveryJob(id: string, data: CreateDiscoveryJobRequest): Promise<GatewayJob[]> {
    return this.http.post<GatewayJob[]>(`gateways/${id}/discovery-jobs`, data);
  }

  listReleases(): Promise<GatewayVersionRelease[]> {
    return this.http.get<GatewayVersionRelease[]>('gateways/releases');
  }

  publishRelease(data: PublishGatewayReleaseRequest): Promise<GatewayVersionRelease> {
    return this.http.post<GatewayVersionRelease>('gateways/releases', data);
  }

  triggerUpgrade(id: string, targetVersion: string): Promise<TriggerGatewayUpgradeResponse> {
    return this.http.post<TriggerGatewayUpgradeResponse>(`gateways/${id}/upgrade`, { targetVersion });
  }
}
