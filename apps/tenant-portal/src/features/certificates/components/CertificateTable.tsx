import React from 'react';
import { Search } from 'lucide-react';
import {
  CertStatus,
  COVERAGE_ATTENTION_LABELS,
  COVERAGE_LEVEL_LABELS,
  COVERAGE_TARGET_LABELS,
  type Certificate,
} from '@clm/shared-types';
import { StatusBadge, AnimatedPillTabs, prefersReducedMotion } from '@clm/ui';
import { CoverageBadge } from './CoverageBadge';
import { matchesCoverageFilters, NO_COVERAGE_FILTERS, type CoverageFilters } from '../coverageFilters';

interface CertificateTableProps {
  certs: Certificate[];
  selectedCertId: string;
  onSelectCert: (cert: Certificate) => void;
  statusFilter: 'ALL' | 'ACTIVE' | 'EXPIRING' | 'CRITICAL';
  setStatusFilter: (filter: 'ALL' | 'ACTIVE' | 'EXPIRING' | 'CRITICAL') => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  coverageFilters: CoverageFilters;
  setCoverageFilters: (filters: CoverageFilters) => void;
}

export const CertificateTable: React.FC<CertificateTableProps> = ({
  certs,
  selectedCertId,
  onSelectCert,
  statusFilter,
  setStatusFilter,
  searchTerm,
  setSearchTerm,
  coverageFilters,
  setCoverageFilters,
}) => {
  const activeCount = certs.filter(
    (c) => c.status === CertStatus.ACTIVE && (c.daysRemaining ?? Infinity) > 30
  ).length;
  const expiringCount = certs.filter(
      (c) =>
c.status !== CertStatus.REVOKED &&
  (c.status === CertStatus.EXPIRING_SOON || ((c.daysRemaining ?? Infinity) <= 30 && (c.daysRemaining ?? Infinity) > 7))
  ).length;
const criticalCount = certs.filter(
    (c) =>
c.status !== CertStatus.REVOKED &&
  (c.status === CertStatus.EXPIRED || (c.daysRemaining ?? Infinity) <= 7)
  ).length;

const filterOptions = [
  { value: 'ALL' as const, label: `All (${certs.length})` },
  { value: 'ACTIVE' as const, label: `Active (${activeCount})` },
  { value: 'EXPIRING' as const, label: `Expiring (${expiringCount})` },
  { value: 'CRITICAL' as const, label: `Critical (${criticalCount})` },
];

const filteredCerts = certs.filter((cert) => {
  const matchesSearch =
    cert.domain.toLowerCase().includes(searchTerm.toLowerCase()) ||
    cert.issuer.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (cert.sans || []).some((n) => n.toLowerCase().includes(searchTerm.toLowerCase()));

  const matchesStatus =
    statusFilter === 'ALL'
      ? true
      : statusFilter === 'ACTIVE'
        ? cert.status === CertStatus.ACTIVE && (cert.daysRemaining ?? Infinity) > 30
        : statusFilter === 'EXPIRING'
        ? cert.status !== CertStatus.REVOKED &&
  (cert.status === CertStatus.EXPIRING_SOON || ((cert.daysRemaining ?? Infinity) <= 30 && (cert.daysRemaining ?? Infinity) > 7))
  : cert.status !== CertStatus.REVOKED &&
  (cert.status === CertStatus.EXPIRED || (cert.daysRemaining ?? Infinity) <= 7);

return matchesSearch && matchesStatus && matchesCoverageFilters(cert, coverageFilters);
  });

const isFiltered = searchTerm !== '' || statusFilter !== 'ALL' || Object.values(coverageFilters).some((v) => v !== 'ALL');
const clearFilters = () => {
  setSearchTerm('');
  setStatusFilter('ALL');
  setCoverageFilters(NO_COVERAGE_FILTERS);
};
const selectClass =
  'w-full min-w-0 px-2.5 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:border-blue-600 cursor-pointer';

// Stagger delay for list items
const staggerDelay = 30;

return (
  <div className="bg-white rounded-[28px] soft-card p-5 space-y-4">
    {/* Animated Pill Filter Tabs */}
    <AnimatedPillTabs
      options={filterOptions}
      value={statusFilter}
      onChange={setStatusFilter}
      ariaLabel="Certificate status filter"
    />

    {/* Search Input Bar */}
    <div className="relative">
      <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="text"
        placeholder="Search by domain, issuer, or SAN..."
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        className="w-full pl-9 pr-3.5 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-600 transition-colors"
      />
    </div>

    {/* Coverage filters */}
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      <select
        aria-label="Coverage level"
        className={selectClass}
        value={coverageFilters.level}
        onChange={(e) => setCoverageFilters({ ...coverageFilters, level: e.target.value as CoverageFilters['level'] })}
      >
        <option value="ALL">All levels</option>
        {Object.entries(COVERAGE_LEVEL_LABELS).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>
      <select
        aria-label="Action needed"
        className={selectClass}
        value={coverageFilters.attention}
        onChange={(e) => setCoverageFilters({ ...coverageFilters, attention: e.target.value as CoverageFilters['attention'] })}
      >
        <option value="ALL">Any action</option>
        {Object.entries(COVERAGE_ATTENTION_LABELS).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
        <option value="NONE">No action needed</option>
      </select>
      <select
        aria-label="Installed on"
        className={selectClass}
        value={coverageFilters.target}
        onChange={(e) => setCoverageFilters({ ...coverageFilters, target: e.target.value as CoverageFilters['target'] })}
      >
        <option value="ALL">All locations</option>
        {Object.entries(COVERAGE_TARGET_LABELS).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>
    </div>

    {/* Sub-header Filter Bar */}
    <div className="flex items-center justify-between text-xs text-slate-500 font-semibold px-1">
      <span>Certificate Domain</span>
      <span>Days Left</span>
    </div>

    {/* Certificates List - Animated */}
    <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
      {filteredCerts.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-xs">
          No certificates match your query.
        </div>
      ) : (
        filteredCerts.map((cert, idx) => {
          const isSelected = cert.id === selectedCertId;
          const isCritical = cert.status === CertStatus.EXPIRED || (cert.daysRemaining ?? Infinity) <= 7;
          const isExpiring = cert.status === CertStatus.EXPIRING_SOON;
          const reduced = prefersReducedMotion();

          return (
            <div
              key={cert.id}
              onClick={() => onSelectCert(cert)}
              className={`p-3.5 rounded-2xl cursor-pointer flex items-center justify-between border animate-in fade-in-0 slide-in-from-bottom-2 duration-150 ease-out ${isSelected
                  ? 'bg-blue-50/50 border-blue-200 shadow-xs ring-1 ring-blue-500/20'
                  : 'bg-white border-slate-100 hover:border-slate-200 hover:bg-slate-50/60'
                }`}
              style={{
                animationDelay: reduced ? '0ms' : `${idx * staggerDelay}ms`,
              }}
            >
              <div className="flex items-center gap-3 min-w-0 pr-2">
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => onSelectCert(cert)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
                <div className="min-w-0">
                  <div className="font-bold text-xs text-[#0F172A] truncate">
                    {cert.domain}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate mt-0.5">
                    <CoverageBadge coverage={cert.coverage} />
                    <span className="truncate">
                      {cert.issuer === cert.domain ? 'Self-Signed' : cert.issuer}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500">
                  {cert.daysRemaining === null ? 'Pending' : cert.daysRemaining > 0 ? `${cert.daysRemaining}d` : 'Expired'}
                </span>
                {isCritical ? (
                  <StatusBadge variant="critical" label="Critical" />
                ) : isExpiring ? (
                  <StatusBadge variant="warning" label="Expiring" />
                ) : (
                  <StatusBadge variant="healthy" label="Healthy" />
                )}
              </div>
            </div>
          );
        })
      )}
    </div>

    {/* Footer Count */}
    <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-[11px] text-slate-500">
      <span>
        Showing {filteredCerts.length} of {certs.length} certificates
      </span>
      {isFiltered ? (
        <button type="button" onClick={clearFilters} className="font-bold text-blue-600 hover:text-blue-700 cursor-pointer">
          Clear filters
        </button>
      ) : (
        <span className="text-slate-400">Inventory</span>
      )}
    </div>
  </div>
);
};
