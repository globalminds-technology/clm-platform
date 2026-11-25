export interface GatewayTelemetry {
  id: string;
  name: string;
  provider: string;
  ip: string;
  version: string;
  status: string;
  latencyMs: number;
  certsCount: number;
  lastHeartbeat: string;
}

export interface CloudAccountEndpoint {
  id: string;
  provider: string;
  accountId: string;
  roleArn: string;
  region: string;
  status: string;
  endpointsCount: number;
}

export interface OnPremEndpoint {
  id: string;
  name: string;
  subnetCidr: string;
  vSatelliteCount: number;
  bastionHost: string;
  status: string;
}

export interface CaVendorPool {
  id: string;
  name: string;
  tier: string;
  balanceRemaining: string;
  apiEndpoint: string;
  status: string;
  autoRefill: boolean;
}

export interface OperationalAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  status: string;
}

export type SuperAdminTab =
  | 'fleet'
  | 'cloud-endpoints'
  | 'on-prem'
  | 'ca-vendors'
  | 'health'
  | 'audit';
