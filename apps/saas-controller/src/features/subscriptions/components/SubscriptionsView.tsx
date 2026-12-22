<<<<<<< HEAD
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
=======
import React, { useState } from 'react';
import { InfoBubble, Modal } from '@clm/ui';
import type { PlanDefinition, SubscriptionTier } from '@clm/shared-types';

interface SubscriptionsViewProps {
  plans: PlanDefinition[];
  onUpdatePlan: (tier: SubscriptionTier, patch: Partial<PlanDefinition>) => Promise<void>;
  onCreatePlan?: (plan: Partial<PlanDefinition>) => Promise<void>;
}

export const SubscriptionsView: React.FC<SubscriptionsViewProps> = ({ plans, onUpdatePlan, onCreatePlan }) => {
  const [editingPlan, setEditingPlan] = useState<PlanDefinition | null>(null);
  const [priceMonthly, setPriceMonthly] = useState(0);
  const [maxCerts, setMaxCerts] = useState(50);
  const [maxGateways, setMaxGateways] = useState(2);
  const [isSaving, setIsSaving] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTier, setNewTier] = useState('');
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState(199);
  const [newMaxCerts, setNewMaxCerts] = useState(250);
  const [newMaxGateways, setNewMaxGateways] = useState(5);
  const [newFeatures, setNewFeatures] = useState('Private & Public CA, Automated DCV');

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

  const handleCreate = async () => {
    if (!onCreatePlan || !newTier.trim() || !newName.trim()) return;
    setIsSaving(true);
    try {
      await onCreatePlan({
        tier: newTier.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_') as SubscriptionTier,
        name: newName.trim(),
        priceMonthly: newPrice,
        maxCertificates: newMaxCerts,
        maxGateways: newMaxGateways,
        features: newFeatures
          .split(',')
          .map((f) => f.trim())
          .filter(Boolean),
      });
      setShowCreateModal(false);
      setNewTier('');
      setNewName('');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-[28px] soft-card p-6 mr-3 space-y-6">
      <div className="flex items-center justify-between gap-2">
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
        {onCreatePlan && (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            + Add Plan
          </button>
        )}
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
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
              <input
                type="number"
                value={maxCerts}
                onChange={(e) => setMaxCerts(Number(e.target.value))}
<<<<<<< HEAD
                min={1}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700">Max Gateway Deployments Quota</label>
=======
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700">Max Gateways</label>
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
              <input
                type="number"
                value={maxGateways}
                onChange={(e) => setMaxGateways(Number(e.target.value))}
<<<<<<< HEAD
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
=======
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

      <Modal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Add New Subscription Plan"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700">Tier Code</label>
              <input
                type="text"
                placeholder="e.g. GROWTH"
                value={newTier}
                onChange={(e) => setNewTier(e.target.value)}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700">Display Name</label>
              <input
                type="text"
                placeholder="e.g. Growth"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700">Monthly Price (USD)</label>
            <input
              type="number"
              value={newPrice}
              onChange={(e) => setNewPrice(Number(e.target.value))}
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-700">Max Certificates</label>
              <input
                type="number"
                value={newMaxCerts}
                onChange={(e) => setNewMaxCerts(Number(e.target.value))}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700">Max Gateways</label>
              <input
                type="number"
                value={newMaxGateways}
                onChange={(e) => setNewMaxGateways(Number(e.target.value))}
                className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700">Features (comma-separated)</label>
            <input
              type="text"
              value={newFeatures}
              onChange={(e) => setNewFeatures(e.target.value)}
              className="w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateModal(false)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving || !newTier.trim() || !newName.trim()}
              onClick={handleCreate}
              className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {isSaving ? 'Creating...' : 'Create Plan'}
            </button>
          </div>
        </div>
      </Modal>
>>>>>>> 1114100fefd5e9fa512c50f104d88888d61c982b
    </div>
  );
};
