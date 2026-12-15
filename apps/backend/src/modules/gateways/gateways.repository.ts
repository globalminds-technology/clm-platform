import { Injectable, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { TenantContextService } from '../../shared/tenancy/tenant-context.service';
import {
  GatewayStatus,
  DeployTargetType,
  type Gateway,
  type GatewayCommand,
} from '@clm/shared-types';
import { assertGatewayQuota, hasCertificateRoom, mainGatewaySubstationCap } from '../../shared/tenancy/quota';

/** "3 of 12 gateways (25%)", from live gateway versions. */
function adoptionLabel(onVersion: number, total: number): string {
  if (!total) return 'No gateways enrolled';
  return `${onVersion} of ${total} gateways (${Math.round((onVersion / total) * 100)}%)`;
}

@Injectable()
export class GatewaysRepository {
  constructor(private readonly tenantContextService: TenantContextService) { }

  async findAll(tenantId: string): Promise<Gateway[]> {
    return this.tenantContextService.withTenantContext(tenantId, async client => {
      const res = await client.query(
        `SELECT g.*, COUNT(c.id)::int as managed_certs_count
         FROM gateways g
         LEFT JOIN certificates c ON c.gateway_id = g.id AND c.tenant_id = g.tenant_id
         WHERE g.tenant_id = $1
         GROUP BY g.id
         ORDER BY g.created_at DESC;`,
        [tenantId],
      );
      return res.rows.map(r => this.mapRowToGateway(r));
    });
  }

  async listReleases(): Promise<any[]> {
    return this.tenantContextService.withSystemContext(async (client) => {
      // Adoption is measured from the gateways that actually report this version.
      const res = await client.query(`
        SELECT r.*,
               (SELECT COUNT(*) FROM gateways g WHERE ltrim(g.version, 'v') = ltrim(r.version, 'v'))::int AS on_version,
               (SELECT COUNT(*) FROM gateways)::int AS fleet_total
          FROM gateway_releases r
         ORDER BY r.released_at DESC, r.created_at DESC;
      `);
      return res.rows.map((r) => ({
        id: r.id,
        version: r.version,
        releasedAt: r.released_at instanceof Date ? r.released_at.toISOString() : r.released_at,
        channel: r.channel,
        downloadUrl: r.download_url,
        sha256: r.sha256,
        summary: r.summary,
        cvePatches: typeof r.cve_patches === 'string' ? JSON.parse(r.cve_patches) : r.cve_patches || [],
        pqcEnabled: Boolean(r.pqc_enabled),
        adaptersAdded: typeof r.adapters_added === 'string' ? JSON.parse(r.adapters_added) : r.adapters_added || [],
        adoptionRate: adoptionLabel(Number(r.on_version), Number(r.fleet_total)),
        minSupportedVersion: r.min_supported_version,
      }));
    });
  }

  async findReleaseByVersion(version: string): Promise<any | null> {
    return this.tenantContextService.withSystemContext(async (client) => {
      const res = await client.query('SELECT * FROM gateway_releases WHERE version = $1;', [version]);
      return res.rows[0] || null;
    });
  }

  async createRelease(release: {
    id: string;
    version: string;
    releasedAt: string;
    channel: string;
    downloadUrl: string;
    sha256: string;
    summary: string;
    cvePatches: string[];
    pqcEnabled: boolean;
    adaptersAdded: string[];
    minSupportedVersion?: string;
  }): Promise<any> {
    return this.tenantContextService.withSystemContext(async (client) => {
      const res = await client.query(
        `INSERT INTO gateway_releases (
          id, version, released_at, channel, download_url, sha256, summary,
          cve_patches, pqc_enabled, adapters_added, min_supported_version
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10::jsonb, $11)
        RETURNING *;`,
        [
          release.id,
          release.version,
          release.releasedAt,
          release.channel,
          release.downloadUrl,
          release.sha256,
          release.summary,
          JSON.stringify(release.cvePatches || []),
          release.pqcEnabled,
          JSON.stringify(release.adaptersAdded || []),
          release.minSupportedVersion || '1.0.0',
        ],
      );
      const r = res.rows[0];
      const fleet = await client.query(
        `SELECT COUNT(*) FILTER (WHERE ltrim(version, 'v') = ltrim($1, 'v'))::int AS on_version, COUNT(*)::int AS total FROM gateways`,
        [r.version],
      );
      return {
        id: r.id,
        version: r.version,
        releasedAt: r.released_at instanceof Date ? r.released_at.toISOString() : r.released_at,
        channel: r.channel,
        downloadUrl: r.download_url,
        sha256: r.sha256,
        summary: r.summary,
        cvePatches: typeof r.cve_patches === 'string' ? JSON.parse(r.cve_patches) : r.cve_patches || [],
        pqcEnabled: Boolean(r.pqc_enabled),
        adaptersAdded: typeof r.adapters_added === 'string' ? JSON.parse(r.adapters_added) : r.adapters_added || [],
        adoptionRate: adoptionLabel(fleet.rows[0].on_version, fleet.rows[0].total),
        minSupportedVersion: r.min_supported_version,
      };
    });
  }

  async findById(tenantId: string, id: string): Promise<Gateway | null> {
    return this.tenantContextService.withTenantContext(tenantId, async client => {
      const res = await client.query(
        'SELECT * FROM gateways WHERE id = $1 AND tenant_id = $2;',
        [id, tenantId],
      );
      if (res.rows.length === 0) return null;
      return this.mapRowToGateway(res.rows[0]);
    });
  }

  async findByIdGlobal(id: string): Promise<Gateway | null> {
    return this.tenantContextService.withSystemContext(async client => {
      const res = await client.query('SELECT * FROM gateways WHERE id = $1;', [id]);
      if (res.rows.length === 0) return null;
      return this.mapRowToGateway(res.rows[0]);
    });
  }

  async create(
    tenantId: string,
    data: {
      name: string;
      targetTypesSupported: DeployTargetType[];
      labels?: Record<string, any>;
      environment?: string;
      locationType?: string;
      region?: string;
      siteLabel?: string;
      mainGatewayId?: string | null;
    },
  ): Promise<Gateway> {
    return this.tenantContextService.withTenantContext(tenantId, async client => {
        const tenantCheck = await client.query(
          `SELECT t.status, t.tier, COALESCE(t.max_gateways, p.max_gateways, 2) AS effective_max_gateways
         FROM tenants t
         LEFT JOIN plans p ON p.tier = t.tier
         WHERE t.id = $1;`,
          [tenantId],
        );
        const tenantRow = tenantCheck.rows[0];
        if (tenantRow?.status === 'SUSPENDED') {
          throw new ForbiddenException('Gateway enrollment is locked. Organization workspace is suspended.');
        }

        await assertGatewayQuota(client, tenantId);

        const res = await client.query(
          `INSERT INTO gateways (
          tenant_id, name, hostname, ip_address, version, status, target_types_supported, labels,
          environment, location_type, region, site_label, main_gateway_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, 'PROD'), COALESCE($10, 'ON_PREM'), $11, $12, $13)
        RETURNING *;`,
          [
            tenantId,
            data.name,
            'pending-connection',
            '0.0.0.0',
            'unknown',
            GatewayStatus.OFFLINE,
            data.targetTypesSupported,
            JSON.stringify(data.labels || {}),
            data.environment ?? null,
            data.locationType ?? null,
            data.region ?? null,
            data.siteLabel ?? null,
            data.mainGatewayId ?? null,
          ],
        );
        // New substations run every enabled product that runs on substations.
        await client.query(
          `INSERT INTO gateway_products (tenant_id, gateway_id, product_code)
           SELECT $1, $2, tp.product_code FROM tenant_products tp JOIN platform_products p ON p.code = tp.product_code
            WHERE tp.tenant_id = $1 AND tp.enabled AND p.runs_on_substation ON CONFLICT DO NOTHING`,
          [tenantId, res.rows[0].id],
        );
        return this.mapRowToGateway(res.rows[0]);
      });
  }

  async updateLabels(tenantId: string, gatewayId: string, labelsPatch: Record<string, any>): Promise<void> {
    await this.tenantContextService.withTenantContext(tenantId, async client => {
      await client.query(
        `UPDATE gateways
         SET labels = COALESCE(labels, '{}'::jsonb) || $1::jsonb,
             updated_at = NOW()
         WHERE id = $2 AND tenant_id = $3;`,
        [JSON.stringify(labelsPatch), gatewayId, tenantId],
      );
    });
  }

  /**
   * The main gateway a substation will use, checked inside the tenant's scope: it must be
   * ACTIVE and below the per-gateway substation cap. Returns its hub URL and hosting.
   */
  async resolveMainGateway(
    tenantId: string,
    mainGatewayId: string,
    excludeGatewayId?: string,
  ): Promise<{ id: string; hosting: string; publicUrl: string; substations: number }> {
    return this.tenantContextService.withTenantContext(tenantId, async client => {
      const r = (
        await client.query(
          `SELECT mg.id, mg.hosting, mg.status, mg.public_url,
                  (SELECT COUNT(*)::int FROM gateways g WHERE g.main_gateway_id = mg.id AND g.id IS DISTINCT FROM $2) AS substations
             FROM main_gateways mg WHERE mg.id = $1`,
          [mainGatewayId, excludeGatewayId ?? null],
        )
      ).rows[0];
      if (!r) throw new NotFoundException('Main gateway not found');
      if (r.status !== 'ACTIVE' || !r.public_url) {
        throw new BadRequestException('That main gateway is not active yet. Pick an active main gateway or the shared one.');
      }
      const cap = mainGatewaySubstationCap();
      if (r.substations >= cap) {
        throw new ForbiddenException(`That main gateway already serves ${r.substations} substations (limit ${cap}). Pick another main gateway.`);
      }
      return { id: r.id, hosting: r.hosting, publicUrl: r.public_url, substations: r.substations };
    });
  }

  async saveEnrollmentToken(tenantId: string, gatewayId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await this.tenantContextService.withTenantContext(tenantId, async client => {
      await client.query(
        `INSERT INTO gateway_enrollment_tokens (
          tenant_id, gateway_id, token_hash, expires_at
        ) VALUES ($1, $2, $3, $4);`,
        [tenantId, gatewayId, tokenHash, expiresAt.toISOString()],
      );
    });
  }

  async findAndConsumeEnrollmentToken(tokenHash: string): Promise<{ tenantId: string; gatewayId: string } | null> {
    return this.tenantContextService.withSystemContext(async client => {
      const res = await client.query(
        `SELECT * FROM gateway_enrollment_tokens
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW();`,
        [tokenHash],
      );

      if (res.rows.length === 0) return null;

      const row = res.rows[0];
      await client.query(
        'UPDATE gateway_enrollment_tokens SET used_at = NOW() WHERE id = $1;',
        [row.id],
      );

      return {
        tenantId: row.tenant_id,
        gatewayId: row.gateway_id,
      };
    });
  }

  async activateGateway(gatewayId: string, hostname: string, ipAddress: string, version: string, credentialHash: string): Promise<void> {
    await this.tenantContextService.withSystemContext(async client => {
      await client.query(
        `UPDATE gateways
         SET hostname = $1, ip_address = $2, version = $3, status = $4,
             credential_hash = $5, credential_issued_at = NOW(),
             last_heartbeat_at = NOW(), updated_at = NOW()
         WHERE id = $6;`,
        [hostname, ipAddress, version, GatewayStatus.ONLINE, credentialHash, gatewayId],
      );
    });
  }

  async findCredential(gatewayId: string): Promise<{ tenantId: string; credentialHash: string | null } | null> {
    return this.tenantContextService.withSystemContext(async client => {
      const res = await client.query(
        'SELECT tenant_id, credential_hash FROM gateways WHERE id = $1;',
        [gatewayId],
      );
      if (res.rows.length === 0) return null;
      return { tenantId: res.rows[0].tenant_id, credentialHash: res.rows[0].credential_hash };
    });
  }

  async updateHeartbeat(gatewayId: string, ipAddress: string, version: string, metrics?: any): Promise<void> {
    await this.tenantContextService.withSystemContext(async client => {
      await client.query(
        `UPDATE gateways
         SET ip_address = $1, version = $2, status = $3,
             labels = labels || $4::jsonb,
             last_heartbeat_at = NOW(), updated_at = NOW()
         WHERE id = $5;`,
        [ipAddress, version, GatewayStatus.ONLINE, JSON.stringify({ metrics }), gatewayId],
      );
    });
  }

  async ingestDiscoveredCertificates(
    tenantId: string,
    gatewayId: string,
    certs: Array<{
      domain: string;
      sans?: string[];
      issuer: string;
      serialNumber?: string;
      fingerprintSha256?: string;
      keyAlgorithm?: string;
      notBefore: string;
      notAfter: string;
    }>,
  ): Promise<number> {
    if (!certs || certs.length === 0) return 0;

    return this.tenantContextService.withTenantContext(tenantId, async client => {
      let count = 0;
      for (const cert of certs) {
        if (!cert.domain) continue;
        const notBefore = new Date(cert.notBefore);
        const notAfter = new Date(cert.notAfter);
        const daysRemaining = Math.max(0, Math.ceil((notAfter.getTime() - Date.now()) / (1000 * 60 * 60 * 24)));
        let status = 'ACTIVE';
        if (daysRemaining <= 0) {
          status = 'EXPIRED';
        } else if (daysRemaining <= 30) {
          status = 'EXPIRING_SOON';
        }

        const existing = await client.query(
          'SELECT id FROM certificates WHERE tenant_id = $1 AND domain = $2 LIMIT 1;',
          [tenantId, cert.domain],
        );

        const serialNumber = cert.serialNumber || null;
        const fingerprint = cert.fingerprintSha256 || null;
        const keyAlgorithm = cert.keyAlgorithm || 'RSA_2048';
        const sans = cert.sans && cert.sans.length > 0 ? cert.sans : [cert.domain];

        if (existing.rows.length > 0) {
          await client.query(
            `UPDATE certificates
             SET sans = $1, status = $2, key_algorithm = $3, issuer = $4,
                 serial_number = $5, fingerprint_sha256 = $6, not_before = $7, not_after = $8,
                 gateway_id = COALESCE(gateway_id, $9), updated_at = NOW()
            WHERE id = $10 AND tenant_id = $11; `,
            [sans, status, keyAlgorithm, cert.issuer, serialNumber, fingerprint, notBefore.toISOString(), notAfter.toISOString(), gatewayId, existing.rows[0].id, tenantId],
          );
        } else if (await hasCertificateRoom(client, tenantId)) {
          await client.query(
            `INSERT INTO certificates(
              tenant_id, domain, sans, status, key_algorithm, tracking_mode, issuer,
              serial_number, fingerprint_sha256, not_before, not_after,
              auto_renew, renew_before_days, gateway_id, deployment_target_type
            ) VALUES($1, $2, $3, $4, $5, 'MANAGED_GATEWAY', $6, $7, $8, $9, $10, true, 30, $11, 'GATEWAY'); `,
            [tenantId, cert.domain, sans, status, keyAlgorithm, cert.issuer, serialNumber, fingerprint, notBefore.toISOString(), notAfter.toISOString(), gatewayId],
          );
        }
        count++;
      }
      return count;
    });
  }

  async findPendingCommands(gatewayId: string): Promise<GatewayCommand[]> {
    return this.tenantContextService.withSystemContext(async client => {
      const res = await client.query(
        `SELECT * FROM gateway_commands
         WHERE gateway_id = $1 AND status = 'PENDING'
         ORDER BY created_at ASC; `,
        [gatewayId],
      );

      return res.rows.map(r => this.mapRowToCommand(r));
    });
  }

  async updateCommandStatus(gatewayId: string, commandId: string, status: 'COMPLETED' | 'FAILED', errorMessage?: string): Promise<boolean> {
    return this.tenantContextService.withSystemContext(async client => {
      const res = await client.query(
        `UPDATE gateway_commands
         SET status = $1, error_message = $2, completed_at = NOW()
         WHERE id = $3 AND gateway_id = $4; `,
        [status, errorMessage || null, commandId, gatewayId],
      );
      return (res.rowCount ?? 0) > 0;
    });
  }

  async createCommand(
    tenantId: string,
    gatewayId: string,
    type: string,
    payload: Record<string, any>,
    signature: string,
  ): Promise<GatewayCommand> {
    return this.tenantContextService.withTenantContext(tenantId, async client => {
      const res = await client.query(
        `INSERT INTO gateway_commands(
              tenant_id, gateway_id, type, status, payload, signature, created_at
            ) VALUES($1, $2, $3, 'PENDING', $4, $5, NOW())
          RETURNING *; `,
        [tenantId, gatewayId, type, JSON.stringify(payload), signature],
      );
      return this.mapRowToCommand(res.rows[0]);
    });
  }

  async delete(tenantId: string, id: string): Promise<boolean> {
    return this.tenantContextService.withTenantContext(tenantId, async client => {
      await client.query('UPDATE certificates SET gateway_id = NULL WHERE gateway_id = $1 AND tenant_id = $2;', [id, tenantId]);
      await client.query('DELETE FROM gateway_commands WHERE gateway_id = $1;', [id]);
      await client.query('DELETE FROM gateway_enrollment_tokens WHERE gateway_id = $1;', [id]);
      const res = await client.query('DELETE FROM gateways WHERE id = $1 AND tenant_id = $2;', [id, tenantId]);
      return (res.rowCount ?? 0) > 0;
    });
  }

  async deleteOffline(tenantId: string): Promise<number> {
    return this.tenantContextService.withTenantContext(tenantId, async client => {
      const offlineGws = await client.query(
        `SELECT id FROM gateways WHERE tenant_id = $1 AND status = 'OFFLINE';`,
        [tenantId],
      );
      if (offlineGws.rows.length === 0) return 0;
      const ids = offlineGws.rows.map(r => r.id);
      await client.query(
        `UPDATE certificates SET gateway_id = NULL WHERE gateway_id = ANY($1) AND tenant_id = $2;`,
        [ids, tenantId],
      );
      await client.query(`DELETE FROM gateway_commands WHERE gateway_id = ANY($1);`, [ids]);
      await client.query(`DELETE FROM gateway_enrollment_tokens WHERE gateway_id = ANY($1);`, [ids]);
      const res = await client.query(`DELETE FROM gateways WHERE id = ANY($1) AND tenant_id = $2;`, [ids, tenantId]);
      return res.rowCount ?? 0;
    });
  }

  async findCertificatesByGateway(tenantId: string, gatewayId: string): Promise<any[]> {
    return this.tenantContextService.withTenantContext(tenantId, async client => {
      const res = await client.query(
        `SELECT * FROM certificates WHERE tenant_id = $1 AND gateway_id = $2 ORDER BY not_after ASC;`,
        [tenantId, gatewayId],
      );
      return res.rows.map(row => {
        const notAfter = new Date(row.not_after);
        const daysRemaining = Math.max(0, Math.ceil((notAfter.getTime() - Date.now()) / (1000 * 60 * 60 * 24)));
        return {
          id: row.id,
          domain: row.domain,
          sans: row.sans || [row.domain],
          status: row.status,
          keyAlgorithm: row.key_algorithm,
          issuer: row.issuer,
          serialNumber: row.serial_number,
          fingerprintSha256: row.fingerprint_sha256,
          notBefore: row.not_before,
          notAfter: row.not_after,
          daysRemaining,
          autoRenew: row.auto_renew,
          deploymentTargetType: row.deployment_target_type || 'GATEWAY',
        };
      });
    });
  }

  private mapRowToGateway(row: any): Gateway {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      name: row.name,
      hostname: row.hostname,
      ipAddress: row.ip_address,
      version: row.version,
      status: row.status as GatewayStatus,
      targetTypesSupported: row.target_types_supported as DeployTargetType[],
      labels: typeof row.labels === 'string' ? JSON.parse(row.labels) : row.labels || {},
      managedCertsCount: row.managed_certs_count !== undefined ? parseInt(row.managed_certs_count, 10) : 0,
      lastHeartbeatAt: row.last_heartbeat_at ? new Date(row.last_heartbeat_at).toISOString() : null,
      agentKind: row.agent_kind,
      environment: row.environment,
      locationType: row.location_type,
      region: row.region ?? null,
      siteLabel: row.site_label ?? null,
      mainGatewayId: row.main_gateway_id ?? null,
      os: row.os ?? null,
      pollIntervalSec: row.poll_interval_sec,
      healthState: row.health_state,
      lastPollAt: row.last_poll_at ? new Date(row.last_poll_at).toISOString() : null,
      clientCertExpiresAt: row.client_cert_expires_at ? new Date(row.client_cert_expires_at).toISOString() : null,
      enrolledAt: row.enrolled_at ? new Date(row.enrolled_at).toISOString() : new Date().toISOString(),
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    };
  }

  private mapRowToCommand(row: any): GatewayCommand {
    return {
      id: row.id,
      tenantId: row.tenant_id,
      gatewayId: row.gateway_id,
      type: row.type,
      status: row.status,
      payload: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
      signature: row.signature,
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    };
  }
}
