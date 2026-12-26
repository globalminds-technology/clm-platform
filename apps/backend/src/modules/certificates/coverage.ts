import { CertificateTrackingMode, CertStatus, type CertificateCoverage, type CoverageTarget } from '@clm/shared-types';

/**
 * Extra columns for a query on `certificates` (SELECT or RETURNING): where the
 * certificate is placed, and the request its next renewal would copy. An issued
 * request wins; an open one only counts while nothing has been issued yet.
 */
export const COVERAGE_COLUMNS = `
  (SELECT json_build_object('profiles', json_agg(p.profile), 'missingGateway', bool_or(p.gateway_id IS NULL))
     FROM certificate_placements p WHERE p.certificate_id = certificates.id) AS coverage_placements,
  (SELECT json_build_object('issuer', r.issuer, 'applyMode', r.apply_mode, 'costCents', r.estimated_cost_cents,
                            'autoApprove', (SELECT pr.auto_approve_renewals FROM products pr WHERE pr.id = certificates.product_id))
     FROM certificate_requests r
    WHERE r.certificate_id = certificates.id AND r.request_type <> 'IMPORT'
      AND r.status IN ('ISSUED', 'PENDING_ASSIGNMENT', 'PENDING_APPROVAL', 'APPROVED', 'ISSUING')
    ORDER BY (r.status = 'ISSUED') DESC, r.created_at DESC LIMIT 1) AS coverage_request,
  EXISTS (SELECT 1 FROM certificate_requests r WHERE r.certificate_id = certificates.id AND r.request_type <> 'IMPORT') AS made_by_request,
  COALESCE((SELECT ca.provider FROM ca_integrations ca WHERE ca.id = certificates.ca_integration_id),
           (SELECT ca.provider FROM ca_integrations ca WHERE ca.is_default AND ca.tenant_id = certificates.tenant_id LIMIT 1)) AS coverage_ca_provider`;

/** CAs that charge for each certificate: CertFlow never orders from them without a person. */
export const PAID_CA_PROVIDERS = ['DIGICERT', 'SECTIGO'];

/** These only put the certificate on the server; a person points the service at it. */
export const HAND_OVER_PROFILES = ['FILE', 'WINDOWS_STORE'];

export interface CoverageFacts {
  status: string;
  trackingMode: string;
  autoRenew: boolean;
  gatewayId?: string | null;
  placements?: { profiles: string[] | null; missingGateway: boolean | null } | null;
  /** The owner gave a CSR and keeps the key: renewals repeat it and the owner installs the result. */
  hasRenewalCsr?: boolean;
  caProvider?: string | null;
  request?: { applyMode: string; costCents: number | null; autoApprove: boolean | null } | null;
}

const needsApproval = (r: { costCents: number | null; autoApprove: boolean | null }) => r.costCents !== 0 || r.autoApprove !== true;

/** What CertFlow really does with this certificate, following the lifecycle scheduler's own rules. */
export function certificateCoverage(f: CoverageFacts): CertificateCoverage | null {
  if (f.status === CertStatus.REVOKED) return null;
  const profiles = f.placements?.profiles ?? [];
  const target: CoverageTarget =
    f.trackingMode === CertificateTrackingMode.MONITORED ? 'EXTERNAL'
    : f.trackingMode === CertificateTrackingMode.ACME_CLIENT ? 'ACME_CLIENT'
    : profiles.length || f.gatewayId ? 'SUBSTATION'
    : f.trackingMode === CertificateTrackingMode.MANAGED_CLOUD ? 'CLOUD'
    : 'NONE';

  // The client asks for a new certificate and installs it; auto_renew stays off for these.
  if (target === 'ACME_CLIENT') return { level: 'AUTOMATIC', attention: null, target };
  if (target === 'EXTERNAL' || !f.autoRenew) return { level: 'WATCH', attention: null, target };

  if (!profiles.length && f.hasRenewalCsr) {
    // Made by a request: renewals repeat that request. Otherwise CertFlow asks the CA directly.
    const paid = f.request ? needsApproval(f.request) : PAID_CA_PROVIDERS.includes(f.caProvider ?? '');
    return { level: 'HAND_OVER', attention: f.status === CertStatus.RENEWAL_FAILED ? 'RENEWAL_FAILED' : paid ? 'NEEDS_APPROVAL' : null, target };
  }
  // Otherwise renewal works only through the request workflow, onto a substation that still exists.
  if (!profiles.length || f.placements?.missingGateway || !f.request) return { level: 'WATCH', attention: 'NEEDS_SETUP', target };

  const handOver = f.request.applyMode === 'MANUAL' || profiles.some(p => HAND_OVER_PROFILES.includes(p));
  const approval = needsApproval(f.request);
  return {
    level: handOver ? 'HAND_OVER' : 'AUTOMATIC',
    // The scheduler stops retrying a failed renewal until someone acts.
    attention: f.status === CertStatus.RENEWAL_FAILED ? 'RENEWAL_FAILED' : approval ? 'NEEDS_APPROVAL' : null,
    target,
  };
}
