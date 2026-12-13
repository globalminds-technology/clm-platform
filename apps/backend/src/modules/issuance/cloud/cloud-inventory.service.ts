import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import * as crypto from 'crypto';
import { ACMClient, DescribeCertificateCommand, GetCertificateCommand, ListCertificatesCommand } from '@aws-sdk/client-acm';
import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import { AuditActorType, AuditAction } from '@clm/shared-types';
import { TenantContextService } from '../../../shared/tenancy/tenant-context.service';
import { CryptoService } from '../../../shared/crypto/crypto.service';
import { JobsService } from '../../../shared/jobs/jobs.service';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { awsCredentials, azureToken, gcpToken, http, normalizeGcp, ociRequest, pemCerts } from './cloud-auth';
import { hasCertificateRoom } from '../../../shared/tenancy/quota';

export const QUEUE_CLOUD_INVENTORY = 'cloud-inventory-sync';

/** One certificate as found in one cloud location. */
export interface CloudFinding {
  provider: 'AWS_ACM' | 'GCP_CERTIFICATE_MANAGER' | 'AZURE_KEY_VAULT' | 'OCI_CERTIFICATES';
  accountRef: string | null;
  region: string | null;
  resourceId: string;
  certificatePem: string;
  chainPem?: string;
  inUse: boolean | null;
  exportable: boolean | null;
}

export interface CloudSyncResult {
  cloudAccountId: string;
  provider: string;
  scanned: number;
  newCertificates: number;
  locations: number;
  removedLocations: number;
  errors: string[];
}

/**
 * Discovers certificates held by cloud services (AWS ACM in every configured region,
 * Google Certificate Manager, Azure Key Vault, OCI Certificates). A certificate is
 * identified by its SHA-256 fingerprint, so the same certificate imported into two
 * AWS accounts (or two clouds) is ONE certificate with several locations.
 */
@Injectable()
export class CloudInventoryService implements OnModuleInit {
  private readonly logger = new Logger(CloudInventoryService.name);

  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly cryptoService: CryptoService,
    private readonly jobs: JobsService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  onModuleInit() {
    this.jobs.register<{ tenantId?: string; cloudAccountId?: string }>({
      name: QUEUE_CLOUD_INVENTORY,
      cron: '17 3 * * *',
      retryLimit: 1,
      retryDelaySeconds: 300,
      expireInSeconds: 3600,
      handler: async job => {
        if (job.data?.tenantId && job.data.cloudAccountId) {
          await this.syncAccount(job.data.tenantId, job.data.cloudAccountId);
          return;
        }
        const accounts = await this.tenantContext.withSystemContext(async c =>
          (await c.query(`SELECT id, tenant_id FROM cloud_accounts WHERE provider IN ('AWS', 'GCP', 'AZURE', 'OCI')`)).rows,
        );
        for (const a of accounts) {
          await this.syncAccount(a.tenant_id, a.id).catch(e => this.logger.warn(`Cloud inventory ${a.id}: ${e.message}`));
        }
      },
    });
  }

  // ------------------------------------------------------------------ sync
  async syncAccount(tenantId: string, cloudAccountId: string, actorEmail = 'system'): Promise<CloudSyncResult> {
    const acc = await this.tenantContext.withTenantContext(tenantId, async c => (await c.query(`SELECT * FROM cloud_accounts WHERE id = $1`, [cloudAccountId])).rows[0]);
    if (!acc) throw new NotFoundException('Cloud account not found');
    let creds: any;
    try {
      creds = JSON.parse(this.cryptoService.decryptAes256Gcm(acc.encrypted_credentials, acc.encryption_iv, acc.encryption_tag));
    } catch (e: any) {
      throw new BadRequestException(`Cannot decrypt credentials of ${acc.name}: ${e.message}`);
    }
    creds = { ...creds, roleArn: creds.roleArn || acc.aws_role_arn || undefined, region: creds.region || acc.region || undefined, projectId: creds.projectId || acc.gcp_project_id || undefined };

    const errors: string[] = [];
    const started = new Date();
    let findings: CloudFinding[] = [];
    switch (acc.provider) {
      case 'AWS':
        findings = await this.scanAws(creds, errors);
        break;
      case 'GCP':
        findings = await this.scanGcp(creds, errors);
        break;
      case 'AZURE':
        findings = await this.scanAzure(creds, errors);
        break;
      case 'OCI':
        findings = await this.scanOci(creds, errors);
        break;
      default:
        throw new BadRequestException(`${acc.provider} accounts do not hold certificates`);
    }
    if (!findings.length && errors.length) {
      await this.setAccountStatus(tenantId, cloudAccountId, 'ERROR', errors.join('; '));
      throw new BadRequestException(`Cloud inventory failed for ${acc.name}: ${errors.join('; ')}`);
    }

    let newCertificates = 0;
    for (const f of findings) {
      try {
        if (await this.record(tenantId, cloudAccountId, f)) newCertificates++;
      } catch (e: any) {
        errors.push(`${f.resourceId}: ${e.message}`);
      }
    }
    // Locations of this account that were not seen in a complete scan are gone.
    let removedLocations = 0;
    if (!errors.length) {
      removedLocations = await this.tenantContext.withTenantContext(tenantId, async c =>
        (await c.query(`DELETE FROM certificate_locations WHERE cloud_account_id = $1 AND last_seen_at < $2`, [cloudAccountId, started])).rowCount ?? 0,
      );
    }
    await this.setAccountStatus(tenantId, cloudAccountId, errors.length ? 'ERROR' : 'CONNECTED', errors.length ? errors.slice(0, 5).join('; ') : null);
    await this.auditLogs.log(tenantId, {
      actorType: actorEmail === 'system' ? AuditActorType.SYSTEM : AuditActorType.USER, actorId: actorEmail, actorEmail,
      action: AuditAction.CLOUD_INVENTORY_SYNCED, resourceType: 'CLOUD_ACCOUNT', resourceId: cloudAccountId,
      metadata: { provider: acc.provider, scanned: findings.length, newCertificates, removedLocations, errors: errors.slice(0, 5) },
    });
    return { cloudAccountId, provider: acc.provider, scanned: findings.length, newCertificates, locations: findings.length, removedLocations, errors };
  }

