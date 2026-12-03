import { Injectable } from '@nestjs/common';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';

export interface DiscoveryJobRecord {
  id: string;
  name: string;
  targets: string;
  ports: string;
  gateway: string;
  status: 'IDLE' | 'RUNNING';
  lastRunAt?: string;
  installationsFound: number;
}

export interface DiscoveredInstallationRecord {
  id: string;
  endpoint: string;
  domain: string;
  issuer: string;
  validUntil: string;
  daysRemaining: number;
  gateway: string;
  status: 'UNMANAGED' | 'MANAGED';
}

@Injectable()
export class DiscoveryService {
  private tablesReady = false;

  constructor(private readonly tenantContextService: TenantContextService) {}

  private async ensureTables(client: any) {
    if (this.tablesReady) return;
    await client.query(`
      CREATE TABLE IF NOT EXISTS discovery_jobs (
        id TEXT PRIMARY KEY,
        tenant_id UUID NOT NULL,
        name TEXT NOT NULL,
        targets TEXT NOT NULL,
        ports TEXT NOT NULL DEFAULT '443',
        gateway TEXT NOT NULL DEFAULT 'INTERNET',
        status TEXT NOT NULL DEFAULT 'IDLE',
        last_run_at TIMESTAMPTZ,
        installations_found INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_discovery_jobs_tenant ON discovery_jobs(tenant_id);

      CREATE TABLE IF NOT EXISTS discovery_installations (
        id TEXT PRIMARY KEY,
        tenant_id UUID NOT NULL,
        endpoint TEXT NOT NULL,
        domain TEXT NOT NULL,
        issuer TEXT NOT NULL,
        valid_until TIMESTAMPTZ NOT NULL,
        days_remaining INTEGER NOT NULL DEFAULT 0,
        gateway TEXT NOT NULL DEFAULT 'Internet Edge',
        status TEXT NOT NULL DEFAULT 'UNMANAGED',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (tenant_id, endpoint)
      );
      CREATE INDEX IF NOT EXISTS idx_discovery_installations_tenant ON discovery_installations(tenant_id);
    `);
    this.tablesReady = true;
  }

