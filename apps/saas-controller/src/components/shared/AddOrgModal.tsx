import React, { useEffect, useState } from 'react';
import { Modal } from '@clm/ui';
import { SubscriptionTier, type PlanDefinition } from '@clm/shared-types';

export interface NewOrganization {
  name: string;
  slug: string;
  tier: SubscriptionTier;
  adminEmail: string;
  adminFirstName: string;
  adminLastName: string;
}

interface AddOrgModalProps {
  isOpen: boolean;
  plans: PlanDefinition[];
  onClose: () => void;
  onCreateOrg: (org: NewOrganization) => Promise<void>;
}

const TIERS = new Set<string>(Object.values(SubscriptionTier));
const input =
  'w-full mt-1 px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500';

export const AddOrgModal: React.FC<AddOrgModalProps> = ({ isOpen, plans, onClose, onCreateOrg }) => {
  // Only plans whose tier the backend accepts for a new tenant.
  const options = plans.filter((p) => TIERS.has(p.tier));
  const blank = { name: '', slug: '', tier: '' as SubscriptionTier | '', adminEmail: '', adminFirstName: '', adminLastName: '' };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) setF({ ...blank, tier: options[0]?.tier ?? '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, plans]);

  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));
  const ready = f.name.trim() && f.tier && /^\S+@\S+\.\S+$/.test(f.adminEmail.trim()) && f.adminFirstName.trim() && f.adminLastName.trim();

  const handleCreate = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      await onCreateOrg({
        name: f.name.trim(),
        slug: f.slug.trim(),
        tier: f.tier as SubscriptionTier,
        adminEmail: f.adminEmail.trim(),
        adminFirstName: f.adminFirstName.trim(),
        adminLastName: f.adminLastName.trim(),
      });
      onClose();
    } catch {
      // the caller shows the error; keep the form open
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Add Customer Organization">
      <div className="space-y-4">
        <div>
          <label className="text-xs font-bold text-slate-700">Organization name</label>
          <input type="text" value={f.name} onChange={set('name')} className={input} />
        </div>
        <div>
          <label className="text-xs font-bold text-slate-700">Workspace slug (optional, made from the name)</label>
          <input type="text" value={f.slug} onChange={set('slug')} className={`${input} font-mono`} />
        </div>
        <div>
          <label className="text-xs font-bold text-slate-700">Plan</label>
          {options.length === 0 ? (
            <div className="mt-1 text-xs font-semibold text-amber-600">No plans found. Create a plan under Subscription Tiers first.</div>
          ) : (
            <select value={f.tier} onChange={set('tier')} className={input}>
              {options.map((p) => (
                <option key={p.tier} value={p.tier}>
                  {p.name} (${p.priceMonthly.toLocaleString('en-US')}/mo, {p.maxCertificates} certificates, {p.maxGateways} substations)
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold text-slate-700">Admin first name</label>
            <input type="text" value={f.adminFirstName} onChange={set('adminFirstName')} className={input} />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700">Admin last name</label>
            <input type="text" value={f.adminLastName} onChange={set('adminLastName')} className={input} />
          </div>
        </div>
        <div>
          <label className="text-xs font-bold text-slate-700">Admin email</label>
          <input type="email" value={f.adminEmail} onChange={set('adminEmail')} className={input} />
        </div>
        <div className="flex justify-end gap-2 pt-3">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100">
            Cancel
          </button>
          <button
            type="button"
            onClick={handleCreate}
            disabled={!ready || busy}
            className="primary-gradient-btn px-4 py-2 rounded-xl text-xs font-bold shadow-sm disabled:opacity-50"
          >
            {busy ? 'Creating…' : 'Create Organization'}
          </button>
        </div>
      </div>
    </Modal>
  );
};
