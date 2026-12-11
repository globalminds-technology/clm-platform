import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Shield,
  Cloud,
  Radio,
  Search,
  Server,
} from 'lucide-react';
import {
  CertStatus,
  CertificateTrackingMode,
  type Certificate,
} from '@clm/shared-types';
import {
  StatusBadge,
  AnimatedPillTabs,
  prefersReducedMotion,
  usePresence,
  DURATION,
  EASE_IN,
  EASE_OUT,
} from '@clm/ui';

interface CertificateTableProps {
  certs: Certificate[];
  selectedCertId: string;
  onSelectCert: (cert: Certificate) => void;
  statusFilter: 'ALL' | 'ACTIVE' | 'EXPIRING' | 'CRITICAL';
  setStatusFilter: (filter: 'ALL' | 'ACTIVE' | 'EXPIRING' | 'CRITICAL') => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
}

interface DisplayItem {
  cert: Certificate;
  isExiting: boolean;
}

const STAGGER_MS = 25;
const EXIT_MS = DURATION.fast;

/* -------------------------------------------------------------------------- */
/*  Row                                                                       */
/*  A dedicated component so `usePresence` is called once per row instance   */
/*  (never inside `.map()`). This gives every row a real enter/exit lifecycle. */
/* -------------------------------------------------------------------------- */

interface CertificateRowProps {
  cert: Certificate;
  isExiting: boolean;
  isSelected: boolean;
  index: number;
  onSelect: (cert: Certificate) => void;
}

