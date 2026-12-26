import React from 'react';
import { Eye, PackageCheck, RefreshCw } from 'lucide-react';
import {
  COVERAGE_ATTENTION_LABELS,
  COVERAGE_LEVEL_LABELS,
  type Certificate,
  type CertificateCoverage,
  type CoverageLevel,
} from '@clm/shared-types';

const LEVEL_STYLE: Record<CoverageLevel, { icon: typeof Eye; className: string }> = {
  WATCH: { icon: Eye, className: 'bg-slate-100 text-slate-700 border-slate-200' },
  HAND_OVER: { icon: PackageCheck, className: 'bg-blue-50 text-blue-700 border-blue-200' },
  AUTOMATIC: { icon: RefreshCw, className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

const pill = 'inline-flex items-center gap-1 rounded font-bold border shrink-0 whitespace-nowrap';

/** The coverage level, plus an amber tag when a person has to act. */
export const CoverageBadge: React.FC<{ coverage?: CertificateCoverage | null; size?: 'sm' | 'md' }> = ({ coverage, size = 'sm' }) => {
  if (!coverage) return null;
  const { icon: Icon, className } = LEVEL_STYLE[coverage.level];
  const dims = size === 'sm' ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-1 text-[11px]';
  return (
    <>
      <span className={`${pill} ${dims} ${className}`} data-testid="coverage-level">
        <Icon className={size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3'} aria-hidden="true" /> {COVERAGE_LEVEL_LABELS[coverage.level]}
      </span>
      {coverage.attention && (
        <span className={`${pill} ${dims} bg-amber-50 text-amber-800 border-amber-200`} data-testid="coverage-attention">
          {COVERAGE_ATTENTION_LABELS[coverage.attention]}
        </span>
      )}
    </>
  );
};

/** One line on what CertFlow does with this certificate. */
export function coverageSummary({ level, attention, target }: CertificateCoverage): string {
  if (attention === 'NEEDS_SETUP') return 'Auto-renew is on, but CertFlow has no working way to renew this certificate yet.';
  if (attention === 'RENEWAL_FAILED') return 'The last renewal failed and CertFlow has stopped trying. Someone needs to look at it.';
  if (target === 'ACME_CLIENT') return 'Your ACME client renews this certificate through CertFlow and installs it.';
  if (level === 'WATCH') return 'CertFlow only tracks this certificate and warns you before it expires. You renew it yourself.';
  const renews = attention === 'NEEDS_APPROVAL' ? 'After a person approves, CertFlow renews this certificate' : 'CertFlow renews this certificate';
  return level === 'HAND_OVER'
    ? `${renews}. A person finishes the installation.`
    : `${renews} and installs it on the server.`;
}

export function renewalSummary(cert: Certificate): string {
  const c = cert.coverage;
  if (!c) return 'None';
  if (c.attention === 'NEEDS_SETUP') return 'Will not work until set up';
  if (c.attention === 'RENEWAL_FAILED') return 'Stopped after a failure';
  if (c.target === 'ACME_CLIENT') return 'By the ACME client';
  if (c.level === 'WATCH') return 'Not by CertFlow';
  return `${c.attention === 'NEEDS_APPROVAL' ? 'After approval' : 'Automatic'}, ${cert.renewBeforeDays ?? 30}d before expiry`;
}