  /** Upserts the certificate (by fingerprint) and its location. Returns true when the certificate is new. */
  private async record(tenantId: string, cloudAccountId: string, f: CloudFinding): Promise<boolean> {
    const x = new crypto.X509Certificate(f.certificatePem);
    const fingerprint = x.fingerprint256.replace(/:/g, '').toLowerCase();
    const names = sanNames(x);
    const cn = /CN=([^,\n]+)/.exec(x.subject)?.[1]?.trim() || names[0] || 'unknown';
    const issuerCn = /CN=([^,\n]+)/.exec(x.issuer)?.[1]?.trim() || x.issuer.split('\n')[0] || 'Unknown';
    const notAfter = new Date(x.validTo);
    const days = Math.ceil((notAfter.getTime() - Date.now()) / 86_400_000);
    const status = days <= 0 ? 'EXPIRED' : days <= 30 ? 'EXPIRING_SOON' : 'ACTIVE';
    const keyAlg = keyAlgorithmOf(x);
    return this.tenantContext.withTenantContext(tenantId, async c => {
      let cert = (await c.query(`SELECT id FROM certificates WHERE fingerprint_sha256 = $1 ORDER BY created_at LIMIT 1`, [fingerprint])).rows[0];
      let isNew = false;
      if (!cert) {
        if (!(await hasCertificateRoom(c, tenantId))) {
          this.logger.warn(`Tenant ${tenantId}: certificate limit reached, not adding ${cn} found in ${f.provider}`);
          return false;
        }
        cert = (
          await c.query(
            `INSERT INTO certificates (tenant_id, domain, sans, status, key_algorithm, tracking_mode, issuer, issued_by, purchased_from,
                                       serial_number, fingerprint_sha256, not_before, not_after, certificate_pem, chain_pem, auto_renew)
             VALUES ($1, $2, $3, $4, $5, 'MANAGED_CLOUD', $6, $6, $7, $8, $9, $10, $11, $12, $13, false) RETURNING id`,
            [tenantId, cn.replace(/^\*\./, '*.'), names.length ? names : [cn], status, keyAlg, issuerCn, f.provider, x.serialNumber, fingerprint,
             new Date(x.validFrom), notAfter, f.certificatePem.trim(), f.chainPem?.trim() || null],
          )
        ).rows[0];
        isNew = true;
      } else {
        await c.query(
          `UPDATE certificates SET status = CASE WHEN status IN ('ACTIVE', 'EXPIRING_SOON', 'EXPIRED') THEN $2 ELSE status END,
                  issued_by = COALESCE(issued_by, $3), certificate_pem = COALESCE(certificate_pem, $4), updated_at = NOW() WHERE id = $1`,
          [cert.id, status, issuerCn, f.certificatePem.trim()],
        );
      }
      await c.query(
        `INSERT INTO certificate_locations (tenant_id, certificate_id, cloud_account_id, provider, account_ref, region, resource_id, in_use, exportable, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
         ON CONFLICT (tenant_id, resource_id) DO UPDATE SET certificate_id = EXCLUDED.certificate_id, cloud_account_id = EXCLUDED.cloud_account_id,
           account_ref = EXCLUDED.account_ref, region = EXCLUDED.region, in_use = EXCLUDED.in_use, exportable = EXCLUDED.exportable, last_seen_at = NOW()`,
        [tenantId, cert.id, cloudAccountId, f.provider, f.accountRef, f.region, f.resourceId, f.inUse, f.exportable],
      );
      return isNew;
    });
  }

