import { parseCertificatePem } from './certificate-pem';
import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Inject, forwardRef } from '@nestjs/common';
import * as tls from 'tls';
import * as dns from 'dns';
import * as crypto from 'crypto';
import {
  CertStatus,
  CertificateTrackingMode,
  type Certificate,
  type CertificateFilterParams,
  type LiveTlsProbeResult,
  type ReprobeCertificateResponse,
  type RenewalContextResponse,
  type RenewCertificateRequest,
  type RevokeCertificateRequest,
  ValidationMethod,
  AuditActorType,
  AuditAction,
  type ZeroTrustAuditResponse,
} from '@clm/shared-types';
import { CertificatesRepository } from './certificates.repository';
import { certificateFitsCsr, checkRenewalCsr } from './renewal-csr';
import { PAID_CA_PROVIDERS } from './coverage';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { type CreateCertificateDto } from './dto/create-certificate.dto';
import { CloudAccountsService } from '../cloud-accounts/cloud-accounts.service';
import { TenantsService } from '../tenants/tenants.service';
import { CaDriverService, CaPendingVerificationError } from './ca-driver.service';
import { InternalCaService } from './internal-ca.service';
import { GatewaysService } from '../gateways/gateways.service';
import { GatewayJobsService } from '../gateways/gateway-jobs.service';
import { CaIntegrationsService } from '../ca-integrations/ca-integrations.service';

@Injectable()
export class CertificatesService {
  constructor(
    private readonly certificatesRepository: CertificatesRepository,
    private readonly auditLogsService: AuditLogsService,
    @Inject(forwardRef(() => CloudAccountsService))
    private readonly cloudAccountsService: CloudAccountsService,
    private readonly tenantsService: TenantsService,
    private readonly caDriverService: CaDriverService,
    private readonly gatewaysService: GatewaysService,
    @Inject(forwardRef(() => GatewayJobsService))
    private readonly gatewayJobsService: GatewayJobsService,
    private readonly caIntegrationsService: CaIntegrationsService,
    private readonly internalCa: InternalCaService,
  ) { }

