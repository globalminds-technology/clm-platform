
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