const CertificateRow: React.FC<CertificateRowProps> = ({
  cert,
  isExiting,
  isSelected,
  index,
  onSelect,
}) => {
  const reduced = prefersReducedMotion();
  const { mounted, visible } = usePresence(!isExiting, EXIT_MS);

  if (!mounted) return null;

  const isCritical = cert.status === CertStatus.EXPIRED || cert.daysRemaining <= 7;
  const isExpiring = cert.status === CertStatus.EXPIRING_SOON;
  const delay = visible && !reduced ? Math.min(index * STAGGER_MS, 250) : 0;

  return (
    <div
      onClick={() => onSelect(cert)}
      className={`p-3.5 rounded-2xl cursor-pointer flex items-center justify-between border ${isSelected
          ? 'bg-blue-50/50 border-blue-200 shadow-xs ring-1 ring-blue-500/20'
          : 'bg-white border-slate-100 hover:border-slate-200 hover:bg-slate-50/60'
        }`}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateY(0) scale(1)' : 'translateY(-6px) scale(0.97)',
        transition: reduced
          ? 'none'
          : `opacity ${EXIT_MS}ms ${visible ? EASE_OUT : EASE_IN}, transform ${EXIT_MS}ms ${visible ? EASE_OUT : EASE_IN}`,
        transitionDelay: `${delay}ms`,
        pointerEvents: visible ? 'auto' : 'none',
        willChange: 'opacity, transform',
      }}
    >
      <div className="flex items-center gap-3 min-w-0 pr-2">
        <label
          className="-m-2 flex shrink-0 cursor-pointer items-center justify-center p-2"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onSelect(cert)}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Select ${cert.domain}`}
            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
          />
        </label>
        <div className="min-w-0">
          <div className="font-bold text-xs text-[#0F172A] truncate">
            {cert.domain}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 gap-y-1 text-[11px] text-slate-400 mt-0.5">
            {cert.trackingMode === CertificateTrackingMode.MONITORED ? (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                <Radio className="h-2.5 w-2.5" /> Monitored
              </span>
            ) : cert.issuer.includes('Amazon') || cert.issuer.includes('AWS') ? (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                <Cloud className="h-2.5 w-2.5" /> AWS Cloud
              </span>
            ) : (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                <Shield className="h-2.5 w-2.5" /> Managed
              </span>
            )}
            {(cert.gatewayId || cert.trackingMode === CertificateTrackingMode.MANAGED_GATEWAY) && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-cyan-50 text-cyan-700 border border-cyan-200 shrink-0">
                <Server className="h-2.5 w-2.5" /> Gateway
              </span>
            )}
            <span className="w-full min-w-0 truncate sm:w-auto sm:flex-1">
              {cert.issuer === cert.domain ? 'Self-Signed' : cert.issuer}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <span className="text-[11px] font-semibold text-slate-500">
          {cert.daysRemaining > 0 ? `${cert.daysRemaining}d` : 'Expired'}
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
};

/* -------------------------------------------------------------------------- */
/*  Table                                                                     */
/* -------------------------------------------------------------------------- */

export const CertificateTable: React.FC<CertificateTableProps> = ({
  certs,
  selectedCertId,
  onSelectCert,
  statusFilter,
  setStatusFilter,
  searchTerm,
  setSearchTerm,
}) => {
  const activeCount = certs.filter(
    (c) => c.status === CertStatus.ACTIVE && c.daysRemaining > 30
  ).length;
  const expiringCount = certs.filter(
    (c) =>
      c.status !== CertStatus.REVOKED &&
      (c.status === CertStatus.EXPIRING_SOON || (c.daysRemaining <= 30 && c.daysRemaining > 7))
  ).length;
  const criticalCount = certs.filter(
    (c) =>
      c.status !== CertStatus.REVOKED &&
      (c.status === CertStatus.EXPIRED || c.daysRemaining <= 7)
  ).length;

  const filterOptions = [
    { value: 'ALL' as const, label: `All (${certs.length})` },
    { value: 'ACTIVE' as const, label: `Active (${activeCount})` },
    { value: 'EXPIRING' as const, label: `Expiring (${expiringCount})` },
    { value: 'CRITICAL' as const, label: `Critical (${criticalCount})` },
  ];

  // Compute which certs match current filters
  const matchingCerts = useMemo(() => certs.filter((cert) => {
    const matchesSearch =
      cert.domain.toLowerCase().includes(searchTerm.toLowerCase()) ||
      cert.issuer.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      statusFilter === 'ALL'
        ? true
        : statusFilter === 'ACTIVE'
          ? cert.status === CertStatus.ACTIVE && cert.daysRemaining > 30
          : statusFilter === 'EXPIRING'
            ? cert.status !== CertStatus.REVOKED &&
              (cert.status === CertStatus.EXPIRING_SOON || (cert.daysRemaining <= 30 && cert.daysRemaining > 7))
            : cert.status !== CertStatus.REVOKED &&
              (cert.status === CertStatus.EXPIRED || cert.daysRemaining <= 7);

    return matchesSearch && matchesStatus;
  }), [certs, searchTerm, statusFilter]);

  // Rows that no longer match stay mounted (isExiting) long enough to animate
  // out, then get dropped. Re-matching a row before it unmounts reverses the
  // animation because its `usePresence` sees `open` flip back to true.
  const [displayedItems, setDisplayedItems] = useState<DisplayItem[]>(() =>
    matchingCerts.map((cert) => ({ cert, isExiting: false }))
  );
  const cleanupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const matchingIds = new Set(matchingCerts.map((c) => c.id));

    setDisplayedItems((prev) => {
      const next: DisplayItem[] = matchingCerts.map((cert) => ({ cert, isExiting: false }));
      prev.forEach((item) => {
        if (!matchingIds.has(item.cert.id)) {
          next.push({ cert: item.cert, isExiting: true });
        }
      });
      return next;
    });

    if (cleanupTimer.current) clearTimeout(cleanupTimer.current);
    cleanupTimer.current = setTimeout(() => {
      setDisplayedItems((prev) => prev.filter((d) => !d.isExiting));
    }, EXIT_MS);

    return () => {
      if (cleanupTimer.current) clearTimeout(cleanupTimer.current);
    };
  }, [matchingCerts]);

  const visibleCount = displayedItems.filter((d) => !d.isExiting).length;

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

      {/* Sub-header Filter Bar */}
      <div className="flex items-center justify-between text-xs text-slate-500 font-semibold px-1">
        <span>Certificate Domain</span>
        <span>Days Left</span>
      </div>

      {/* Certificates List - Animated */}
      <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
        {displayedItems.length === 0 ? (
          <div className="text-center py-12 text-slate-400 text-xs">
            No certificates match your query.
          </div>
        ) : (
          displayedItems.map((item, idx) => (
            <CertificateRow
              key={item.cert.id}
              cert={item.cert}
              isExiting={item.isExiting}
              isSelected={item.cert.id === selectedCertId}
              index={idx}
              onSelect={onSelectCert}
            />
          ))
        )}
      </div>

      {/* Footer Count */}
      <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-[11px] text-slate-500">
        <span>
          Showing {visibleCount} of {certs.length} certificates
        </span>
        <span className="text-slate-400">Inventory</span>
      </div>
    </div>
  );
};
