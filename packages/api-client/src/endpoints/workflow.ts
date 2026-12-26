import { type HttpClient } from '../http';
import type {
  CertificateRequestDetail,
  CertificateRequestSummary,
  ChecklistRequest,
  CoverageChecklist,
  DomainEntry,
  ImportCertificateRequest,
  Product,
  RequestIssuer,
  SubmitCertificateRequest,
  UpsertProductRequest,
} from '@clm/shared-types';

/** Products, domain entries, certificate requests, approvals and placements (Phase 3). */
export class WorkflowEndpoint {
  constructor(private http: HttpClient) {}

  listProducts(): Promise<Product[]> {
    return this.http.get<Product[]>('products');
  }
  createProduct(data: UpsertProductRequest): Promise<Product> {
    return this.http.post<Product>('products', data);
  }
  updateProduct(id: string, data: Partial<UpsertProductRequest>): Promise<Product> {
    return this.http.patch<Product>(`products/${id}`, data);
  }
  deleteProduct(id: string): Promise<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>(`products/${id}`);
  }

  listDomainEntries(status?: 'ASSIGNED' | 'UNASSIGNED'): Promise<DomainEntry[]> {
    return this.http.get<DomainEntry[]>('domain-entries', status ? { status } : undefined);
  }
  assignDomainEntry(id: string, productId: string): Promise<{ success: boolean }> {
    return this.http.post(`domain-entries/${id}/assign`, { productId });
  }

  listRequests(params: { status?: string; inbox?: boolean; awaitingApply?: boolean } = {}): Promise<CertificateRequestSummary[]> {
    const q: Record<string, string> = {};
    if (params.status) q.status = params.status;
    if (params.inbox) q.inbox = 'true';
    if (params.awaitingApply) q.awaitingApply = 'true';
    return this.http.get<CertificateRequestSummary[]>('certificate-requests', q);
  }
  getRequest(id: string): Promise<CertificateRequestDetail> {
    return this.http.get<CertificateRequestDetail>(`certificate-requests/${id}`);
  }
  /** What an existing certificate still needs before it can renew. */
  certificateChecklist(certificateId: string): Promise<CoverageChecklist> {
    return this.http.get<CoverageChecklist>(`certificate-requests/checklist/${certificateId}`);
  }
  /** What a request being filled in still needs. */
  requestChecklist(data: ChecklistRequest): Promise<CoverageChecklist> {
    return this.http.post<CoverageChecklist>('certificate-requests/checklist', data);
  }
  submitRequest(data: SubmitCertificateRequest): Promise<CertificateRequestDetail> {
    return this.http.post<CertificateRequestDetail>('certificate-requests', data);
  }
  importCertificate(data: ImportCertificateRequest): Promise<CertificateRequestDetail> {
    return this.http.post<CertificateRequestDetail>('certificate-requests/import', data);
  }
  approve(id: string, comment?: string): Promise<CertificateRequestDetail> {
    return this.http.post<CertificateRequestDetail>(`certificate-requests/${id}/approve`, { comment });
  }
  bulkApprove(ids: string[], comment?: string): Promise<{ approved: string[]; failed: { id: string; reason: string }[] }> {
    return this.http.post<{ approved: string[]; failed: { id: string; reason: string }[] }>('certificate-requests/bulk-approve', { ids, comment });
  }
  reject(id: string, comment: string): Promise<CertificateRequestDetail> {
    return this.http.post<CertificateRequestDetail>(`certificate-requests/${id}/reject`, { comment });
  }
  cancel(id: string): Promise<CertificateRequestDetail> {
    return this.http.post<CertificateRequestDetail>(`certificate-requests/${id}/cancel`, {});
  }
  assignProduct(id: string, productId: string): Promise<CertificateRequestDetail> {
    return this.http.post<CertificateRequestDetail>(`certificate-requests/${id}/assign-product`, { productId });
  }
  applyPlacement(requestId: string, placementId: string): Promise<CertificateRequestDetail> {
    return this.http.post<CertificateRequestDetail>(`certificate-requests/${requestId}/placements/${placementId}/apply`, {});
  }
  requestIssuers(): Promise<RequestIssuer[]> {
    return this.http.get<RequestIssuer[]>('certificate-requests/issuers');
  }
  renewNow(certificateId: string): Promise<CertificateRequestDetail> {
    return this.http.post<CertificateRequestDetail>(`certificate-requests/renewals/${certificateId}`, {});
  }
}
