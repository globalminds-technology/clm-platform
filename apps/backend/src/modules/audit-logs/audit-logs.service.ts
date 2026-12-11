import { Injectable, Logger, Optional } from '@nestjs/common';
import { SecurityEventsService } from '../security/security-events.service';
import type { SecurityCategory, SecuritySeverity } from '@clm/shared-types';

/** Audit actions that also go to the SOC security log. */
const SECURITY_RELEVANT: Record<string, [SecurityCategory, SecuritySeverity, string?]> = {
  SSO_LOGIN: ['AUTH', 'INFO', 'LOGIN_SUCCEEDED'],
  USER_CREATED: ['ADMIN', 'LOW'],
  USER_UPDATED: ['ADMIN', 'LOW'],
  USER_DELETED: ['ADMIN', 'MEDIUM'],
  IDENTITY_PROVIDER_CREATED: ['ADMIN', 'MEDIUM'],
  IDENTITY_PROVIDER_UPDATED: ['ADMIN', 'MEDIUM'],
  IDENTITY_PROVIDER_DELETED: ['ADMIN', 'HIGH'],
  SSO_GROUP_MAPPING_CHANGED: ['ADMIN', 'MEDIUM'],
  TENANT_SETTINGS_CHANGED: ['ADMIN', 'LOW'],
  PRODUCTS_CHANGED: ['ADMIN', 'LOW'],
  TENANT_SUSPENDED: ['ADMIN', 'HIGH'],
  CA_INTEGRATION_CREATED: ['ADMIN', 'MEDIUM'],
  CA_INTEGRATION_UPDATED: ['ADMIN', 'MEDIUM'],
  CA_INTEGRATION_DELETED: ['ADMIN', 'MEDIUM'],
  DNS_PROVIDER_CREATED: ['ADMIN', 'MEDIUM'],
  DNS_PROVIDER_DELETED: ['ADMIN', 'MEDIUM'],
  ACME_EAB_CREATED: ['ADMIN', 'MEDIUM'],
  ACME_EAB_REVOKED: ['ADMIN', 'LOW'],
  CERT_REVOKED: ['CERTIFICATE', 'MEDIUM'],
  CERT_IMPORTED: ['KEY', 'LOW', 'KEY_UPLOADED'],
  CERT_DEPLOY_FAILED: ['CERTIFICATE', 'LOW'],
  GATEWAY_ENROLLED: ['SUBSTATION', 'LOW'],
  GATEWAY_CERT_ROTATED: ['SUBSTATION', 'INFO'],
  GATEWAY_UPGRADED: ['SUBSTATION', 'LOW'],
  GATEWAY_DECOMMISSIONED: ['SUBSTATION', 'MEDIUM'],
};
import { type AuditLog } from '@clm/shared-types';
import { AuditLogsRepository } from './audit-logs.repository';
import { CreateAuditLogDto } from './dto/create-audit-log.dto';

@Injectable()
export class AuditLogsService {
  private readonly logger = new Logger(AuditLogsService.name);

  constructor(
    private readonly auditLogsRepository: AuditLogsRepository,
    @Optional() private readonly security?: SecurityEventsService,
  ) { }

  async log(tenantId: string, dto: CreateAuditLogDto): Promise<AuditLog> {
    const sec = SECURITY_RELEVANT[dto.action as string];
    if (sec && this.security) {
      const [category, severity, eventType] = sec;
      void this.security.record({
        tenantId: tenantId && tenantId !== '00000000-0000-0000-0000-000000000000' ? tenantId : null,
        category, severity, eventType: eventType || String(dto.action),
        actorId: dto.actorId, actorEmail: dto.actorEmail, sourceIp: dto.ipAddress,
        targetType: dto.resourceType, targetId: dto.resourceId,
        message: `${String(dto.action).replace(/_/g, ' ').toLowerCase()} (${dto.resourceType}${dto.resourceId ? ' ' + dto.resourceId : ''})`,
        details: { ...(dto.metadata || {}), ...(eventType === 'LOGIN_SUCCEEDED' ? { method: 'sso' } : {}) },
      });
    }
    try {
      const record = await this.auditLogsRepository.create(tenantId, dto);
      this.logger.log(`Audit event [${dto.action}] on [${dto.resourceType}:${dto.resourceId}] for tenant ${tenantId}`);
      return record;
    } catch (err: any) {
      this.logger.warn(`PostgreSQL audit log insert failed: ${err.message}`);
      return {
        id: `aud_${Date.now()}`,
        tenantId,
        actorType: dto.actorType,
        actorId: dto.actorId,
        actorEmail: dto.actorEmail,
        action: dto.action,
        resourceType: dto.resourceType,
        resourceId: dto.resourceId,
        metadata: dto.metadata || {},
        ipAddress: dto.ipAddress,
        timestamp: new Date().toISOString(),
      };
    }
  }

  async findAll(tenantId: string, limit = 50, offset = 0): Promise<AuditLog[]> {
    try {
      return await this.auditLogsRepository.findAll(tenantId, limit, offset);
    } catch (err: any) {
      this.logger.warn(`Failed to fetch audit logs from DB for tenant ${tenantId}: ${err.message}`);
      return [];
    }
  }

  async findAllGlobal(limit = 100, offset = 0): Promise<AuditLog[]> {
    try {
      return await this.auditLogsRepository.findAllGlobal(limit, offset);
    } catch (err: any) {
      this.logger.warn(`Failed to fetch global audit logs from DB: ${err.message}`);
      return [];
    }
  }
}
