import { GatewayStatus } from './gateway-status';
import { DeployTargetType } from '../deployment/deploy-target';

export interface Gateway {
  id: string;
  tenantId: string;
  name: string;
  hostname: string;
  ipAddress: string;
  version: string;
  status: GatewayStatus;
  lastHeartbeatAt?: string | null;
  enrolledAt: string;
  targetTypesSupported: DeployTargetType[];
  labels: Record<string, string>;
  managedCertsCount?: number;
  agentKind?: 'LEGACY' | 'SUBSTATION';
  environment?: string;
  locationType?: string;
  region?: string | null;
  siteLabel?: string | null;
  /** Main gateway (hub) serving this substation; null = the shared hub. */
  mainGatewayId?: string | null;
  os?: string | null;
  pollIntervalSec?: number;
  healthState?: string;
  lastPollAt?: string | null;
  clientCertExpiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnrollGatewayRequest {
  name: string;
  labels?: Record<string, string>;
  targetTypesSupported?: DeployTargetType[];
  environment?: 'PROD' | 'DR' | 'UAT' | 'DEV';
  locationType?: 'AWS' | 'AZURE' | 'GCP' | 'OCI' | 'ON_PREM' | 'K8S';
  region?: string;
  siteLabel?: string;
  /** Main gateway (hub) that will serve this substation; omitted = the shared hub. */
  mainGatewayId?: string;
}

export interface EnrollmentTokenResponse {
  tokenId: string;
  gatewayId: string;
  token: string;
  installCommand: string;
  /** Same, for Windows hosts (elevated PowerShell; installs a Windows service). */
  installCommandWindows?: string;
  expiresAt: string;
}

export interface GatewayHeartbeatPayload {
  gatewayId: string;
  version: string;
  timestamp: string;
  metrics: {
    cpuPercent: number;
    memoryMb: number;
    activeDeployments: number;
  };
}

export interface DirectCloudGatewayProvisionRequest {
  gatewayName: string;
  cloudAccountId?: string;
  awsAccountId: string;
  awsRoleArn: string;
  region: string;
  vpcId: string;
  subnetId: string;
  instanceType?: string;
  keyPairName?: string;
  labels?: Record<string, string>;
}

export interface DirectCloudGatewayProvisionResponse {
  gatewayId: string;
  stackId: string;
  stackName: string;
  status: 'PROVISIONING' | 'CREATE_IN_PROGRESS' | 'CREATE_COMPLETE' | 'FAILED';
  message: string;
  estimatedReadyTime: string;
  cloudFormationTemplateUrl?: string;
}

export interface StackEvent {
  timestamp: string;
  resource: string;
  status: string;
  reason?: string;
}

export interface GatewayStackStatusResponse {
  gatewayId: string;
  stackId: string;
  status: 'CREATE_IN_PROGRESS' | 'CREATE_COMPLETE' | 'ROLLBACK_IN_PROGRESS' | 'FAILED';
  heartbeatReceived: boolean;
  ipAddress?: string;
  events: StackEvent[];
}

export interface GatewayVersionRelease {
  id: string;
  version: string;
  releasedAt: string;
  channel: 'STABLE_ENTERPRISE' | 'BETA' | 'SECURITY_CRITICAL';
  downloadUrl: string;
  sha256: string;
  summary: string;
  cvePatches: string[];
  pqcEnabled: boolean;
  adaptersAdded: string[];
  adoptionRate?: string;
  minSupportedVersion: string;
}

export interface PublishGatewayReleaseRequest {
  version: string;
  channel?: 'STABLE_ENTERPRISE' | 'BETA' | 'SECURITY_CRITICAL';
  downloadUrl?: string;
  sha256?: string;
  summary: string;
  cvePatches?: string[];
  pqcEnabled?: boolean;
  adaptersAdded?: string[];
  minSupportedVersion?: string;
}

export interface TriggerGatewayUpgradeRequest {
  targetVersion: string;
}

export interface TriggerGatewayUpgradeResponse {
  gatewayId: string;
  commandId: string;
  status: 'DISPATCHED' | 'UPGRADING';
  targetVersion: string;
  message: string;
}

export interface ProductSuiteItem {
  id: 'CLM_CORE' | 'PQC_SHIELD' | 'CLOUD_INGRESS_SEC';
  name: string;
  tagline: string;
  status: 'ACTIVE_SUBSCRIBED' | 'ADDON_AVAILABLE';
  tier: string;
}



