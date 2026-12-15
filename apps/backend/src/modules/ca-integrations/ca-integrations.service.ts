import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { CaIntegrationsRepository } from './ca-integrations.repository';
import { CryptoService } from '../../shared/crypto/crypto.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  CaProvider,
  AuditActorType,
  AuditAction,
  type CaIntegration,
} from '@clm/shared-types';
import { type CreateCaIntegrationDto } from './dto/create-ca-integration.dto';
import { ISSUER_CREDENTIAL_FIELDS } from '@clm/shared-types';
import { createIssuerDriver } from '../issuance/issuers/issuer-drivers';

const ISSUER_DRIVER_PROVIDERS: string[] = ['NAMECHEAP', 'GODADDY', 'GLOBALSIGN', 'AWS_ACM', 'GCP_CERTIFICATE_MANAGER', 'AZURE_KEYVAULT', 'OCI_CERTIFICATES'];

@Injectable()
export class CaIntegrationsService {
  private readonly logger = new Logger(CaIntegrationsService.name);

  constructor(
    private readonly repository: CaIntegrationsRepository,
    private readonly cryptoService: CryptoService,
    private readonly auditLogsService: AuditLogsService,
  ) { }

  async create(tenantId: string, dto: CreateCaIntegrationDto, actorId = 'system'): Promise<CaIntegration> {
    let credentialsPayload: any = {};
    let maskedSecret = 'AES-256-GCM Encrypted';

    if (dto.provider === CaProvider.DIGICERT) {
      if (!dto.digicertApiKey) {
        throw new BadRequestException('DigiCert CertCentral requires an API key');
      }
      credentialsPayload = {
        apiKey: dto.digicertApiKey,
        containerId: dto.digicertContainerId || '',
      };
      const key = dto.digicertApiKey;
      maskedSecret = key.length > 8 ? `X-DC-••••${key.slice(-4)}` : 'X-DC-••••';
    } else if (dto.provider === CaProvider.SECTIGO) {
      if (!dto.sectigoUsername || !dto.sectigoPassword) {
        throw new BadRequestException('Sectigo SCM requires a username and password / API token');
      }
      credentialsPayload = {
        username: dto.sectigoUsername,
        password: dto.sectigoPassword,
        customerUri: dto.sectigoCustomerUri || '',
      };
      maskedSecret = `SCM: ${dto.sectigoUsername}`;
    } else if (dto.provider === CaProvider.AWS_PCA) {
      if (!dto.awsPcaArn) {
        throw new BadRequestException('AWS Private CA requires a PCA ARN');
      }
      credentialsPayload = {
        pcaArn: dto.awsPcaArn,
        cloudAccountId: dto.awsCloudAccountId || '',
      };
      const arnParts = dto.awsPcaArn.split('/');
      maskedSecret = `PCA: ${arnParts[arnParts.length - 1] || 'AWS-PCA'}`;
    } else if (dto.provider === CaProvider.VAULT) {
      if (!dto.vaultAddress || !dto.vaultToken) {
        throw new BadRequestException('HashiCorp Vault requires a server address and token');
      }
      credentialsPayload = {
        address: dto.vaultAddress,
        token: dto.vaultToken,
      };
      maskedSecret = `Vault: ${dto.vaultAddress.replace(/^https?:\/\//, '')}`;
    } else if (ISSUER_DRIVER_PROVIDERS.includes(dto.provider)) {
      // Resellers and cloud issuers: provider-specific fields, validated by constructing the driver.
      const fields = ISSUER_CREDENTIAL_FIELDS[dto.provider] || [];
      const given: Record<string, unknown> = {
        apiKey: dto.apiKey, apiSecret: dto.apiSecret, vaultUri: dto.azureVaultUri, cloudAccountId: dto.awsCloudAccountId,
        tenantId: dto.azureTenantId, clientId: dto.azureClientId, clientSecret: dto.azureClientSecret, ...(dto.credentials || {}),
      };
      for (const f of fields) {
        let v = given[f.key];
        if (v === 'true' || v === 'false') v = v === 'true';
        if (v !== undefined && v !== null && v !== '') credentialsPayload[f.key] = v;
      }
      for (const k of ['tenantId', 'clientId', 'clientSecret', 'prices', 'wildcardPriceCents', 'fqdnPriceCents']) {
        if (given[k] !== undefined && given[k] !== '') credentialsPayload[k] = given[k];
      }
      const missing = fields.filter(f => !f.optional && credentialsPayload[f.key] === undefined).map(f => f.label);
      if (missing.length) throw new BadRequestException(`Missing: ${missing.join(', ')}`);
      // With a cloud account, credentials come from that account at order time.
      if (!credentialsPayload.cloudAccountId) {
        try {
          createIssuerDriver(dto.provider, credentialsPayload);
        } catch (e: any) {
          throw new BadRequestException(e.message);
        }
      }
      const shown = String(credentialsPayload.apiKey || credentialsPayload.apiUser || credentialsPayload.vaultUri || credentialsPayload.cloudAccountId || '');
      maskedSecret = `${dto.provider}: ${credentialsPayload.apiKey ? `••••${shown.slice(-4)}` : shown.replace(/^https?:\/\//, '').slice(0, 40)}`;
    } else if (dto.provider === CaProvider.THE_SSL_STORE || dto.provider === CaProvider.EMSIGN) {
      if (!dto.apiKey) throw new BadRequestException(`${dto.provider} requires an API key`);
      const key = dto.apiKey;
      credentialsPayload = {
        apiKey: key,
        apiSecret: dto.apiSecret || '',
      };
      maskedSecret = `${dto.provider}: ••••${key.slice(-4)}`;
    } else if (dto.provider === CaProvider.AZURE_KEYVAULT) {
      credentialsPayload = {
        vaultUri: dto.azureVaultUri || '',
        tenantId: dto.azureTenantId || '',
        clientId: dto.azureClientId || '',
        clientSecret: dto.azureClientSecret || '',
      };
      maskedSecret = `Azure KV: ${dto.azureVaultUri ? dto.azureVaultUri.replace(/^https?:\/\//, '') : 'Vault'}`;
    } else if (dto.provider === CaProvider.MSCA) {
      credentialsPayload = {
        serverUrl: dto.mscaServerUrl || '',
        templateName: dto.mscaTemplateName || '',
        username: dto.sectigoUsername || '',
        password: dto.sectigoPassword || '',
      };
      maskedSecret = `MSCA: ${dto.mscaTemplateName || 'AD CS'}`;
    } else if (dto.provider === CaProvider.KUBERNETES) {
      credentialsPayload = {
        clusterUrl: dto.k8sClusterUrl || '',
        namespace: dto.k8sNamespace || 'cert-manager',
      };
      maskedSecret = `K8s: ${dto.k8sNamespace || 'cert-manager'}`;
    } else if (
      dto.provider === CaProvider.LETS_ENCRYPT ||
      dto.provider === CaProvider.ZEROSSL ||
      dto.provider === CaProvider.BUYPASS ||
      dto.provider === CaProvider.TELIA ||
      dto.provider === CaProvider.CUSTOM_ACME
    ) {
      if (dto.externalAccountBindingId && dto.eabHmacKey) {
        credentialsPayload = {
          eabKeyId: dto.externalAccountBindingId,
          eabHmacKey: dto.eabHmacKey,
          accountEmail: dto.accountEmail || '',
          directoryUrl: dto.acmeDirectoryUrl || '',
        };
        maskedSecret = `${dto.provider} (EAB: ${dto.externalAccountBindingId.slice(0, 4)}••••)`;
      } else {
        credentialsPayload = {
          accountEmail: dto.accountEmail || '',
          directoryUrl: dto.acmeDirectoryUrl || '',
          mode: 'ACME_AUTOMATED',
        };
        maskedSecret = `${dto.provider} (RFC 8555)`;
      }
    }

    // Encrypt credentials JSON using AES-256-GCM envelope encryption
    const { ciphertext, iv, tag } = this.cryptoService.encryptAes256Gcm(
      JSON.stringify(credentialsPayload),
    );

    const created = await this.repository.create(tenantId, {
      provider: dto.provider,
      name: dto.name,
      accountEmail: dto.accountEmail,
      externalAccountBindingId: dto.externalAccountBindingId,
      encryptedCredentials: ciphertext,
      encryptionIv: iv,
      encryptionTag: tag,
      maskedSecret,
      isDefault: dto.isDefault,
    });

    this.logger.log(
      `Provisioned CA integration ${created.id} (${created.provider} - ${created.name}) for tenant ${tenantId} [AES-256-GCM]`,
    );

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId,
      action: AuditAction.CA_INTEGRATION_CREATED,
      resourceType: 'CA_INTEGRATION',
      resourceId: created.id,
      metadata: {
        provider: created.provider,
        name: created.name,
        isDefault: created.isDefault,
      },
    });

    return created;
  }

  async findAll(tenantId: string): Promise<CaIntegration[]> {
    return this.repository.findAll(tenantId);
  }

  async findDefault(tenantId: string): Promise<CaIntegration | null> {
    const item = await this.repository.findDefault(tenantId);
    if (!item) return null;
    const { encryptedCredentials, encryptionIv, encryptionTag, ...sanitized } = item;
    return sanitized;
  }

  async findById(tenantId: string, id: string): Promise<CaIntegration> {
    const item = await this.repository.findById(tenantId, id);
    if (!item) {
      throw new NotFoundException(`CA integration '${id}' not found`);
    }
    // Return sanitized object without raw ciphertext
    const { encryptedCredentials, encryptionIv, encryptionTag, ...sanitized } = item;
    return sanitized;
  }

  async setDefault(tenantId: string, id: string, actorId = 'system'): Promise<CaIntegration> {
    const updated = await this.repository.setDefault(tenantId, id);
    if (!updated) {
      throw new NotFoundException(`CA integration '${id}' not found`);
    }

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId,
      action: AuditAction.CA_INTEGRATION_UPDATED,
      resourceType: 'CA_INTEGRATION',
      resourceId: id,
      metadata: { isDefault: true, name: updated.name },
    });

    return updated;
  }

  async delete(tenantId: string, id: string, actorId = 'system'): Promise<{ success: boolean }> {
    const existing = await this.repository.findById(tenantId, id);
    if (!existing) {
      throw new NotFoundException(`CA integration '${id}' not found`);
    }

    const deleted = await this.repository.delete(tenantId, id);
    if (!deleted) {
      throw new NotFoundException(`CA integration '${id}' could not be deleted`);
    }

    await this.auditLogsService.log(tenantId, {
      actorType: AuditActorType.USER,
      actorId,
      action: AuditAction.CA_INTEGRATION_DELETED,
      resourceType: 'CA_INTEGRATION',
      resourceId: id,
      metadata: { name: existing.name, provider: existing.provider },
    });

    return { success: true };
  }

  /**
   * Internal method used by CaDriverService to decrypt CA credentials for order issuance.
   */
  async getDecryptedCredentials(tenantId: string, id: string): Promise<any> {
    const record = await this.repository.findById(tenantId, id);
    if (!record) {
      throw new NotFoundException(`CA integration '${id}' not found`);
    }
    try {
      const plaintext = this.cryptoService.decryptAes256Gcm(
        record.encryptedCredentials,
        record.encryptionIv,
        record.encryptionTag,
      );
      return JSON.parse(plaintext);
    } catch (err: any) {
      this.logger.error(`Failed to decrypt credentials for CA integration ${id}: ${err.message}`);
      throw new BadRequestException('Failed to decrypt CA integration credentials');
    }
  }
}
