import { type HttpClient } from '../http';
import type {
  AcmeEabKey,
  CertificateLocation,
  CloudInventoryResult,
  CreateAcmeEabKeyRequest,
  CreateDnsProviderRequest,
  CreatedAcmeEabKey,
  DnsProviderAccount,
  DnsRecordView,
  IssuerBalance,
  IssuerOrderView,
} from '@clm/shared-types';

/** DNS automation, issuer orders and wallet, cloud locations, ACME keys (Phase 4). */
export class IssuanceEndpoint {
  constructor(private http: HttpClient) {}

  listDnsProviders(): Promise<DnsProviderAccount[]> {
    return this.http.get<DnsProviderAccount[]>('dns-providers');
  }
  dnsProviderFields(): Promise<Record<string, string[]>> {
    return this.http.get<Record<string, string[]>>('dns-providers/fields');
  }
  createDnsProvider(data: CreateDnsProviderRequest): Promise<DnsProviderAccount> {
    return this.http.post<DnsProviderAccount>('dns-providers', data);
  }
  testDnsProvider(id: string): Promise<{ ok: boolean; zones?: string[]; error?: string }> {
    return this.http.post(`dns-providers/${id}/test`, {});
  }
  deleteDnsProvider(id: string): Promise<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>(`dns-providers/${id}`);
  }
  listDnsRecords(referenceId?: string): Promise<DnsRecordView[]> {
    return this.http.get<DnsRecordView[]>('dns-records', referenceId ? { referenceId } : undefined);
  }
  verifyDnsRecord(id: string): Promise<{ verified: boolean }> {
    return this.http.post(`dns-records/${id}/verify`, {});
  }

  listIssuerOrders(certificateId?: string): Promise<IssuerOrderView[]> {
    return this.http.get<IssuerOrderView[]>('issuer-orders', certificateId ? { certificateId } : undefined);
  }
  issuerBalance(caIntegrationId: string): Promise<IssuerBalance> {
    return this.http.get<IssuerBalance>(`ca-integrations/${caIntegrationId}/balance`);
  }

  listLocations(certificateId?: string): Promise<CertificateLocation[]> {
    return this.http.get<CertificateLocation[]>('certificate-locations', certificateId ? { certificateId } : undefined);
  }
  syncCloudInventory(cloudAccountId: string): Promise<CloudInventoryResult> {
    return this.http.post<CloudInventoryResult>(`cloud-accounts/${cloudAccountId}/inventory`, {});
  }

  listAcmeKeys(): Promise<AcmeEabKey[]> {
    return this.http.get<AcmeEabKey[]>('acme-keys');
  }
  createAcmeKey(data: CreateAcmeEabKeyRequest): Promise<CreatedAcmeEabKey> {
    return this.http.post<CreatedAcmeEabKey>('acme-keys', data);
  }
  revokeAcmeKey(id: string): Promise<void> {
    return this.http.delete<void>(`acme-keys/${id}`);
  }
}
