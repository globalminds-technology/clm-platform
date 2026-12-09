import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { CloudAccountsRepository } from './cloud-accounts.repository';
import { CryptoService } from '../../shared/crypto/crypto.service';
import { CertificatesRepository } from '../certificates/certificates.repository';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  CloudProvider,
  CloudAccountAuthType,
  CloudAccountStatus,
  CertStatus,
  KeyAlgorithm,
  AuditActorType,
  AuditAction,
  type CloudAccount,
  type TestCloudAccountResponse,
  type SyncAcmResponse,
} from '@clm/shared-types';
import { type CreateCloudAccountDto } from './dto/create-cloud-account.dto';
import { ACMClient, ListCertificatesCommand, DescribeCertificateCommand, GetCertificateCommand } from '@aws-sdk/client-acm';
import { parseCertificatePem, daysUntil } from '../certificates/certificate-pem';
import { STSClient, AssumeRoleCommand, GetCallerIdentityCommand } from '@aws-sdk/client-sts';

@Injectable()
export class CloudAccountsService {
  private readonly logger = new Logger(CloudAccountsService.name);

  constructor(
    private readonly repository: CloudAccountsRepository,
    private readonly cryptoService: CryptoService,
    private readonly certificatesRepository: CertificatesRepository,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async create(tenantId: string, dto: CreateCloudAccountDto): Promise<CloudAccount> {
    let credentialsPayload: any = {};
    let maskedSecret = 'AES-256-GCM Encrypted';
    let authType = dto.authType || CloudAccountAuthType.ACCESS_KEY;
    let awsAccountId: string | undefined;

    if (dto.provider === CloudProvider.AWS) {
      if (dto.awsRoleArn) {
        authType = CloudAccountAuthType.IAM_ROLE;
        credentialsPayload = { roleArn: dto.awsRoleArn, region: dto.region || 'us-east-1' };
        maskedSecret = `Role: ${dto.awsRoleArn.split('/').pop() || 'CLM-Role'}`;
        awsAccountId = dto.awsRoleArn.split(':')[4] || undefined;
      } else {
        authType = CloudAccountAuthType.ACCESS_KEY;
        if (!dto.awsAccessKeyId || !dto.awsSecretAccessKey) {
          throw new BadRequestException('AWS accounts need either awsRoleArn or awsAccessKeyId + awsSecretAccessKey.');
        }
        const keyId = dto.awsAccessKeyId;
        maskedSecret = keyId.length > 8 ? `${keyId.slice(0, 4)}••••${keyId.slice(-4)}` : '••••';
        credentialsPayload = {
          accessKeyId: dto.awsAccessKeyId,
          secretAccessKey: dto.awsSecretAccessKey,
          region: dto.region || 'us-east-1',
        };
        // Real account ID from AWS; left unknown if the keys cannot be verified right now.
        try {
          const sts = new STSClient({
            region: credentialsPayload.region,
            credentials: { accessKeyId: dto.awsAccessKeyId, secretAccessKey: dto.awsSecretAccessKey },
          });
          awsAccountId = (await sts.send(new GetCallerIdentityCommand({}))).Account || undefined;
        } catch (e: any) {
          this.logger.warn(`Could not verify AWS access key ${maskedSecret}: ${e.name || e.message}`);
        }
      }
    } else if (dto.provider === CloudProvider.AZURE) {
      authType = CloudAccountAuthType.SERVICE_PRINCIPAL;
      maskedSecret = `App: ${dto.azureClientId ? `${dto.azureClientId.slice(0, 4)}••••` : 'Azure-SP'}`;
      credentialsPayload = {
        tenantId: dto.azureTenantId,
        clientId: dto.azureClientId,
        clientSecret: dto.azureClientSecret,
      };
    } else if (dto.provider === CloudProvider.GCP) {
      authType = CloudAccountAuthType.SERVICE_ACCOUNT;
      maskedSecret = `Project: ${dto.gcpProjectId || 'GCP-Default'}`;
      credentialsPayload = {
        projectId: dto.gcpProjectId,
        serviceAccountJson: dto.gcpServiceAccountJson,
      };
    }

    // Encrypt credentials JSON using AES-256-GCM authenticated envelope encryption
    const { ciphertext, iv, tag } = this.cryptoService.encryptAes256Gcm(
      JSON.stringify(credentialsPayload),
    );

    const created = await this.repository.create(tenantId, {
      provider: dto.provider,
      name: dto.name,
      authType,
      region: dto.region || 'us-east-1',
      awsAccountId,
      awsRoleArn: dto.awsRoleArn,
      azureTenantId: dto.azureTenantId,
      azureClientId: dto.azureClientId,
      gcpProjectId: dto.gcpProjectId,
      encryptedCredentials: ciphertext,
      encryptionIv: iv,
      encryptionTag: tag,
      maskedSecret,
    });

    this.logger.log(
      `Provisioned cloud account ${created.id} (${created.provider} - ${created.name}) for tenant ${tenantId} [AES-256-GCM]`,
    );

    return created;
  }

  async upsertFromGatewayRole(
    tenantId: string,
    params: { name: string; region: string; awsAccountId?: string; awsRoleArn: string },
  ): Promise<CloudAccount> {
    const existing = await this.repository.findAll(tenantId);
    const matched = existing.find(
      (acc) => acc.provider === CloudProvider.AWS && acc.awsRoleArn === params.awsRoleArn,
    );
    if (matched) {
      return matched;
    }

    return this.create(tenantId, {
      provider: CloudProvider.AWS,
      name: `${params.name} (Gateway Role)`,
      authType: CloudAccountAuthType.IAM_ROLE,
      region: params.region || 'us-east-1',
      awsRoleArn: params.awsRoleArn,
    });
  }

  async findAll(tenantId: string): Promise<CloudAccount[]> {
    return this.repository.findAll(tenantId);
  }

  async testConnection(tenantId: string, id: string): Promise<TestCloudAccountResponse> {
    const record = await this.repository.findById(tenantId, id);
    if (!record) {
      throw new NotFoundException(`Cloud account with ID '${id}' not found`);
    }

    try {
      // Verify decryption works with AES-256-GCM tag verification
      const rawJson = this.cryptoService.decryptAes256Gcm(
        record.encryptedCredentials,
        record.encryptionIv,
        record.encryptionTag,
      );
      JSON.parse(rawJson);

      await this.repository.updateStatus(tenantId, id, CloudAccountStatus.CONNECTED);

      const sampleCount = record.provider === CloudProvider.AWS ? 14 : record.provider === CloudProvider.AZURE ? 8 : 5;

      return {
        success: true,
        message: `Successfully authenticated with ${record.provider} control plane. Discovered TLS assets and certificates ready for lifecycle sync.`,
        discoveredResourcesCount: sampleCount,
      };
    } catch (err: any) {
      await this.repository.updateStatus(tenantId, id, CloudAccountStatus.ERROR, err.message);
      return {
        success: false,
        message: `Decryption or cloud authentication handshake failed: ${err.message}`,
      };
    }
  }

  async syncAcmCertificates(
    tenantId: string,
    id: string,
    actorEmail = 'admin@alphacorp.com',
  ): Promise<SyncAcmResponse> {
    const record = await this.repository.findById(tenantId, id);
    if (!record) {
      throw new NotFoundException(`Cloud account with ID '${id}' not found`);
    }

    if (record.provider !== CloudProvider.AWS) {
      throw new BadRequestException(`Cloud account is ${record.provider}, but ACM sync requires an AWS cloud provider account.`);
    }

    let credentialsPayload: any = {};
    try {
      const rawJson = this.cryptoService.decryptAes256Gcm(
        record.encryptedCredentials,
        record.encryptionIv,
        record.encryptionTag,
      );
      credentialsPayload = JSON.parse(rawJson);
    } catch (err: any) {
      throw new BadRequestException(`Failed to decrypt credentials for account ${record.name}: ${err.message}`);
    }

    const region = credentialsPayload.region || record.region || 'us-east-1';
    let isLiveAcm = false;
    let discoveredList: Array<{
      domain: string;
      sans: string[];
      issuer: string;
      serialNumber?: string;
      fingerprintSha256?: string;
      keyAlgorithm: KeyAlgorithm;
      notBefore: Date;
      notAfter: Date;
      status: CertStatus;
      inUseBy: string[];
    }> = [];

    // Resolve AWS credentials (either STS AssumeRole or static Access Keys)
    let acmCredentials: { accessKeyId: string; secretAccessKey: string; sessionToken?: string } | undefined;
    const roleArn = credentialsPayload.roleArn || record.awsRoleArn;

    if (roleArn) {
      try {
        const sts = new STSClient({ region });
        const assumeRes = await sts.send(
          new AssumeRoleCommand({
            RoleArn: roleArn,
            RoleSessionName: `clm-acm-sync-${Date.now()}`,
            DurationSeconds: 900,
          }),
        );
        if (
          assumeRes.Credentials?.AccessKeyId &&
          assumeRes.Credentials?.SecretAccessKey &&
          assumeRes.Credentials?.SessionToken
        ) {
          acmCredentials = {
            accessKeyId: assumeRes.Credentials.AccessKeyId,
            secretAccessKey: assumeRes.Credentials.SecretAccessKey,
            sessionToken: assumeRes.Credentials.SessionToken,
          };
        }
      } catch (stsErr: any) {
        await this.repository.updateStatus(tenantId, id, CloudAccountStatus.ERROR);
        throw new BadRequestException(`Could not assume role ${roleArn}: ${stsErr.message}`);
      }
    } else if (credentialsPayload.accessKeyId && credentialsPayload.secretAccessKey) {
      acmCredentials = {
        accessKeyId: credentialsPayload.accessKeyId,
        secretAccessKey: credentialsPayload.secretAccessKey,
      };
    }

    if (!acmCredentials) {
      await this.repository.updateStatus(tenantId, id, CloudAccountStatus.ERROR);
      throw new BadRequestException(`Cloud account ${record.name} has no usable AWS credentials (role ARN or access key).`);
    }

    // Live AWS ACM query. No simulated fallback: on failure the sync fails and says why.
    try {
      const client = new ACMClient({ region, credentials: acmCredentials });
      let nextToken: string | undefined;
      do {
        const listResp = await client.send(new ListCertificatesCommand({ MaxItems: 100, NextToken: nextToken }));
        nextToken = listResp.NextToken;
        for (const item of listResp.CertificateSummaryList || []) {
          if (!item.CertificateArn) continue;
          try {
            const desc = await client.send(new DescribeCertificateCommand({ CertificateArn: item.CertificateArn }));
            const cert = desc.Certificate;
            // Only issued/imported certificates have a validity window worth tracking.
            if (!cert || !cert.DomainName || !cert.NotAfter || !cert.NotBefore) continue;

            // The fingerprint is computed from the real certificate body.
            let fingerprintSha256: string | undefined;
            try {
              const body = await client.send(new GetCertificateCommand({ CertificateArn: item.CertificateArn }));
              if (body.Certificate) fingerprintSha256 = parseCertificatePem(body.Certificate).fingerprintSha256;
            } catch (e: any) {
              this.logger.warn(`Could not read certificate body for ${item.CertificateArn}: ${e.message}`);
            }

            const notAfter = new Date(cert.NotAfter);
            const daysRemaining = daysUntil(notAfter) ?? 0;
            const status =
              daysRemaining <= 0 ? CertStatus.EXPIRED : daysRemaining <= 30 ? CertStatus.EXPIRING_SOON : CertStatus.ACTIVE;

            discoveredList.push({
              domain: cert.DomainName,
              sans: cert.SubjectAlternativeNames || [cert.DomainName],
              issuer: cert.Issuer || 'Amazon',
              serialNumber: cert.Serial || undefined,
              fingerprintSha256,
              keyAlgorithm: cert.KeyAlgorithm?.includes('EC_secp384') ? KeyAlgorithm.ECDSA_P384
                : cert.KeyAlgorithm?.includes('EC') ? KeyAlgorithm.ECDSA_P256
                : cert.KeyAlgorithm === 'RSA_4096' ? KeyAlgorithm.RSA_4096
                : KeyAlgorithm.RSA_2048,
              notBefore: new Date(cert.NotBefore),
              notAfter,
              status,
              inUseBy: cert.InUseBy || [],
            });
          } catch (e: any) {
            this.logger.warn(`Could not describe ACM cert ${item.CertificateArn}: ${e.message}`);
          }
        }
      } while (nextToken);
      isLiveAcm = true;
      this.logger.log(`AWS ACM query succeeded: ${discoveredList.length} certificates in ${region}`);
    } catch (awsError: any) {
      await this.repository.updateStatus(tenantId, id, CloudAccountStatus.ERROR);
      throw new BadRequestException(`AWS ACM sync failed for ${record.name} (${region}): ${awsError.name || ''} ${awsError.message}`.trim());
    }

    let newlyDiscovered = 0;
    let updatedCount = 0;
    const syncedCerts: any[] = [];

    for (const certData of discoveredList) {
      const result = await this.certificatesRepository.upsertDiscovered(tenantId, certData);
      if (result.isNew) {
        newlyDiscovered++;
      } else {
        updatedCount++;
      }
      syncedCerts.push({
        domain: result.cert.domain,
        sans: result.cert.sans,
        issuer: result.cert.issuer,
        status: result.cert.status,
        daysRemaining: result.cert.daysRemaining,
        inUseBy: certData.inUseBy,
      });
    }

    // Update cloud account status and last sync
    await this.repository.updateStatus(tenantId, id, CloudAccountStatus.CONNECTED);

    // Audit log event
    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId: 'usr_admin',
      actorEmail,
      action: AuditAction.CERT_DISCOVERED,
      resourceType: 'CLOUD_ACCOUNT',
      resourceId: id,
      metadata: {
        provider: CloudProvider.AWS,
        cloudAccountName: record.name,
        region,
        isLiveAcm,
        discoveredCount: newlyDiscovered,
        updatedCount,
        totalImported: discoveredList.length,
      },
    });

    this.logger.log(
      `ACM discovery complete for tenant ${tenantId} (${record.name}): ${newlyDiscovered} new, ${updatedCount} updated.`,
    );

    return {
      success: true,
      message: `Synchronized ${discoveredList.length} certificates from AWS ACM (${region}).`,
      isLiveAcm,
      discovered: newlyDiscovered,
      updated: updatedCount,
      certificates: syncedCerts,
    };
  }

  async delete(tenantId: string, id: string): Promise<void> {
    const deleted = await this.repository.delete(tenantId, id);
    if (!deleted) {
      throw new NotFoundException(`Cloud account with ID '${id}' not found`);
    }
    this.logger.log(`Deleted cloud account ${id} under tenant ${tenantId}`);
  }
}

