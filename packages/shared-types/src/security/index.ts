export type SecuritySeverity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type SecurityCategory = 'AUTH' | 'ACCESS' | 'KEY' | 'SUBSTATION' | 'CERTIFICATE' | 'ADMIN' | 'ANOMALY';

export interface SecurityEvent {
  id: string;
  tenantId: string | null;
  occurredAt: string;
  category: SecurityCategory;
  eventType: string;
  severity: SecuritySeverity;
  outcome: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
  actorId: string | null;
  actorEmail: string | null;
  sourceIp: string | null;
  userAgent: string | null;
  targetType: string | null;
  targetId: string | null;
  message: string;
  details: Record<string, unknown>;
  hash: string;
}

export interface SecurityAlert {
  id: string;
  tenantId: string | null;
  tenantName?: string | null;
  rule: string;
  severity: Exclude<SecuritySeverity, 'INFO'>;
  title: string;
  details: Record<string, unknown>;
  eventCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  handledBy: string | null;
  handledAt: string | null;
  note: string | null;
}

export interface SecurityOverview {
  counts24h: Record<string, number>;
  openAlerts: number;
  alerts: SecurityAlert[];
  events: SecurityEvent[];
  siem: { webhookUrl: string; minSeverity: SecuritySeverity; secretSet: boolean };
  rules: { rule: string; description: string; severity: string }[];
}

export interface ChainVerification {
  ok: boolean;
  checked: number;
  brokenAt?: { id: string; occurredAt: string };
}