  async listJobs(tenantId: string): Promise<DiscoveryJobRecord[]> {
    return this.tenantContextService.withTenantContext(tenantId, async (client) => {
      await this.ensureTables(client);
      const res = await client.query(
        'SELECT * FROM discovery_jobs WHERE tenant_id = $1 ORDER BY created_at DESC;',
        [tenantId],
      );
      return res.rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        targets: r.targets,
        ports: r.ports,
        gateway: r.gateway,
        status: r.status === 'RUNNING' ? 'RUNNING' : 'IDLE',
        lastRunAt: r.last_run_at ? new Date(r.last_run_at).toISOString() : undefined,
        installationsFound: Number(r.installations_found || 0),
      }));
    });
  }

  async createJob(
    tenantId: string,
    dto: { id?: string; name: string; targets: string; ports?: string; gateway?: string },
  ): Promise<DiscoveryJobRecord> {
    const id = dto.id || `job-${Date.now()}`;
    return this.tenantContextService.withTenantContext(tenantId, async (client) => {
      await this.ensureTables(client);
      const res = await client.query(
        `INSERT INTO discovery_jobs (id, tenant_id, name, targets, ports, gateway, status, installations_found)
         VALUES ($1, $2, $3, $4, $5, $6, 'IDLE', 0)
         RETURNING *;`,
        [id, tenantId, dto.name, dto.targets, dto.ports || '443', dto.gateway || 'INTERNET'],
      );
      const r = res.rows[0];
      return {
        id: r.id,
        name: r.name,
        targets: r.targets,
        ports: r.ports,
        gateway: r.gateway,
        status: r.status,
        lastRunAt: r.last_run_at ? new Date(r.last_run_at).toISOString() : undefined,
        installationsFound: Number(r.installations_found || 0),
      };
    });
  }

  async updateJob(
    tenantId: string,
    id: string,
    dto: { status?: 'IDLE' | 'RUNNING'; lastRunAt?: string; installationsFound?: number },
  ): Promise<DiscoveryJobRecord | null> {
    return this.tenantContextService.withTenantContext(tenantId, async (client) => {
      await this.ensureTables(client);
      const res = await client.query(
        `UPDATE discovery_jobs
         SET status = COALESCE($1, status),
             last_run_at = COALESCE($2::timestamptz, last_run_at),
             installations_found = COALESCE($3, installations_found),
             updated_at = NOW()
         WHERE id = $4 AND tenant_id = $5
         RETURNING *;`,
        [dto.status ?? null, dto.lastRunAt ?? null, dto.installationsFound ?? null, id, tenantId],
      );
      if (res.rows.length === 0) return null;
      const r = res.rows[0];
      return {
        id: r.id,
        name: r.name,
        targets: r.targets,
        ports: r.ports,
        gateway: r.gateway,
        status: r.status,
        lastRunAt: r.last_run_at ? new Date(r.last_run_at).toISOString() : undefined,
        installationsFound: Number(r.installations_found || 0),
      };
    });
  }

  async deleteJob(tenantId: string, id: string): Promise<{ success: boolean }> {
    return this.tenantContextService.withTenantContext(tenantId, async (client) => {
      await this.ensureTables(client);
      await client.query('DELETE FROM discovery_jobs WHERE id = $1 AND tenant_id = $2;', [id, tenantId]);
      return { success: true };
    });
  }

  async listInstallations(tenantId: string): Promise<DiscoveredInstallationRecord[]> {
    return this.tenantContextService.withTenantContext(tenantId, async (client) => {
      await this.ensureTables(client);
      const res = await client.query(
        'SELECT * FROM discovery_installations WHERE tenant_id = $1 ORDER BY updated_at DESC;',
        [tenantId],
      );
      return res.rows.map((r: any) => ({
        id: r.id,
        endpoint: r.endpoint,
        domain: r.domain,
        issuer: r.issuer,
        validUntil: new Date(r.valid_until).toISOString(),
        daysRemaining: Number(r.days_remaining || 0),
        gateway: r.gateway,
        status: r.status === 'MANAGED' ? 'MANAGED' : 'UNMANAGED',
      }));
    });
  }

  async upsertInstallation(
    tenantId: string,
    dto: DiscoveredInstallationRecord,
  ): Promise<DiscoveredInstallationRecord> {
    return this.tenantContextService.withTenantContext(tenantId, async (client) => {
      await this.ensureTables(client);
      const res = await client.query(
        `INSERT INTO discovery_installations (id, tenant_id, endpoint, domain, issuer, valid_until, days_remaining, gateway, status)
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8, $9)
         ON CONFLICT (tenant_id, endpoint) DO UPDATE SET
           domain = EXCLUDED.domain,
           issuer = EXCLUDED.issuer,
           valid_until = EXCLUDED.valid_until,
           days_remaining = EXCLUDED.days_remaining,
           gateway = EXCLUDED.gateway,
           status = EXCLUDED.status,
           updated_at = NOW()
         RETURNING *;`,
        [
          dto.id || `inst-${Date.now()}`,
          tenantId,
          dto.endpoint,
          dto.domain,
          dto.issuer,
          dto.validUntil,
          dto.daysRemaining,
          dto.gateway || 'Internet Edge',
          dto.status || 'UNMANAGED',
        ],
      );
      const r = res.rows[0];
      return {
        id: r.id,
        endpoint: r.endpoint,
        domain: r.domain,
        issuer: r.issuer,
        validUntil: new Date(r.valid_until).toISOString(),
        daysRemaining: Number(r.days_remaining || 0),
        gateway: r.gateway,
        status: r.status === 'MANAGED' ? 'MANAGED' : 'UNMANAGED',
      };
    });
  }
}