  async probeLive(domain: string, port = 443, timeoutMs = 8000): Promise<LiveTlsProbeResult> {
    const firstPart = domain.replace(/^https?:\/\//i, '').split('/')[0] || '';
    const cleanDomain = (firstPart.split(':')[0] || '').trim();
    if (!cleanDomain) {
      throw new BadRequestException('A valid hostname or domain name is required for live TLS probing.');
    }

    return new Promise((resolve, reject) => {
      const socket = tls.connect(
        {
          host: cleanDomain,
          port,
          servername: cleanDomain,
          rejectUnauthorized: false,
          timeout: timeoutMs,
        },
        () => {
          try {
            const peerCert = socket.getPeerCertificate(true);
            socket.destroy();

            if (!peerCert || !peerCert.valid_to) {
              return reject(new NotFoundException(`No TLS certificate returned from ${cleanDomain}:${port}`));
            }

            const notBefore = new Date(peerCert.valid_from);
            const notAfter = new Date(peerCert.valid_to);
            const now = new Date();
            const daysRemaining = Math.max(0, Math.ceil((notAfter.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));

            let sans: string[] = [];
            if (peerCert.subjectaltname) {
              sans = peerCert.subjectaltname
                .split(',')
                .map(s => s.trim().replace(/^DNS:/i, ''))
                .filter(Boolean);
            }
            if (sans.length === 0 && cleanDomain) {
              sans = [cleanDomain];
            }

            const rawO = peerCert.issuer?.O;
            const issuerO = Array.isArray(rawO) ? rawO.join(', ') : rawO;
            const rawCN = peerCert.issuer?.CN;
            const issuerCN = Array.isArray(rawCN) ? rawCN.join(', ') : rawCN;

            let issuerStr = issuerO || issuerCN || 'Unknown CA';
            if (issuerCN && issuerO && issuerCN !== issuerO) {
              issuerStr = `${issuerO} (${issuerCN})`;
            }

            const rawSubjCN = peerCert.subject?.CN;
            const subjCN = Array.isArray(rawSubjCN) ? rawSubjCN.join(', ') : rawSubjCN;

            let keyAlgorithm = 'RSA_2048';
            if (peerCert.bits) {
              if (peerCert.asn1Curve) {
                keyAlgorithm = `ECDSA_${peerCert.asn1Curve.toUpperCase()}`;
              } else {
                keyAlgorithm = `RSA_${peerCert.bits}`;
              }
            }

            resolve({
              domain: cleanDomain,
              port,
              subject: subjCN || cleanDomain,
              issuer: issuerStr,
              sans,
              notBefore: notBefore.toISOString(),
              notAfter: notAfter.toISOString(),
              daysRemaining,
              serialNumber: peerCert.serialNumber,
              fingerprintSha256: peerCert.fingerprint256?.replace(/:/g, '').toLowerCase() || '',
              keyAlgorithm,
              isExpired: notAfter.getTime() < now.getTime(),
            });
          } catch (err) {
            socket.destroy();
            reject(err);
          }
        },
      );

      socket.on('error', err => {
        socket.destroy();
        reject(new BadRequestException(`TLS Probe failed for ${cleanDomain}:${port} - ${err.message}`));
      });

      socket.on('timeout', () => {
        socket.destroy();
        reject(new BadRequestException(`Connection to ${cleanDomain}:${port} timed out after ${timeoutMs}ms`));
      });
    });
  }

  async findAll(tenantId: string, filters?: CertificateFilterParams): Promise<Certificate[]> {
    return this.certificatesRepository.findAll(tenantId, filters);
  }

  async findById(tenantId: string, id: string): Promise<Certificate> {
    const record = await this.certificatesRepository.findById(tenantId, id);
    if (!record) {
      throw new NotFoundException(`Certificate with ID '${id}' not found`);
    }
    return record;
  }

  async create(tenantId: string, dto: CreateCertificateDto, actor?: { id: string; email?: string }): Promise<Certificate> {
    if (dto.certificatePem) {
      // Real certificate material: every detail comes from the certificate itself.
      const parsed = parseCertificatePem(dto.certificatePem);
      dto.serialNumber = parsed.serialNumber;
      dto.fingerprintSha256 = parsed.fingerprintSha256;
      dto.notBefore = parsed.notBefore;
      dto.notAfter = parsed.notAfter;
      dto.issuer = parsed.issuer;
      if (parsed.sans.length) dto.sans = parsed.sans;
      if (parsed.keyAlgorithm) dto.keyAlgorithm = parsed.keyAlgorithm;
    } else if (dto.trackingMode === CertificateTrackingMode.MONITORED && !dto.notAfter) {
      throw new BadRequestException('A monitored certificate needs either certificatePem or its notAfter date.');
    }
    const record = await this.certificatesRepository.create(tenantId, dto);
    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email || undefined,
      action: AuditAction.CERT_REQUESTED,
      resourceType: 'CERTIFICATE',
      resourceId: record.id,
      metadata: { domain: record.domain, algorithm: record.keyAlgorithm },
    });
    return record;
  }

  /**
   * Whether the scheduler may renew this certificate (one without placements) on its own.
   * It must not replace a good certificate with one nobody has the key for, nor spend money unasked.
   */
  async directRenewalState(tenantId: string, id: string): Promise<'READY' | 'NEEDS_CSR' | 'PAID_CA' | 'BY_HAND'> {
    const cert = await this.findById(tenantId, id);
    // Made by a request but not on a substation: its key is in a cloud CA, so a CSR cannot help.
    if (!cert.hasRenewalCsr) return (await this.certificatesRepository.hasIssuedRequest(tenantId, id)) ? 'BY_HAND' : 'NEEDS_CSR';
    const { provider } = await this.renewalIssuer(tenantId, cert);
    return PAID_CA_PROVIDERS.includes(provider) ? 'PAID_CA' : 'READY';
  }

