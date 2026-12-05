import React, { useState, useEffect, useMemo } from 'react';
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
import { StatusBadge, AnimatedPillTabs, prefersReducedMotion, usePresence, DURATION } from '@clm/ui';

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

  // Track displayed items with exit animations
  const [displayedItems, setDisplayedItems] = useState<DisplayItem[]>(() =>
    matchingCerts.map(cert => ({ cert, isExiting: false }))
  );

  useEffect(() => {
    const matchingIds = new Set(matchingCerts.map(c => c.id));
    const currentIds = new Set(displayedItems.map(d => d.cert.id));

    // Items to remove (in current but not in matching)
    const toRemove = displayedItems.filter(d => !matchingIds.has(d.cert.id));
    // Items to add (in matching but not in current)
    const toAdd = matchingCerts.filter(c => !currentIds.has(c.id));

    if (toRemove.length === 0 && toAdd.length === 0) return;

    // Start exit animations for items being removed
    if (toRemove.length > 0) {
      setDisplayedItems(prev => prev.map(d =>
        matchingIds.has(d.cert.id) ? d : { ...d, isExiting: true }
      ));

      // Actually remove after animation
      setTimeout(() => {
        setDisplayedItems(prev => prev.filter(d => matchingIds.has(d.cert.id)));
      }, 150);
    }

    // Add new items (they'll enter with CSS animation)
    if (toAdd.length > 0) {
      setTimeout(() => {
        setDisplayedItems(prev => [
          ...prev.filter(d => matchingIds.has(d.cert.id)),
          ...toAdd.map(cert => ({ cert, isExiting: false }))
        ]);
      }, 0);
    }
  }, [matchingCerts]);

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

      {/* Sub-header Filter Bar */}
      <div className="flex items-center justify-between text-xs text-slate-500 font-semibold px-1">
        <span>Certificate Domain</span>
        <span>Days Left</span>
      </div>

<<<<<<< HEAD
      {/* Certificates List - Animated */}
      <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
        {displayedItems.length === 0 ? (
          <div className="text-center py-12 text-slate-400 text-xs">
            No certificates match your query.
          </div>
        ) : (
          displayedItems.map((item, idx) => {
            const { cert, isExiting } = item;
            const isSelected = cert.id === selectedCertId;
            const isCritical = cert.status === CertStatus.EXPIRED || cert.daysRemaining <= 7;
            const isExpiring = cert.status === CertStatus.EXPIRING_SOON;
            const reduced = prefersReducedMotion();

            const { mounted, visible } = usePresence(!isExiting, DURATION.fast);

            if (!mounted) return null;

            return (
              <div
                key={cert.id}
                onClick={() => onSelectCert(cert)}
                className={`p-3.5 rounded-2xl cursor-pointer flex items-center justify-between border ${isSelected
                    ? 'bg-blue-50/50 border-blue-200 shadow-xs ring-1 ring-blue-500/20'
                    : 'bg-white border-slate-100 hover:border-slate-200 hover:bg-slate-50/60'
                  }`}
                style={{
                  opacity: visible ? 1 : 0,
                  transform: visible ? 'translateY(0)' : 'translateY(-8px) scale(0.95)',
                  transition: reduced || isExiting
                    ? 'none'
                    : `opacity 150ms ease-out, transform 150ms ease-out`,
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
                      <span className="truncate">{cert.issuer}</span>
                    </div>
=======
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
                    <span className="truncate">
                      {cert.issuer === cert.domain ? 'Self-Signed' : cert.issuer}
                    </span>
>>>>>>> main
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
          })
        )}
      </div>

      {/* Footer Count */}
      <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-[11px] text-slate-500">
        <span>
          Showing {displayedItems.filter(d => !d.isExiting).length} of {certs.length} certificates
        </span>
        <span className="text-slate-400">Inventory</span>
      </div>
    </div>
  );
};