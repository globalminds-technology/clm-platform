import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../../config/api';
import type { PlanDefinition } from '@clm/shared-types';
import { Check, Edit2 } from 'lucide-react';
import { Modal } from '@clm/ui';

export const SubscriptionsView: React.FC = () => {
  const [plans, setPlans] = useState<PlanDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingPlan, setEditingPlan] = useState<PlanDefinition | null>(null);
  const [priceMonthly, setPriceMonthly] = useState<number>(0);
  const [maxCerts, setMaxCerts] = useState<number>(0);
  const [maxGateways, setMaxGateways] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchPlans = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.plans.list();
      if (Array.isArray(data) && data.length > 0) {
        setPlans(data);
      }
    } catch (err) {
      console.warn('Could not load plans from backend:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPlans();
  }, [fetchPlans]);

  const handleOpenEdit = (plan: PlanDefinition) => {
    setEditingPlan(plan);
    setPriceMonthly(plan.priceMonthly);
    setMaxCerts(plan.maxCertificates);
    setMaxGateways(plan.maxGateways);
  };

  const handleSavePlan = async () => {
    if (!editingPlan) return;
    setIsSubmitting(true);
    try {
      const updated = await api.plans.update(editingPlan.tier, {
        priceMonthly,
        maxCertificates: maxCerts,
        maxGateways,
      });
      if (updated) {
        setPlans((prev) =>
          prev.map((p) => (p.tier === updated.tier ? { ...p, ...updated } : p))
        );
      }
      setEditingPlan(null);
    } catch (err) {
      console.error('Failed to update plan definition:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-bold text-slate-900">Commercial Packaging & Plans</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Dynamic subscription plans, certificate quota limits, and pricing tiers served live from the backend plans registry.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-400">
            {plans.length} Configured Tiers
          </span>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs text-slate-400 font-medium animate-pulse">
          Loading platform plans from central control plane...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {plans.map((plan) => {
            const isEnterprise = plan.tier === 'ENTERPRISE';
            return (
              <div
                key={plan.id || plan.tier}
                className={`border rounded-2xl p-5 space-y-3 relative transition-shadow hover:shadow-md ${
                  isEnterprise
                    ? 'border-2 border-emerald-500 bg-emerald-50/20'
                    : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                {isEnterprise && (
                  <span className="absolute top-3 right-3 px-2 py-0.5 bg-emerald-600 text-white text-[10px] font-bold rounded-full">
                    POPULAR
                  </span>
                )}

                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    {plan.tier}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(plan)}
                    className="p-1 rounded-lg hover:bg-slate-200/60 text-slate-400 hover:text-slate-700 transition-colors"
                    title="Edit Plan Quota & Pricing"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-lg font-extrabold text-slate-900">{plan.name}</div>
                <div className="text-2xl font-black text-emerald-600">
                  ${plan.priceMonthly}{' '}
                  <span className="text-xs text-slate-400 font-normal">/ mo</span>
                </div>

                <div className="text-xs text-slate-500 font-medium space-y-1">
                  <div>Quota: <strong>{plan.maxCertificates}</strong> Certificates</div>
                  <div>Gateways: <strong>{plan.maxGateways}</strong> On-Prem / Edge</div>
                </div>

                <ul className="text-xs space-y-2 text-slate-600 pt-3 border-t border-slate-200/80">
                  {plan.features?.map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Plan Modal */}
      {editingPlan && (
        <Modal
          isOpen={Boolean(editingPlan)}
          onClose={() => setEditingPlan(null)}
          title={`Edit Quotas & Pricing: ${editingPlan.name}`}
        >
          <div className="space-y-4">
            <div>
              <label className="text-xs font-bold text-slate-700">Monthly Price (USD)</label>
              <input
                type="number"
                value={priceMonthly}
                onChange={(e) => setPriceMonthly(Number(e.target.value))}
                min={0}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700">Max Active Certificates Quota</label>
              <input
                type="number"
                value={maxCerts}
                onChange={(e) => setMaxCerts(Number(e.target.value))}
                min={1}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700">Max Gateway Deployments Quota</label>
              <input
                type="number"
                value={maxGateways}
                onChange={(e) => setMaxGateways(Number(e.target.value))}
                min={1}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSavePlan}
                disabled={isSubmitting}
                className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold shadow-sm disabled:opacity-50"
              >
                {isSubmitting ? 'Saving...' : 'Update Plan'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
