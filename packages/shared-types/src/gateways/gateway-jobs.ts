export enum GatewayAgentKind {
  LEGACY = 'LEGACY',
  SUBSTATION = 'SUBSTATION',
}

export enum GatewayHealthState {
  UNKNOWN = 'UNKNOWN',
  HEALTHY = 'HEALTHY',
  LATE = 'LATE',
  MISSED = 'MISSED',
  OFFLINE = 'OFFLINE',
}

export enum GatewayEnvironment {
  PROD = 'PROD',
  DR = 'DR',
  UAT = 'UAT',
  DEV = 'DEV',
}

export enum GatewayLocationType {
  AWS = 'AWS',
  AZURE = 'AZURE',
  GCP = 'GCP',
  OCI = 'OCI',
  ON_PREM = 'ON_PREM',
  K8S = 'K8S',
}

export enum GatewayJobKind {
  EXECUTION = 'EXECUTION',
  DISCOVERY = 'DISCOVERY',
  MAINTENANCE = 'MAINTENANCE',
}

export enum GatewayJobType {
  GENERATE_CSR = 'GENERATE_CSR',
  INSTALL_CERT = 'INSTALL_CERT',
  SCAN_NETWORK = 'SCAN_NETWORK',
  SCAN_FILES = 'SCAN_FILES',
  HTTP01_PUBLISH = 'HTTP01_PUBLISH',
  HTTP01_CLEANUP = 'HTTP01_CLEANUP',
  UPGRADE_AGENT = 'UPGRADE_AGENT',
  IMPORT_KEY = 'IMPORT_KEY',
}

export enum GatewayJobStatus {
  SCHEDULED = 'SCHEDULED',
  DELIVERED = 'DELIVERED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
}

export enum InstallProfile {
  FILE = 'FILE',
  NGINX = 'NGINX',
  APACHE = 'APACHE',
  POSTGRESQL = 'POSTGRESQL',
  MONGODB = 'MONGODB',
  HAPROXY = 'HAPROXY',
  TOMCAT = 'TOMCAT',
  KUBERNETES = 'KUBERNETES',
  IIS = 'IIS',
  WINDOWS_STORE = 'WINDOWS_STORE',
  MSSQL = 'MSSQL',
}

export interface GatewayJob {
  id: string;
  gatewayId: string;
  kind: GatewayJobKind;
  type: GatewayJobType;
  status: GatewayJobStatus;
  notBefore: string;
  expiresAt: string;
  /** Payload with certificate bodies shortened; never contains private keys. */
  payloadSummary: Record<string, unknown>;
  attempts: number;
  deliveredAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  result: Record<string, unknown> | null;
  errorMessage: string | null;
  certificateId: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface GatewayJobEvent {
  id: number;
  at: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
}

export interface GatewayJobDetail extends GatewayJob {
  events: GatewayJobEvent[];
}

export interface GatewayJobCounters {
  allocated: number;
  pending: number;
  inProgress: number;
  completed: number;
  failed: number;
}

export interface GatewaySummary {
  id: string;
  name: string;
  agentKind: GatewayAgentKind;
  environment: GatewayEnvironment;
  locationType: GatewayLocationType;
  region: string | null;
  siteLabel: string | null;
  hostname: string;
  os: string | null;
  version: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  healthState: GatewayHealthState;
  lastPollAt: string | null;
  nextPollExpectedAt: string | null;
  pollIntervalSec: number;
  prefetchWindowDays: number;
  clientCertExpiresAt: string | null;
  metrics: Record<string, unknown>;
  counters: GatewayJobCounters;
}

export interface CreateDiscoveryJobRequest {
  /** host:port list for a network scan */
  targets?: string[];
  /** file or directory paths for a file scan */
  paths?: string[];
  notBefore?: string;
}

export interface UpdateGatewayPlacementRequest {
  environment?: GatewayEnvironment;
  locationType?: GatewayLocationType;
  region?: string | null;
  siteLabel?: string | null;
  pollIntervalSec?: number;
  prefetchWindowDays?: number;
}
