import React, { useState } from 'react';
import { InfoBubble, Modal } from '@clm/ui';
import type { PlanDefinition, SubscriptionTier } from '@clm/shared-types';

interface SubscriptionsViewProps {
  plans: PlanDefinition[];
  onUpdatePlan: (tier: SubscriptionTier, patch: Partial<PlanDefinition>) => Promise<void>;
}

export const SubscriptionsView: React.FC<SubscriptionsViewProps> = ({ plans, onUpdatePlan }) => {
  const [editingPlan, setEditingPlan] = useState<PlanDefinition | null>(null);
  const [priceMonthly, setPriceMonthly] = useState(0);
  const [maxCerts, setMaxCerts] = useState(50);
  const [maxGateways, setMaxGateways] = useState(2);
  const [isSaving, setIsSaving] = useState(false);

  const openEdit = (plan: PlanDefinition) => {
    setEditingPlan(plan);
    setPriceMonthly(plan.priceMonthly);
    setMaxCerts(plan.maxCertificates);
    setMaxGateways(plan.maxGateways);
  };

  const handleSave = async () => {
    if (!editingPlan) return;
    setIsSaving(true);
    try {
      await onUpdatePlan(editingPlan.tier, {
        priceMonthly,
        maxCertificates: maxCerts,
        maxGateways,
      });
      setEditingPlan(null);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-6">
      <div className="flex items-center gap-1.5">
        <h3 className="text-base font-bold text-slate-900">Commercial Packaging &amp; Plans (PostgreSQL)</h3>
        <InfoBubble
          variant="info"
          title="Commercial Packaging & Plans"
          content="Feature gates, certificate quota limits, and pricing tiers persisted in PostgreSQL plans table."
          iconClassName="h-3.5 w-3.5 text-slate-400"
          className="shrink-0"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {plans.map((plan, idx) => {
          const isPopular = plan.tier === 'PROFESSIONAL';
          return (
            <div
              key={plan.id}
              className={`rounded-2xl p-5 space-y-3 relative flex flex-col justify-between ${
                isPopular
                  ? 'border-2 border-emerald-500 bg-emerald-50/30'
                  : 'border border-slate-200 bg-slate-50/50'
              }`}
            >
              {isPopular && (
                <span className="absolute top-3 right-3 px-2 py-0.5 bg-emerald-600 text-white text-[10px] font-bold rounded-full">
                  POPULAR
                </span>
              )}
              <div className="space-y-3">
                <div className="text-xs font-bold text-slate-400 uppercase">Tier {idx + 1}</div>
                <div className="text-lg font-extrabold text-slate-900">{plan.name}</div>
                <div className="text-2xl font-black text-emerald-600">
                  ${plan.priceMonthly.toLocaleString('en-US')}{' '}
                  <span className="text-xs text-slate-400 font-normal">/ mo</span>
                </div>
                <div className="text-[11px] font-bold text-slate-600">
                  {plan.maxCertificates} Certs • {plan.maxGateways} Gateways
                </div>
                <ul className="text-xs space-y-2 text-slate-600 pt-2 border-t border-slate-200">
                  {plan.features.map((f) => (
                    <li key={f}>• {f}</li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => openEdit(plan)}
                className="w-full py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Edit Quotas &amp; Price
              </button>
            </div>
          );
        })}
      </div>

      <Modal
        isOpen={Boolean(editingPlan)}
        onClose={() => setEditingPlan(null)}
        title={`Edit ${editingPlan?.name || 'Plan'}`}
      >
        <div className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700">Monthly Price (USD)</label>
            <input
              type="number"
              value={priceMonthly}
              onChange={(e) => setPriceMonthly(Number(e.target.value))}
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700">Max Certificates</label>
              <input
                type="number"
                value={maxCerts}
                onChange={(e) => setMaxCerts(Number(e.target.value))}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700">Max Gateways</label>
              <input
                type="number"
                value={maxGateways}
                onChange={(e) => setMaxGateways(Number(e.target.value))}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingPlan(null)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSave}
              className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {isSaving ? 'Saving...' : 'Save Plan'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