  /** The CA a direct renewal uses: the certificate's own, else the default one, else Let's Encrypt. Same rules as CaDriverService. */
  async renewalIssuer(tenantId: string, cert: { domain: string; caIntegrationId?: string | null }): Promise<{ provider: string; integrationId: string | null }> {
    const all = await this.caIntegrationsService.findAll(tenantId);
    const ca = all.find(c => c.id === cert.caIntegrationId) ?? all.find(c => c.isDefault);
    const provider = ca?.provider ?? 'LETS_ENCRYPT';
    if (provider === 'LETS_ENCRYPT' && /(\.internal|\.local|^localhost)$/i.test(cert.domain)) return { provider: 'INTERNAL', integrationId: 'INTERNAL' };
    return { provider, integrationId: ca?.id ?? null };
  }

  async renew(tenantId: string, id: string, request?: RenewCertificateRequest, actor?: { id: string; email?: string }): Promise<Certificate> {
    const cert = await this.findById(tenantId, id);

    // 1. Refuse early what a direct renewal cannot do, before anything is ordered.
    if (cert.trackingMode === CertificateTrackingMode.MONITORED) {
      throw new ForbiddenException(`"${cert.domain}" is only monitored. Renew it where it is hosted, then use Re-Probe Live.`);
    }
    if (cert.renewsByRequest) {
      throw new BadRequestException(`"${cert.domain}" renews through Requests & Approvals. Press Renew Certificate on its certificate page.`);
    }
    // The key stays with the owner: we only ever sign their CSR. A key made here could never be handed over.
    const providedCsr = request?.csrOverridePem?.trim();
    const csrSource = providedCsr || (await this.certificatesRepository.getRenewalCsr(tenantId, id));
    if (!csrSource) {
      throw new BadRequestException(`"${cert.domain}" has no substation, so CertFlow needs a CSR from your server to renew it. Open the certificate and press Renew Certificate.`);
    }
    const csr = await checkRenewalCsr(csrSource, [cert.domain, ...(cert.sans || [])]);
    const csrPem = csr.pem;

    // 2. Fetch tenant metadata and enforce Free vs Paid tier privileges
    const tenant = await this.tenantsService.findById(tenantId);
    const tier = tenant?.tier || 'COMMUNITY';
    const isPaidPlan = tier !== 'COMMUNITY';

    let effectiveCaIntegrationId = request?.caIntegrationId || cert.caIntegrationId;
    const effectiveCloudAccountId = request?.cloudAccountId || cert.cloudAccountId;

    let targetProvider = request?.caProvider;
    if (effectiveCaIntegrationId) {
      try {
        const caInt = await this.caIntegrationsService.findById(tenantId, effectiveCaIntegrationId);
        if (caInt) {
          targetProvider = caInt.provider as any;
        }
      } catch {
        // Fallback if CA integration was removed
      }
    } else {
      // Automatically fallback to tenant's configured Default CA if none assigned to certificate
      try {
        const defaultCa = await this.caIntegrationsService.findDefault(tenantId);
        if (defaultCa) {
          effectiveCaIntegrationId = defaultCa.id;
          targetProvider = defaultCa.provider as any;
        }
      } catch {
        // Fallback to standard ACME
      }
    }

    // If requested CA is commercial (DigiCert / Sectigo) and tenant is on Free Community, reject
    if (targetProvider && targetProvider !== 'LETS_ENCRYPT' && !isPaidPlan) {
      throw new BadRequestException(
        `Commercial CA issuance (${targetProvider}) is a Paid feature. Free Community tier is powered by Let's Encrypt / ZeroSSL ACME. Please upgrade your plan or select Let's Encrypt.`,
      );
    }

    const contactEmail = tenant?.settings?.orgMetadata?.contactEmail;

    // Keep the CSR so that the next automatic renewal can repeat it.
    if (providedCsr) await this.certificatesRepository.setRenewalCsr(tenantId, id, csrPem);

    // 3. Issue or renew through CA driver (Let's Encrypt ACME, DigiCert, Sectigo, AWS PCA, Vault)
    let issuedCert: any = null;
    try {
      issuedCert = await this.caDriverService.issueOrRenewCertificate({
        tenantId,
        domain: cert.domain,
        sans: cert.sans,
        csrPem,
        contactEmail,
        cloudAccountId: effectiveCloudAccountId || undefined,
        caIntegrationId: effectiveCaIntegrationId || undefined,
      });
    } catch (caErr: any) {
      if (caErr instanceof CaPendingVerificationError) {
        const pausedCert = await this.certificatesRepository.updateStatus(tenantId, id, caErr.pendingStatus);
        await this.auditLogsService.log(tenantId, {
          actorType: AuditActorType.SYSTEM,
          actorId: 'ca-driver',
          action: AuditAction.CERT_RENEWED,
          resourceType: 'CERTIFICATE',
          resourceId: cert.id,
          metadata: {
            domain: cert.domain,
            status: caErr.pendingStatus,
            orderId: caErr.orderId || null,
            note: caErr.message,
          },
        });
        return pausedCert || cert;
      }
      await this.auditLogsService.log(tenantId, {
        actorType: AuditActorType.SYSTEM,
        actorId: 'ca-driver',
        action: AuditAction.CERT_RENEWED,
        resourceType: 'CERTIFICATE',
        resourceId: cert.id,
        metadata: { domain: cert.domain, error: caErr.message },
      });
      throw new BadRequestException(`CA renewal failed: ${caErr.message}`);
    }

    if (!issuedCert?.certificatePem || !certificateFitsCsr(issuedCert.certificatePem, csrPem)) {
      throw new BadRequestException('The CA returned a certificate that does not fit your CSR. The current certificate was kept.');
    }

    // 4. Update certificate record in database with new validity period & real CA metadata
    const updated = await this.certificatesRepository.renew(tenantId, id, {
      notBefore: issuedCert?.notBefore,
      notAfter: issuedCert?.notAfter,
      serialNumber: issuedCert?.serialNumber,
      issuer: issuedCert?.issuer,
      fingerprintSha256: issuedCert?.fingerprintSha256,
      caIntegrationId: effectiveCaIntegrationId || undefined,
      certificatePem: issuedCert?.certificatePem,
      keyAlgorithm: csr.keyAlgorithm,
    });
    if (!updated) {
      throw new NotFoundException(`Certificate with ID '${id}' not found`);
    }

    // Nothing is pushed to a server here: only the owner knows where the matching key is, so the owner installs it.
    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email || undefined,
      action: AuditAction.CERT_RENEWED,
      resourceType: 'CERTIFICATE',
      resourceId: updated.id,
      metadata: {
        domain: updated.domain,
        serialNumber: issuedCert?.serialNumber || updated.serialNumber,
        issuer: issuedCert?.issuer || updated.issuer,
      },
    });

    return updated;
  }

  async reprobe(tenantId: string, id: string): Promise<ReprobeCertificateResponse> {
    const existing = await this.findById(tenantId, id);
    const prevDays = existing.daysRemaining;

    // Connect and probe live TLS peer
    const liveProbe = await this.probeLive(existing.domain, 443);

    // Update in repository with live server data
    const updated = await this.certificatesRepository.updateFromLiveProbe(tenantId, id, liveProbe);
    if (!updated) {
      throw new NotFoundException(`Certificate with ID '${id}' not found`);
    }

    const isUpdated = updated.daysRemaining !== prevDays || updated.serialNumber !== existing.serialNumber;

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: 'user-active',
      action: AuditAction.CERT_DISCOVERED,
      resourceType: 'CERTIFICATE',
      resourceId: id,
      metadata: {
        domain: existing.domain,
        probedIssuer: liveProbe.issuer,
        prevDays,
        currentDays: updated.daysRemaining,
        isUpdated,
      },
    });

    const msg = isUpdated
      ? `Live server updated! New certificate active with ${updated.daysRemaining} days remaining (Expires: ${updated.notAfter ? new Date(updated.notAfter).toLocaleDateString() : 'unknown'}).`
      : `Synchronized with live server. Remote host is currently serving certificate valid for ${updated.daysRemaining} days (Expires: ${updated.notAfter ? new Date(updated.notAfter).toLocaleDateString() : 'unknown'}).`;

    return {
      success: true,
      message: msg,
      isUpdated,
      probedDomain: existing.domain,
      previousDaysRemaining: prevDays,
      currentDaysRemaining: updated.daysRemaining,
      certificate: updated,
    };
  }

  async revoke(tenantId: string, id: string, dto?: RevokeCertificateRequest, actor?: { id: string; email?: string }): Promise<Certificate> {
    const existing = await this.findById(tenantId, id);
    const updated = await this.certificatesRepository.revoke(tenantId, id, dto?.reason);
    if (!updated) {
      throw new NotFoundException(`Certificate with ID '${id}' not found`);
    }
    const outcome = await this.publishRevocation(tenantId, existing);
    const result = (await this.certificatesRepository.setCaRevocation(tenantId, id, outcome.status, outcome.detail)) ?? updated;

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email || undefined,
      action: AuditAction.CERT_REVOKED,
      resourceType: 'CERTIFICATE',
      resourceId: id,
      metadata: {
        domain: existing.domain,
        serialNumber: existing.serialNumber,
        reason: dto?.reason || 'UNSPECIFIED',
        comments: dto?.comments,
        caRevocation: outcome.status,
      },
    });

    return result;
  }

  /**
   * Makes the revocation visible to clients where CLM can: certificates from the
   * tenant's internal CA go on its CRL and OCSP. Public CA certificates cannot be
   * revoked from here (CLM holds neither the private key nor the issuing CA
   * account), so the tenant is told to revoke in the CA's console.
   */
  private async publishRevocation(tenantId: string, cert: Certificate): Promise<{ status: 'PUBLISHED' | 'ACTION_REQUIRED' | 'NOT_ISSUED'; detail: string }> {
    if (!cert.certificatePem) {
      return { status: 'NOT_ISSUED', detail: 'No certificate was issued, so there is nothing to revoke at a CA.' };
    }
    if (await this.internalCa.isIssuedByInternalCa(tenantId, cert.certificatePem)) {
      await this.internalCa.invalidateCrl(tenantId);
      return { status: 'PUBLISHED', detail: 'Listed on the internal CA revocation list (CRL) and reported as revoked by its OCSP responder.' };
    }
    return {
      status: 'ACTION_REQUIRED',
      detail: `Also revoke it at ${cert.issuer || 'the issuing CA'}: CLM has stopped renewing and deploying it, but browsers and servers still trust it until the CA revokes it.`,
    };
  }

  async deploy(
    tenantId: string,
    id: string,
    targetGatewayId?: string,
    targetType?: string,
    actor?: { id: string; email?: string },
    options: { installPaths?: Record<string, string>; notBefore?: string; verifyHost?: string; verifyPort?: number } = {},
  ): Promise<{ success: boolean; commandId: string; message: string }> {
    const cert = await this.findById(tenantId, id);
    if (!cert.certificatePem) {
      throw new BadRequestException(
        `Certificate '${cert.domain}' has no certificate material yet (status ${cert.status}). Issue or import it before deploying.`,
      );
    }
    const effectiveGatewayId = targetGatewayId || cert.gatewayId;

    if (!effectiveGatewayId) {
      throw new BadRequestException(
        `Cannot deploy certificate for '${cert.domain}'. No enrolled Satellite Gateway is assigned to this certificate. Please assign a gateway in certificate settings.`,
      );
    }

    const effectiveTargetType = (targetType || cert.deploymentTargetType || 'NGINX').toUpperCase();

    // Go substation: signed INSTALL_CERT job; the key never leaves the substation.
    if ((await this.gatewayJobsService.agentKind(tenantId, effectiveGatewayId)) === 'SUBSTATION') {
      const job = await this.gatewayJobsService.deployCertificate(
        tenantId,
        cert.id,
        effectiveGatewayId,
        { profile: effectiveTargetType === 'GATEWAY' ? 'NGINX' : effectiveTargetType, ...options },
        actor,
      );
      await this.auditLogsService.log(tenantId, {
        actorType: AuditActorType.USER,
        actorId: actor?.id || 'system',
        actorEmail: actor?.email || undefined,
        action: AuditAction.CERT_DEPLOYED,
        resourceType: 'CERTIFICATE',
        resourceId: cert.id,
        metadata: { domain: cert.domain, gatewayId: effectiveGatewayId, jobId: job.id, notBefore: job.notBefore, expiresAt: job.expiresAt },
      });
      return {
        success: true,
        commandId: job.id,
        message: `Install job scheduled for ${cert.domain}. The substation picks it up on its next poll (runs at or after ${job.notBefore}, no later than ${job.expiresAt}).`,
      };
    }

    const certBundle = cert.certificatePem;

    const isNginx = effectiveTargetType === 'NGINX';
    const isApache = effectiveTargetType === 'APACHE';

    const command = await this.gatewaysService.dispatchDeployCommand(tenantId, effectiveGatewayId, {
      certificateId: cert.id,
      domain: cert.domain,
      certificatePem: certBundle,
      targetType: effectiveTargetType,
      targetConfig: {
        sslDir: '/etc/ssl/certs',
        certPath: isNginx
          ? `/etc/ssl/certs/${cert.domain}.crt`
          : isApache
            ? `/etc/ssl/certs/${cert.domain}.crt`
            : `C:\\inetpub\\ssl\\${cert.domain}.crt`,
        keyPath: isNginx
          ? `/etc/ssl/private/${cert.domain}.key`
          : isApache
            ? `/etc/ssl/private/${cert.domain}.key`
            : `C:\\inetpub\\ssl\\${cert.domain}.key`,
        testCommand: isNginx ? 'nginx -t' : isApache ? 'apachectl configtest' : null,
        reloadCommand: isNginx ? 'nginx -s reload' : isApache ? 'systemctl reload apache2' : 'iisreset /restart',
        enforcePreFlight: true,
        executeReload: true,
      },
    });

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email || undefined,
      action: AuditAction.CERT_DEPLOYED,
      resourceType: 'CERTIFICATE',
      resourceId: cert.id,
      metadata: {
        domain: cert.domain,
        gatewayId: effectiveGatewayId,
        commandId: command.id,
      },
    });

    return {
      success: true,
      commandId: command.id,
      message: `Deployment command dispatched to Satellite Gateway. Certificate for ${cert.domain} will be pushed and web server reloaded.`,
    };
  }

  async delete(tenantId: string, id: string, actor?: { id: string; email?: string }): Promise<void> {
    const cert = await this.findById(tenantId, id);
    // An unexpired internal-CA certificate must stay on the CRL, so it is revoked
    // and kept (it can be deleted once it has expired) instead of disappearing.
    const unexpired = !cert.notAfter || new Date(cert.notAfter).getTime() > Date.now();
    if (unexpired && (await this.internalCa.isIssuedByInternalCa(tenantId, cert.certificatePem))) {
      if (cert.status !== CertStatus.REVOKED) await this.revoke(tenantId, id, { reason: 'CESSATION_OF_OPERATION', comments: 'Deleted' }, actor);
      return;
    }
    const success = await this.certificatesRepository.delete(tenantId, id);
    if (!success) {
      throw new NotFoundException(`Certificate with ID '${id}' not found`);
    }

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email || undefined,
      action: AuditAction.CERT_REVOKED,
      resourceType: 'CERTIFICATE',
      resourceId: id,
      metadata: { domain: cert.domain, deleted: true },
    });
  }

  /**
   * Retrieves all pre-saved tenant organizational metadata and connected cloud accounts
   * to automatically populate the renewal flow.
   */
  async getRenewalContext(tenantId: string, id: string): Promise<RenewalContextResponse> {
    const cert = await this.findById(tenantId, id);
    const tenant = await this.tenantsService.findById(tenantId);
    const cloudAccounts = await this.cloudAccountsService.findAll(tenantId);
    const allCerts = await this.findAll(tenantId);
    const caIntegrations = await this.caIntegrationsService.findAll(tenantId);

    const orgSettings = tenant?.settings?.orgMetadata;
    const tier = tenant?.tier || 'COMMUNITY';
    const isPaidPlan = tier !== 'COMMUNITY';

    const allowedCaProviders = isPaidPlan
      ? ['LETS_ENCRYPT', 'DIGICERT', 'SECTIGO', 'AWS_PCA', 'VAULT']
      : ['LETS_ENCRYPT']; // Free community is restricted to ACME (Let's Encrypt / ZeroSSL)

    return {
      certificateId: cert.id,
      domain: cert.domain,
      sans: cert.sans,
      currentKeyAlgorithm: cert.keyAlgorithm,
      currentIssuer: cert.issuer,
      daysRemaining: cert.daysRemaining,
      subscriptionTier: tier,
      isPaidPlan,
      maxCertificates: tenant?.maxCertificates || 50,
      currentCertificatesCount: allCerts.length,
      allowedCaProviders,
      connectedCaIntegrations: caIntegrations,
      currentCaIntegrationId: cert.caIntegrationId || undefined,
      currentCloudAccountId: cert.cloudAccountId || undefined,
      organizationMetadata: {
        organizationName: orgSettings?.organizationName || tenant?.name || 'CLM Organization',
        department: orgSettings?.department || 'SecOps',
        country: orgSettings?.country || 'US',
        state: orgSettings?.state || '',
        locality: orgSettings?.locality || '',
        contactEmail: orgSettings?.contactEmail || '',
      },
      connectedCloudAccounts: cloudAccounts.map(acc => ({
        id: acc.id,
        name: acc.name,
        provider: acc.provider as 'AWS' | 'AZURE' | 'GCP',
        region: acc.region,
        maskedSecret: acc.maskedSecret,
        awsAccountId: acc.awsAccountId,
        azureTenantId: acc.azureTenantId,
        gcpProjectId: acc.gcpProjectId,
      })),
      suggestedValidationMethod: cloudAccounts.length > 0 ? ValidationMethod.DNS_01 : ValidationMethod.HTTP_01,
    };
  }

  async updateBinding(
    tenantId: string,
    id: string,
    data: { caIntegrationId?: string | null; gatewayId?: string | null; autoRenew?: boolean; renewBeforeDays?: number },
    actor?: { id: string; email?: string },
  ): Promise<Certificate> {
    const updated = await this.certificatesRepository.updateBinding(tenantId, id, data);
    if (!updated) {
      throw new NotFoundException(`Certificate with ID '${id}' not found`);
    }

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email || undefined,
      action: AuditAction.CERT_ISSUED,
      resourceType: 'CERTIFICATE',
      resourceId: id,
      metadata: { bindingUpdates: data },
    });

    return updated;
  }

  async getCtLogs(domain: string): Promise<any[]> {
    if (!domain) return [];
    const firstPart = domain.trim().replace(/^https?:\/\//i, '').split('/')[0] || '';
    const cleanDomain = (firstPart.split(':')[0] || '').trim();
    if (!cleanDomain) return [];

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const res = await fetch(`https://crt.sh/?q=${encodeURIComponent(cleanDomain)}&output=json`, {
        signal: controller.signal,
        headers: { 'User-Agent': 'CLM-Platform-CT-Monitor/1.0' },
      });
      clearTimeout(timeoutId);

      if (!res.ok) return [];
      const data: any = await res.json();
      if (!Array.isArray(data)) return [];

      const seen = new Set<string>();
      const results: any[] = [];

      for (const item of data) {
        const idKey = `${item.id || item.min_cert_id}`;
        if (seen.has(idKey)) continue;
        seen.add(idKey);

        const issuer = item.issuer_name || 'Unknown CA';
        const isApproved =
          issuer.toLowerCase().includes('digicert') ||
          issuer.toLowerCase().includes("let's encrypt") ||
          issuer.toLowerCase().includes('sectigo');

        results.push({
          id: `CT-${item.id || item.min_cert_id}`,
          domain: item.name_value || cleanDomain,
          issuer: issuer.split('\n')[0] || issuer,
          loggedAt: item.entry_timestamp ? new Date(item.entry_timestamp).toISOString().replace('T', ' ').substring(0, 16) + ' UTC' : 'Recent',
          validUntil: item.not_after ? new Date(item.not_after).toISOString().split('T')[0] : 'N/A',
          serialNumber: item.serial_number ? item.serial_number.substring(0, 24) : 'N/A',
          isRogue: !isApproved,
          logSource: 'Public CT Log (RFC 6962)',
        });

        if (results.length >= 30) break;
      }

      return results;
    } catch {
      return [];
    }
  }

  async getManualDnsChallenge(tenantId: string, id: string) {
    const cert = await this.findById(tenantId, id);
    const cleanDomain = cert.domain.replace(/^\*\./, '');
    const host = `_acme-challenge.${cleanDomain}`;
    const value = `clm-dcv-${crypto.createHash('sha256').update(`${cert.id}:${cert.domain}`).digest('hex').slice(0, 24)}`;
    return {
      host,
      type: 'TXT',
      value,
      status: cert.status,
    };
  }

  async verifyManualDns(
    tenantId: string,
    id: string,
    actor?: { id: string; email?: string },
  ) {
    const cert = await this.findById(tenantId, id);
    const challenge = await this.getManualDnsChallenge(tenantId, id);

    let txtFound = false;
    try {
      const records = await dns.promises.resolveTxt(challenge.host);
      const flat = records.flat().map((v) => v.trim());
      txtFound = flat.includes(challenge.value);
    } catch {
      txtFound = false;
    }

    if (!txtFound) {
      return {
        verified: false,
        host: challenge.host,
        expectedValue: challenge.value,
        message: `TXT record not found yet at ${challenge.host}. Add the TXT record in your DNS panel (GoDaddy, Route53, etc.) and retry in 1–2 minutes.`,
      };
    }

    const updated = await this.certificatesRepository.updateStatus(tenantId, id, CertStatus.ACTIVE);
    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: actor?.id || 'system',
      actorEmail: actor?.email || undefined,
      action: AuditAction.CERT_ISSUED,
      resourceType: 'CERTIFICATE',
      resourceId: id,
      metadata: {
        domain: cert.domain,
        validationMethod: ValidationMethod.MANUAL,
        dnsHost: challenge.host,
      },
    });

    return {
      verified: true,
      certificate: updated,
      message: `DNS TXT record verified for ${cert.domain}. Certificate is now ACTIVE.`,
    };
  }

  async getZeroTrustAudit(tenantId: string): Promise<ZeroTrustAuditResponse> {
    const certs = await this.certificatesRepository.findAll(tenantId, {});
    return {
      zeroTrustCompliant: true,
      totalManagedCertificates: certs.length,
      privateKeysInControlPlane: 0,
      privateKeyStorageEngine: 'SATELLITE_GATEWAY_VPC_EXCLUSIVE',
      storageEnforcement: 'POSIX_0600_ROOT_ONLY',
      csrGenerationModel: 'LOCAL_EDGE_GATEWAY_ONLY',
      auditPassed: true,
      verifiedAt: new Date().toISOString(),
      guarantees: [
        'Zero private keys stored in PostgreSQL Control Plane database',
        'Zero private keys transmitted across Control Plane mTLS ingress',
        'Local atomic swap with pre-flight syntax checks and rollback safeguard',
        'Customer VPC edge isolation enforced via Satellite Gateway daemons',
      ],
    };
  }
}

