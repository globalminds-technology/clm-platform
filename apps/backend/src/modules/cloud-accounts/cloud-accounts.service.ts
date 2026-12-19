import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { CloudAccountsRepository } from './cloud-accounts.repository';
import { CloudInventoryService } from '../issuance/cloud/cloud-inventory.service';
import { CryptoService } from '../../shared/crypto/crypto.service';
import { CertificatesRepository } from '../certificates/certificates.repository';
import {
  CloudProvider,
  CloudAccountAuthType,
  CloudAccountStatus,
  type CloudAccount,
  type TestCloudAccountResponse,
  type SyncAcmResponse,
} from '@clm/shared-types';
import { type CreateCloudAccountDto } from './dto/create-cloud-account.dto';
import { keyVaultUri, verifyCloudCredentials } from './verify-cloud-credentials';

@Injectable()
export class CloudAccountsService {
  private readonly logger = new Logger(CloudAccountsService.name);

  constructor(
    private readonly repository: CloudAccountsRepository,
    private readonly cryptoService: CryptoService,
    private readonly certificatesRepository: CertificatesRepository,
    private readonly inventory: CloudInventoryService,
  ) {}

  async create(tenantId: string, dto: CreateCloudAccountDto, { verify = true } = {}): Promise<CloudAccount> {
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
      }
    } else if (dto.provider === CloudProvider.AZURE) {
      if (!dto.azureTenantId || !dto.azureClientId || !dto.azureClientSecret) {
        throw new BadRequestException('Azure accounts need tenant ID, client ID and client secret.');
      }
      authType = CloudAccountAuthType.SERVICE_PRINCIPAL;
      maskedSecret = `App: ${dto.azureClientId ? `${dto.azureClientId.slice(0, 4)}••••` : 'Azure-SP'}`;
      credentialsPayload = {
        tenantId: dto.azureTenantId,
        clientId: dto.azureClientId,
        clientSecret: dto.azureClientSecret,
      };
    } else if (dto.provider === CloudProvider.GCP) {
      if (!dto.gcpServiceAccountJson) {
        throw new BadRequestException('GCP accounts need a service account key (JSON).');
      }
      authType = CloudAccountAuthType.SERVICE_ACCOUNT;
      maskedSecret = `Project: ${dto.gcpProjectId || 'GCP-Default'}`;
      credentialsPayload = {
        projectId: dto.gcpProjectId,
        serviceAccountJson: dto.gcpServiceAccountJson,
      };
    } else if (dto.provider === CloudProvider.OCI) {
      if (!dto.ociTenancyOcid || !dto.ociUserOcid || !dto.ociFingerprint || !dto.ociPrivateKey || !dto.region) {
        throw new BadRequestException('OCI accounts need tenancy OCID, user OCID, API key fingerprint, private key and region.');
      }
      authType = CloudAccountAuthType.ACCESS_KEY;
      maskedSecret = `OCI: ••••${dto.ociFingerprint.slice(-5)}`;
      credentialsPayload = {
        tenancyOcid: dto.ociTenancyOcid, userOcid: dto.ociUserOcid, fingerprint: dto.ociFingerprint, privateKey: dto.ociPrivateKey,
        region: dto.region, compartmentOcid: dto.ociCompartmentOcid || dto.ociTenancyOcid,
      };
    } else if (dto.provider === CloudProvider.CLOUDFLARE) {
      if (!dto.cloudflareApiToken) throw new BadRequestException('Cloudflare accounts need an API token.');
      maskedSecret = `Token: ••••${dto.cloudflareApiToken.slice(-4)}`;
      credentialsPayload = { cloudflareApiToken: dto.cloudflareApiToken, cloudflareZoneId: dto.cloudflareZoneId };
    }
    if (dto.regions?.length) credentialsPayload.regions = dto.regions;
    if (dto.vaultUris?.length) {
      try {
        credentialsPayload.vaultUris = dto.vaultUris.map(keyVaultUri);
      } catch (e: any) {
        throw new BadRequestException(e.message);
      }
    }

    // Nothing is saved unless the provider accepts the login.
    if (verify) {
      try {
        const checked = await verifyCloudCredentials(dto.provider, credentialsPayload);
        awsAccountId = checked.awsAccountId || awsAccountId;
      } catch (e: any) {
        this.logger.warn(`Cloud login check failed (${dto.provider} ${maskedSecret}): ${e.name || ''} ${e.message}`);
        throw new BadRequestException(`Could not sign in to ${dto.provider}: ${e.message}`);
      }
    }

    // Encrypt credentials JSON using AES-256-GCM authenticated envelope encryption
    const { ciphertext, iv, tag } = this.cryptoService.encryptAes256Gcm(
      JSON.stringify(credentialsPayload),
    );

    const created = await this.repository.create(tenantId, {
      provider: dto.provider,
      name: dto.name,
      authType,
      // Only AWS and Oracle accounts are tied to a region.
      region: dto.provider === CloudProvider.AWS ? dto.region || 'us-east-1' : dto.provider === CloudProvider.OCI ? dto.region : undefined,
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

    // The role is assumed by the gateway's own machine, which this server may not be allowed to do.
    return this.create(tenantId, {
      provider: CloudProvider.AWS,
      name: `${params.name} (Gateway Role)`,
      authType: CloudAccountAuthType.IAM_ROLE,
      region: params.region || 'us-east-1',
      awsRoleArn: params.awsRoleArn,
    }, { verify: false });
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
      const payload = JSON.parse(
        this.cryptoService.decryptAes256Gcm(record.encryptedCredentials, record.encryptionIv, record.encryptionTag),
      );
      await verifyCloudCredentials(record.provider, payload);
      await this.repository.updateStatus(tenantId, id, CloudAccountStatus.CONNECTED);
      return { success: true, message: `Signed in to ${record.provider} successfully.` };
    } catch (err: any) {
      await this.repository.updateStatus(tenantId, id, CloudAccountStatus.ERROR, err.message);
      return { success: false, message: `Could not sign in to ${record.provider}: ${err.message}` };
    }
  }

  /** Cloud certificate inventory (all providers); one certificate per fingerprint, one location per resource. */
  async syncAcmCertificates(tenantId: string, id: string, actorEmail = 'system'): Promise<SyncAcmResponse> {
    const record = await this.repository.findById(tenantId, id);
    if (!record) throw new NotFoundException(`Cloud account with ID '${id}' not found`);
    const r = await this.inventory.syncAccount(tenantId, id, actorEmail);
    const locs = (await this.inventory.locations(tenantId)).filter(l => l.cloudAccountId === id);
    const certs = await Promise.all(
      [...new Set(locs.map(l => l.certificateId))].map(cid => this.certificatesRepository.findById(tenantId, cid).catch(() => null)),
    );
    return {
      success: r.errors.length === 0,
      message: `Synchronized ${r.scanned} certificate location(s) from ${record.provider}${r.errors.length ? ` with ${r.errors.length} error(s): ${r.errors.slice(0, 3).join('; ')}` : ''}.`,
      isLiveAcm: true,
      discovered: r.newCertificates,
      updated: r.scanned - r.newCertificates,
      certificates: certs.filter(Boolean).map((c: any) => ({
        domain: c.domain, sans: c.sans, issuer: c.issuer, status: c.status, daysRemaining: c.daysRemaining,
        inUseBy: locs.filter(l => l.certificateId === c.id).map(l => `${l.provider}:${l.accountRef ?? ''}/${l.region ?? ''}`),
      })),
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

