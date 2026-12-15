import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { SubscriptionTier, type PlanDefinition } from '@clm/shared-types';
import { api } from '../../../config/api';

const TIERS = new Set<string>(Object.values(SubscriptionTier));

interface PricingPlansProps {
  onChoose: (tier: SubscriptionTier) => void;
}

/** Plans, prices and limits as the SaaS Controller defines them (public /plans). */
export const PricingPlans: React.FC<PricingPlansProps> = ({ onChoose }) => {
  const [plans, setPlans] = useState<PlanDefinition[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.plans
      .list()
      .then((all) => setPlans((all || []).filter((p) => TIERS.has(p.tier)).sort((a, b) => a.priceMonthly - b.priceMonthly)))
      .catch(() => setFailed(true));
  }, []);

  if (failed) {
    return <div className="text-center text-xs font-semibold text-slate-500">Plans could not be loaded right now. Please try again later.</div>;
  }
  if (!plans) {
    return <div className="text-center text-xs font-semibold text-slate-400">Loading plans…</div>;
  }
  if (plans.length === 0) {
    return <div className="text-center text-xs font-semibold text-slate-500">No plans are published yet.</div>;
  }

  return (
    <div className={`grid grid-cols-1 md:grid-cols-2 ${plans.length >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-6`}>
      {plans.map((p) => (
        <div key={p.tier} className="p-6 rounded-3xl bg-white border border-slate-200 shadow-sm flex flex-col gap-4">
          <span className="self-start text-[11px] font-extrabold uppercase px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
            {p.name}
          </span>
          <div className="text-3xl font-black text-slate-900">
            {p.priceMonthly === 0 ? 'Free' : `$${p.priceMonthly.toLocaleString('en-US')}`}
            {p.priceMonthly > 0 && <span className="text-xs font-normal text-slate-500"> / mo</span>}
          </div>
          <ul className="text-xs text-slate-700 space-y-2 pt-2 border-t border-slate-100 flex-1">
            <li className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> Up to {p.maxCertificates.toLocaleString('en-US')} certificates
            </li>
            <li className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> {p.maxGateways} substation{p.maxGateways === 1 ? '' : 's'}
            </li>
            {/* Limits above are the enforced ones; skip feature lines that restate a count. */}
            {p.features.filter((f) => !/\d/.test(f) || !/certificate|gateway|substation/i.test(f)).map((f) => (
              <li key={f} className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" /> {f}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => onChoose(p.tier)}
            className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 transition-colors cursor-pointer"
          >
            Choose {p.name}
          </button>
        </div>
      ))}
    </div>
  );
};
