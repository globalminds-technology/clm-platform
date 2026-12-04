import React from 'react';
import { ShieldCheck, AlertTriangle, Sparkles, Cpu, ChevronRight } from 'lucide-react';
import { InfoBubble } from '@clm/ui';
import type { CryptoPostureMetrics } from '../types';

interface ExecutivePostureHeroProps {
  metrics: CryptoPostureMetrics;
  onViewCritical: () => void;
  onNavigateToCerts?: (filter?: 'ALL' | 'ACTIVE' | 'EXPIRING' | 'CRITICAL') => void;
}

export const ExecutivePostureHero: React.FC<ExecutivePostureHeroProps> = ({
  metrics,
  onViewCritical,
  onNavigateToCerts,
}) => {
  const isHealthy = metrics.healthScore >= 80;
  const isWarning = metrics.healthScore >= 60 && metrics.healthScore < 80;

  const scoreColor = isHealthy
    ? 'text-emerald-500 stroke-emerald-500'
    : isWarning
      ? 'text-amber-500 stroke-amber-500'
      : 'text-rose-500 stroke-rose-500';

  const badgeBg = isHealthy
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : isWarning
      ? 'bg-amber-50 text-amber-700 border-amber-200'
      : 'bg-rose-50 text-rose-700 border-rose-200';

  // SVG Gauge calculations
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (metrics.healthScore / 100) * circumference;

  const hasCerts = metrics.totalCertificates > 0;
  const total = metrics.totalCertificates || 1;
  const modernPercent = hasCerts
    ? Math.round(
      ((metrics.algorithmBreakdown.rsa4096 +
        metrics.algorithmBreakdown.ecdsaP256 +
        metrics.algorithmBreakdown.ecdsaP384 +
        metrics.algorithmBreakdown.ed25519) /
        total) *
      100
    )
    : 0;
  const rsaPercent = hasCerts ? Math.max(0, 100 - modernPercent) : 0;

  const goToCerts = (filter: 'ALL' | 'ACTIVE' | 'EXPIRING' | 'CRITICAL' = 'ALL') => {
    if (onNavigateToCerts) {
      onNavigateToCerts(filter);
    } else if (filter === 'CRITICAL') {
      onViewCritical();
    }
  };

  return (
    <div className="bg-white rounded-[24px] soft-card p-5 sm:p-6 border border-slate-100 flex flex-col justify-between space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="text-base font-extrabold text-[#0F172A] tracking-tight">
                Certificate Security Report
              </h3>
              <InfoBubble
                title="Certificate Security Report"
                content="Live health score (0-100) across your certificates, checking upcoming expirations, auto-renewal protection, and encryption strength. Click any row to view matching certificates."
              />
            </div>
            <InfoBubble
              variant="info"
              title="Live Health Check"
              content={`Live health check across your ${metrics.totalCertificates} ${metrics.totalCertificates === 1 ? 'certificate' : 'certificates'}. Evaluates expiration risk, auto-renewal coverage, and encryption strength.`}
              iconClassName="h-3.5 w-3.5 text-slate-400"
              className="ml-1 shrink-0"
            />
          </div>
        </div>
        <span className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider border ${badgeBg}`}>
          Grade {metrics.grade}
        </span>
      </div>

      {/* Main Content Grid: Gauge on Left, Clickable Security Checks on Right */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        {/* Circular Gauge */}
          <button
            type="button"
            onClick={() => goToCerts('ALL')}
            className="md:col-span-5 flex flex-col items-center justify-center p-3 rounded-2xl bg-slate-50/70 hover:bg-blue-50/40 border border-slate-100/80 hover:border-blue-200 transition-all cursor-pointer group"
            title="View all certificates"
          >
            <div className="relative w-32 h-32 flex items-center justify-center">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 130 130">
                <circle
                  cx="65"
                  cy="65"
                  r={radius}
                  className="stroke-slate-200/70"
                  strokeWidth="11"
                  fill="transparent"
                />
                <circle
                  cx="65"
                  cy="65"
                  r={radius}
                  className={scoreColor}
                  strokeWidth="11"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                  fill="transparent"
                  style={{ transition: 'stroke-dashoffset 0.8s ease-in-out' }}
                />
              </svg>
              <div className="absolute flex flex-col items-center justify-center text-center">
                <span className="text-3xl font-black text-[#0F172A] tracking-tight">
                  {metrics.healthScore}
                </span>
                <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                  out of 100
                </span>
              </div>
            </div>
              <span className="text-xs font-bold text-slate-700 mt-2 text-center group-hover:text-blue-700 transition-colors">
                {metrics.healthScore >= 90
                    ? 'All Good — Low Outage Risk'
                    : metrics.healthScore >= 70
                ? 'Needs Attention Soon'
              : 'Urgent Action Needed'}
              </span>
          </button>

          {/* Clickable Security Checks */}
          <div className="md:col-span-7 space-y-2.5">
            {/* Expiring Very Soon */}
            <button
              type="button"
              onClick={() => goToCerts(metrics.criticalCertificates > 0 ? 'CRITICAL' : 'ALL')}
              className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-blue-50/50 border border-slate-100 hover:border-blue-200 text-xs transition-all cursor-pointer text-left group"
            >
              <div className="flex items-center gap-1.5">
                <div className="text-slate-700 font-bold group-hover:text-blue-700 transition-colors">
                  Expiring Very Soon (&lt; 7 Days)
                </div>
                <InfoBubble
                  variant="info"
                  title="Prevents Outages"
                  content="Certificates expiring within 7 days are flagged for immediate renewal to prevent sudden website or API outages."
                  iconClassName="h-3.5 w-3.5 text-slate-400"
                  className="shrink-0"
                />
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {metrics.criticalCertificates > 0 ? (
                  <span className="text-rose-600 font-extrabold flex items-center gap-1">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {metrics.criticalCertificates} At Risk
                  </span>
                ) : (
                  <span className="text-emerald-600 font-extrabold flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5" /> 0 Urgent
                  </span>
                )}
                <ChevronRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-blue-600 transition-colors" />
              </div>
            </button>

            {/* Auto-Renewal Protection */}
            <button
              type="button"
              onClick={() => goToCerts('ALL')}
              className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-blue-50/50 border border-slate-100 hover:border-blue-200 text-xs transition-all cursor-pointer text-left group"
            >
              <div className="flex items-center gap-1.5">
                <div className="text-slate-700 font-bold group-hover:text-blue-700 transition-colors">
                  Auto-Renewal Protection
                </div>
                <InfoBubble
                  variant="info"
                  title="Auto-Renewal Protection"
                  content="Certificates with auto-renewal enabled will be renewed automatically before expiry. Shows percentage of certificates protected."
                  iconClassName="h-3.5 w-3.5 text-slate-400"
                  className="shrink-0"
                />
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-extrabold text-blue-600">{metrics.autoRenewSlaRate}% Protected</span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-blue-600 transition-colors" />
              </div>
            </button>

            {/* Encryption Strength Check */}
            <button
              type="button"
              onClick={() => goToCerts('ALL')}
              className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-blue-50/50 border border-slate-100 hover:border-blue-200 text-xs transition-all cursor-pointer text-left group"
            >
              <div className="flex items-center gap-1.5">
                <div className="text-slate-700 font-bold group-hover:text-blue-700 transition-colors">
                  Encryption Strength Check
                </div>
                <InfoBubble
                  variant="info"
                  title="Encryption Strength"
                  content="Checks for outdated or unsafe keys (RSA < 2048, SHA-1). Flags certificates using weak cryptographic algorithms."
                  iconClassName="h-3.5 w-3.5 text-slate-400"
                  className="shrink-0"
                />
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {metrics.weakKeyCount > 0 ? (
                  <span className="text-rose-600 font-extrabold flex items-center gap-1">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {metrics.weakKeyCount} Weak
                  </span>
                ) : (
                  <span className="font-extrabold text-emerald-600 flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5" /> All Strong
                  </span>
                )}
                <ChevronRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-blue-600 transition-colors" />
              </div>
            </button>
          </div>
        </div>

        {/* Bottom Encryption Type Mix Bar */}
        <div className="pt-3 border-t border-slate-100 space-y-2">
              {hasCerts ? (
                <>
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-purple-600 flex items-center gap-1.5">
                      <Cpu className="h-3.5 w-3.5" /> Modern / Fast (ECC &amp; RSA-4096): {modernPercent}%
                    </span>
                    <span className="text-slate-500 font-semibold">Standard (RSA-2048): {rsaPercent}%</span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden flex">
                    <div
                      className="bg-purple-600 h-full transition-all duration-500 rounded-l-full"
                      style={{ width: `${modernPercent}%` }}
                      title={`Modern / Fast (ECC & RSA-4096): ${modernPercent}%`}
                    />
                    <div
                      className="bg-slate-300 h-full transition-all duration-500 rounded-r-full"
                      style={{ width: `${rsaPercent}%` }}
                      title={`Standard (RSA-2048): ${rsaPercent}%`}
                    />
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-400 font-medium py-1">
                  No certificates registered yet — add or discover certificates to generate your encryption breakdown.
                </div>
              )}
              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                <span>
                  Evaluated across {metrics.totalCertificates}{' '}
                  {metrics.totalCertificates === 1 ? 'certificate' : 'certificates'}
                </span>
                <span className="font-bold text-slate-600">
                  {metrics.nextExpiryDays !== null
                    ? `Next expiry in ${metrics.nextExpiryDays} ${metrics.nextExpiryDays === 1 ? 'day' : 'days'}`
                    : 'No active expiry tracked'}
                </span>
              </div>
          </div>
        </div>
        );
};
