/** How far CertFlow goes with a certificate. */
export type CoverageLevel = 'WATCH' | 'HAND_OVER' | 'AUTOMATIC';

/** What a person still has to do before the certificate can renew. */
export type CoverageAttention = 'NEEDS_APPROVAL' | 'NEEDS_SETUP' | 'RENEWAL_FAILED';

export type CoverageTarget = 'SUBSTATION' | 'CLOUD' | 'EXTERNAL' | 'ACME_CLIENT' | 'NONE';

/** Worked out by the backend; see modules/certificates/coverage.ts. */
export interface CertificateCoverage {
  level: CoverageLevel;
  attention: CoverageAttention | null;
  target: CoverageTarget;
}

export const COVERAGE_LEVEL_LABELS: Record<CoverageLevel, string> = {
  WATCH: 'Watch',
  HAND_OVER: 'Renew and hand over',
  AUTOMATIC: 'Fully automatic',
};

export const COVERAGE_ATTENTION_LABELS: Record<CoverageAttention, string> = {
  NEEDS_APPROVAL: 'Needs approval',
  NEEDS_SETUP: 'Needs setup',
  RENEWAL_FAILED: 'Renewal failed',
};

export const COVERAGE_TARGET_LABELS: Record<CoverageTarget, string> = {
  SUBSTATION: 'Substation',
  CLOUD: 'Cloud account',
  EXTERNAL: 'External website',
  ACME_CLIENT: 'ACME client',
  NONE: 'Not installed by CertFlow',
};

/** DONE = in place; TODO = the certificate cannot renew or install without it; PERSON = works, but someone has a part to do. */
export type ChecklistState = 'DONE' | 'TODO' | 'PERSON';

export interface ChecklistItem {
  id: string;
  label: string;
  detail?: string;
  state: ChecklistState;
}

/** "What you need first" for one certificate or one request being filled in. No items = nothing to set up. */
export interface CoverageChecklist {
  /** Null for a revoked certificate. */
  level: CoverageLevel | null;
  items: ChecklistItem[];
}

/** Where a requested or imported certificate goes. NONE = CertFlow only keeps it; the owner installs it. */
export type RequestTarget = 'SUBSTATION' | 'CLOUD' | 'NONE';

/** A CA for the request form, and which targets it can serve. */
export interface RequestIssuer {
  /** 'INTERNAL' or a CA integration id */
  id: string;
  name: string;
  targets: RequestTarget[];
}

export interface ChecklistRequest {
  mode: 'NEW' | 'IMPORT';
  names: string[];
  issuer?: string;
  /** Default SUBSTATION. */
  target?: RequestTarget;
  /** NONE only: the owner's CSR is filled in. */
  hasCsr?: boolean;
  applyMode: 'AUTO' | 'MANUAL' | 'SCHEDULED';
  placements: { label: string; gatewayId?: string; profile?: string }[];
}