  async locations(tenantId: string, certificateId?: string) {
    return this.tenantContext.withTenantContext(tenantId, async c => {
      const r = await c.query(
        `SELECT l.*, a.name AS account_name, ce.domain FROM certificate_locations l
           LEFT JOIN cloud_accounts a ON a.id = l.cloud_account_id JOIN certificates ce ON ce.id = l.certificate_id
          WHERE ($1::uuid IS NULL OR l.certificate_id = $1) ORDER BY ce.domain, l.provider, l.account_ref, l.region`,
        [certificateId ?? null],
      );
      return r.rows.map(l => ({
        id: l.id, certificateId: l.certificate_id, domain: l.domain, cloudAccountId: l.cloud_account_id, cloudAccountName: l.account_name, provider: l.provider,
        accountRef: l.account_ref, region: l.region, resourceId: l.resource_id, inUse: l.in_use, exportable: l.exportable, lastSeenAt: l.last_seen_at,
      }));
    });
  }

  // ------------------------------------------------------------------ providers
  private async scanAws(creds: any, errors: string[]): Promise<CloudFinding[]> {
    const regions: string[] = (Array.isArray(creds.regions) && creds.regions.length ? creds.regions : String(creds.regions || creds.region || 'us-east-1').split(','))
      .map((r: string) => r.trim())
      .filter(Boolean);
    const credentials = await awsCredentials(creds);
    const account = await new STSClient({ region: regions[0], credentials }).send(new GetCallerIdentityCommand({})).then(r => r.Account ?? null).catch(() => null);
    const out: CloudFinding[] = [];
    for (const region of regions) {
      try {
        const acm = new ACMClient({ region, credentials });
        let next: string | undefined;
        do {
          const page = await acm.send(new ListCertificatesCommand({ MaxItems: 100, NextToken: next, CertificateStatuses: ['ISSUED', 'EXPIRED', 'INACTIVE'] as any }));
          next = page.NextToken;
          for (const s of page.CertificateSummaryList || []) {
            if (!s.CertificateArn) continue;
            try {
              const [d, g] = await Promise.all([
                acm.send(new DescribeCertificateCommand({ CertificateArn: s.CertificateArn })),
                acm.send(new GetCertificateCommand({ CertificateArn: s.CertificateArn })),
              ]);
              if (!g.Certificate) continue;
              out.push({
                provider: 'AWS_ACM', accountRef: account ?? /^arn:aws:acm:[^:]+:(\d+):/.exec(s.CertificateArn)?.[1] ?? null, region, resourceId: s.CertificateArn,
                certificatePem: g.Certificate, chainPem: g.CertificateChain, inUse: (d.Certificate?.InUseBy?.length ?? 0) > 0,
                exportable: (d.Certificate as any)?.Options?.Export === 'ENABLED' || d.Certificate?.Type === 'IMPORTED' ? true : false,
              });
            } catch (e: any) {
              errors.push(`${s.CertificateArn}: ${e.message}`);
            }
          }
        } while (next);
      } catch (e: any) {
        errors.push(`ACM ${region}: ${e.name || ''} ${e.message}`.trim());
      }
    }
    return out;
  }

  private async scanGcp(creds: any, errors: string[]): Promise<CloudFinding[]> {
    const g = normalizeGcp(creds);
    const out: CloudFinding[] = [];
    try {
      const h = { Authorization: `Bearer ${await gcpToken(g)}` };
      let pageToken = '';
      do {
        const r = await http<any>(`https://certificatemanager.googleapis.com/v1/projects/${g.projectId}/locations/-/certificates?pageSize=200${pageToken ? `&pageToken=${pageToken}` : ''}`, { headers: h });
        pageToken = r.nextPageToken || '';
        for (const c of r.certificates || []) {
          if (!c.pemCertificate) continue;
          const [leaf, ...chain] = pemCerts(c.pemCertificate);
          if (!leaf) continue;
          out.push({
            provider: 'GCP_CERTIFICATE_MANAGER', accountRef: g.projectId, region: /locations\/([^/]+)/.exec(c.name)?.[1] ?? null, resourceId: c.name,
            certificatePem: leaf, chainPem: chain.join('\n') || undefined, inUse: Array.isArray(c.usedBy) ? c.usedBy.length > 0 : null, exportable: !c.managed,
          });
        }
      } while (pageToken);
    } catch (e: any) {
      errors.push(`Certificate Manager: ${e.message}`);
    }
    return out;
  }

