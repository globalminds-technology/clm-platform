import type { Certificate, CoverageAttention, CoverageLevel, CoverageTarget } from '@clm/shared-types';

export interface CoverageFilters {
  level: 'ALL' | CoverageLevel;
  attention: 'ALL' | 'NONE' | CoverageAttention;
  target: 'ALL' | CoverageTarget;
}

export const NO_COVERAGE_FILTERS: CoverageFilters = { level: 'ALL', attention: 'ALL', target: 'ALL' };

/** Revoked certificates have no coverage, so any coverage filter hides them. */
export function matchesCoverageFilters({ coverage }: Certificate, f: CoverageFilters): boolean {
  return (
    (f.level === 'ALL' || coverage?.level === f.level) &&
    (f.attention === 'ALL' || (!!coverage && (coverage.attention ?? 'NONE') === f.attention)) &&
    (f.target === 'ALL' || coverage?.target === f.target)
  );
}
