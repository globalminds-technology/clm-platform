import { type HttpClient } from '../http';

export interface DomainInspectResult {
  domain: string;
  inspectedAt: string;
  tls: {
    reachable: boolean;
    hasCertificate: boolean;
    subjectCN?: string;
    issuer?: string;
    sans: string[];
    notBefore?: string;
    notAfter?: string;
    daysRemaining?: number;
    fingerprintSha256?: string;
    serialNumber?: string;
    authorized?: boolean;
    error?: string;
  };
  whois: {
    available: boolean;
    domainName?: string;
    registrar?: string;
    status: string[];
    createdDate?: string;
    updatedDate?: string;
    expiryDate?: string;
    nameservers: string[];
    source?: string;
    error?: string;
  };
}

export class DomainsEndpoint {
  constructor(private http: HttpClient) {}

  inspect(domain: string): Promise<DomainInspectResult> {
    return this.http.get<DomainInspectResult>('domains/inspect', { domain });
  }

  listVerified(): Promise<any[]> {
    return this.http.get<any[]>('domains/verified');
  }

  startVerification(
    domain: string,
    method: 'DNS_TXT' | 'HTTP_01' = 'DNS_TXT',
  ): Promise<any> {
    return this.http.post<any>('domains/verify/start', { domain, method });
  }

  checkVerification(domain: string): Promise<{
    verified: boolean;
    domain: string;
    status: string;
    importedCert?: boolean;
    message?: string;
  }> {
    return this.http.post('domains/verify/check', { domain });
  }
}