  private async scanAzure(creds: any, errors: string[]): Promise<CloudFinding[]> {
    const vaults: string[] = (Array.isArray(creds.vaultUris) ? creds.vaultUris : String(creds.vaultUris || creds.vaultUri || (creds.vaultName ? `https://${creds.vaultName}.vault.azure.net` : '')).split(','))
      .map((v: string) => v.trim().replace(/\/$/, ''))
      .filter(Boolean);
    if (!vaults.length) {
      errors.push('Azure account has no Key Vault URI (vaultUri / vaultUris)');
      return [];
    }
    const out: CloudFinding[] = [];
    let token: string;
    try {
      token = await azureToken(creds, 'https://vault.azure.net/.default');
    } catch (e: any) {
      errors.push(`Azure token: ${e.message}`);
      return [];
    }
    const h = { Authorization: `Bearer ${token}` };
    for (const v of vaults) {
      try {
        let url: string | null = `${v}/certificates?api-version=7.4&maxresults=25`;
        while (url) {
          const page: any = await http<any>(url, { headers: h });
          url = page.nextLink || null;
          for (const item of page.value || []) {
            try {
              const c = await http<any>(`${item.id}?api-version=7.4`, { headers: h });
              if (!c.cer) continue;
              const pem = derToPem(Buffer.from(c.cer, 'base64'));
              out.push({
                provider: 'AZURE_KEY_VAULT', accountRef: creds.subscriptionId || creds.tenantId || null, region: null, resourceId: String(c.id).replace(/\/[0-9a-f]{32}$/i, ''),
                certificatePem: pem, inUse: null, exportable: c.policy?.key_props?.exportable ?? null,
              });
            } catch (e: any) {
              errors.push(`${item.id}: ${e.message}`);
            }
          }
        }
      } catch (e: any) {
        errors.push(`Key Vault ${v}: ${e.message}`);
      }
    }
    return out;
  }

  private async scanOci(creds: any, errors: string[]): Promise<CloudFinding[]> {
    if (!creds.region || !(creds.compartmentOcid || creds.tenancyOcid)) {
      errors.push('OCI account needs region and compartmentOcid (or tenancyOcid)');
      return [];
    }
    const compartment = creds.compartmentOcid || creds.tenancyOcid;
    const out: CloudFinding[] = [];
    try {
      let page = '';
      do {
        const r = await ociRequest<any>(
          creds, 'GET',
          `https://certificatesmanagement.${creds.region}.oci.oraclecloud.com/20210224/certificates?compartmentId=${encodeURIComponent(compartment)}&limit=100${page ? `&page=${encodeURIComponent(page)}` : ''}`,
        );
        page = r.opcNextPage || '';
        for (const c of r.items || []) {
          if (c.lifecycleState !== 'ACTIVE') continue;
          try {
            const b = await ociRequest<any>(creds, 'GET', `https://certificates.${creds.region}.oci.oraclecloud.com/20210224/certificateBundles/${c.id}?certificateBundleType=CERTIFICATE_CONTENT_PUBLIC_ONLY`);
            if (!b.certificatePem) continue;
            out.push({
              provider: 'OCI_CERTIFICATES', accountRef: creds.tenancyOcid || null, region: creds.region, resourceId: c.id,
              certificatePem: b.certificatePem, chainPem: b.certChainPem, inUse: null, exportable: c.configType !== 'MANAGED_EXTERNALLY_ISSUED_BY_INTERNAL_CA',
            });
          } catch (e: any) {
            errors.push(`${c.id}: ${e.message}`);
          }
        }
      } while (page);
    } catch (e: any) {
      errors.push(`OCI Certificates: ${e.message}`);
    }
    return out;
  }

  private setAccountStatus(tenantId: string, id: string, status: string, error: string | null) {
    return this.tenantContext.withTenantContext(tenantId, c =>
      c.query(`UPDATE cloud_accounts SET status = $2, error_message = $3, last_sync_at = NOW(), updated_at = NOW() WHERE id = $1`, [id, status, error]),
    );
  }
}

function sanNames(x: crypto.X509Certificate): string[] {
  return (x.subjectAltName || '')
    .split(',')
    .map(s => s.trim())
    .filter(s => s.startsWith('DNS:'))
    .map(s => s.slice(4).toLowerCase());
}

function keyAlgorithmOf(x: crypto.X509Certificate): string {
  const k = x.publicKey;
  if (k.asymmetricKeyType === 'ec') return k.asymmetricKeyDetails?.namedCurve === 'secp384r1' ? 'ECDSA_P384' : 'ECDSA_P256';
  return (k.asymmetricKeyDetails?.modulusLength ?? 2048) >= 4096 ? 'RSA_4096' : 'RSA_2048';
}

function derToPem(der: Buffer) {
  return `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;
}
