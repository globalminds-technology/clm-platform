import React, { useCallback, useEffect, useState } from 'react';
import { Package, Pencil, Plus, Trash2 } from 'lucide-react';
import type { DomainEntry, Product, User } from '@clm/shared-types';
import { toast, SkeletonTable, MultiSelect } from '@clm/ui';
import { api } from '../../../config/api';
import { errMsg, fmt, money, pill } from './shared';

interface Draft {
  id?: string;
  name: string;
  description: string;
  budget: string;
  budgetPeriod: 'MONTH' | 'QUARTER' | 'YEAR';
  approvalsRequired: number;
  autoApproveRenewals: boolean;
  owners: string[];
  approvers: string[];
  domains: string;
}
const empty: Draft = { name: '', description: '', budget: '', budgetPeriod: 'YEAR', approvalsRequired: 1, autoApproveRenewals: true, owners: [], approvers: [], domains: '' };

/** Tenant Admin: products, their owners/approvers, budgets and domains; unassigned names. */
export const ProductsPanel: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [entries, setEntries] = useState<DomainEntry[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [selfApproval, setSelfApproval] = useState(false);

  useEffect(() => {
    if (!canManage) return;
    api.tenants.getMySettings().then((s: any) => setSelfApproval(s?.cryptoPolicies?.allowSelfApproval === true)).catch(() => undefined);
  }, [canManage]);

  const toggleSelfApproval = async (on: boolean) => {
    setSelfApproval(on);
    try {
      await api.tenants.updateMySettings({ cryptoPolicies: { allowSelfApproval: on } });
      toast.success(on ? 'Self-approval allowed' : 'Self-approval turned off', on ? 'Approvers can now approve requests they raised themselves.' : 'People can no longer approve their own requests.');
    } catch (err) {
      setSelfApproval(!on);
      toast.error('Could not change the setting', errMsg(err));
    }
  };

  const load = useCallback(async () => {
    try {
      const [p, e] = await Promise.all([api.workflow.listProducts(), api.workflow.listDomainEntries('UNASSIGNED')]);
      setProducts(p);
      setEntries(e);
    } catch (err) {
      toast.error('Could not load products', errMsg(err));
      setProducts([]);
    }
  }, []);
  useEffect(() => {
    load();
    if (canManage) api.users.list().then(setUsers).catch(() => undefined);
  }, [load, canManage]);

  const edit = (p: Product) =>
    setDraft({
      id: p.id, name: p.name, description: p.description || '', budget: p.budgetCents === null ? '' : String(p.budgetCents / 100),
      budgetPeriod: p.budgetPeriod, approvalsRequired: p.approvalsRequired, autoApproveRenewals: p.autoApproveRenewals,
      owners: p.members.filter((m) => m.role === 'OWNER').map((m) => m.userId), approvers: p.members.filter((m) => m.role === 'APPROVER').map((m) => m.userId),
      domains: p.domains.join(', '),
    });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    const body = {
      name: draft.name.trim(), description: draft.description || null,
      budgetCents: draft.budget === '' ? null : Math.round(Number(draft.budget) * 100), budgetPeriod: draft.budgetPeriod,
      approvalsRequired: draft.approvalsRequired, autoApproveRenewals: draft.autoApproveRenewals,
      members: [...draft.owners.map((userId) => ({ userId, role: 'OWNER' as const })), ...draft.approvers.filter((u) => !draft.owners.includes(u)).map((userId) => ({ userId, role: 'APPROVER' as const }))],
      domains: draft.domains.split(/[\s,]+/).map((d) => d.trim()).filter(Boolean),
    };
    try {
      if (draft.id) await api.workflow.updateProduct(draft.id, body);
      else await api.workflow.createProduct(body);
      toast.success(draft.id ? 'Product updated' : 'Product created');
      setDraft(null);
      load();
    } catch (err) {
      toast.error('Save failed', errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (p: Product) => {
    if (!window.confirm(`Delete product '${p.name}'? Its domains become unassigned.`)) return;
    try {
      await api.workflow.deleteProduct(p.id);
      toast.success('Product deleted');
      load();
    } catch (err) {
      toast.error('Delete failed', errMsg(err));
    }
  };

  const assign = async (entry: DomainEntry, productId: string) => {
    try {
      await api.workflow.assignDomainEntry(entry.id, productId);
      toast.success(`${entry.name} assigned`);
      load();
    } catch (err) {
      toast.error('Assign failed', errMsg(err));
    }
  };

  const multi = (key: 'owners' | 'approvers', label: string) => (
    <MultiSelect
      aria-label={label}
      placeholder="Search people…"
      emptyText="No one matches"
      options={users.map((u) => ({ value: u.id, label: u.email, hint: u.role }))}
      value={draft![key]}
      onChange={(v) => setDraft({ ...draft!, [key]: v })}
    />
  );

  if (products === null) return <SkeletonTable rows={4} columns={5} />;
  return (
    <div className="space-y-5 text-xs" data-testid="products-panel">
      {canManage && (
        <label className="flex items-start gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer" data-testid="self-approval-toggle">
          <input type="checkbox" className="mt-0.5" checked={selfApproval} onChange={(e) => toggleSelfApproval(e.target.checked)} />
          <span>
            <span className="font-extrabold text-slate-900 block">Let approvers approve requests they raised themselves</span>
            <span className="text-slate-600">Off by default, so a second person always checks a request. Turn it on for testing or small teams. Each self-approval is recorded in the audit log.</span>
          </span>
        </label>
      )}
      {entries.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
          <h4 className="font-extrabold text-amber-900">Unassigned names ({entries.length})</h4>
          <p className="text-amber-800">Created automatically when a request used a name no product owns. Assign each to a product.</p>
          {entries.map((e) => (
            <div key={e.id} className="flex items-center gap-2">
              <span className="font-mono font-semibold flex-1 break-all">{e.name}</span>
              <span className="text-amber-700">{fmt(e.createdAt)}</span>
              {canManage && (
                <select className="input-sm w-48" defaultValue="" onChange={(ev) => ev.target.value && assign(e, ev.target.value)} aria-label={`Assign ${e.name}`}>
                  <option value="">Assign to…</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2"><Package className="h-4 w-4 text-blue-600" /><h4 className="text-sm font-extrabold text-slate-900">Products</h4></div>
        {canManage && !draft && (
          <button type="button" onClick={() => setDraft({ ...empty })} className="px-3 py-1.5 rounded-xl bg-blue-600 text-white font-bold flex items-center gap-1.5 cursor-pointer"><Plus className="h-3.5 w-3.5" /> New product</button>
        )}
      </div>

      {draft && (
        <form onSubmit={save} className="p-4 rounded-2xl border border-slate-200 bg-slate-50 grid md:grid-cols-3 gap-3">
          <label className="space-y-1"><span className="font-bold">Name</span><input className="input-sm w-full" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required /></label>
          <label className="space-y-1 md:col-span-2"><span className="font-bold">Description</span><input className="input-sm w-full" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
          <label className="space-y-1"><span className="font-bold">Budget (USD)</span><input className="input-sm w-full" type="number" min={0} step="0.01" value={draft.budget} onChange={(e) => setDraft({ ...draft, budget: e.target.value })} placeholder="No limit" /></label>
          <label className="space-y-1"><span className="font-bold">Budget period</span>
            <select className="input-sm w-full" value={draft.budgetPeriod} onChange={(e) => setDraft({ ...draft, budgetPeriod: e.target.value as Draft['budgetPeriod'] })}><option>MONTH</option><option>QUARTER</option><option>YEAR</option></select>
          </label>
          <label className="space-y-1"><span className="font-bold">Approvals required</span><input className="input-sm w-full" type="number" min={1} max={5} value={draft.approvalsRequired} onChange={(e) => setDraft({ ...draft, approvalsRequired: Number(e.target.value) })} /></label>
          <div className="space-y-1"><span className="font-bold">Owners (approve)</span>{multi('owners', 'Owners')}</div>
          <div className="space-y-1"><span className="font-bold">Additional approvers</span>{multi('approvers', 'Additional approvers')}</div>
          <label className="space-y-1"><span className="font-bold">Domains</span><textarea className="input-sm w-full h-24" value={draft.domains} onChange={(e) => setDraft({ ...draft, domains: e.target.value })} placeholder="shop.example.com, pay.example.com" /></label>
          <label className="flex items-center gap-2 md:col-span-3"><input type="checkbox" checked={draft.autoApproveRenewals} onChange={(e) => setDraft({ ...draft, autoApproveRenewals: e.target.checked })} /> Approve renewals automatically</label>
          <div className="md:col-span-3 flex gap-2">
            <button type="submit" disabled={saving} className="px-3 py-1.5 rounded-xl bg-blue-600 text-white font-bold cursor-pointer disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={() => setDraft(null)} className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold cursor-pointer">Cancel</button>
          </div>
        </form>
      )}

      {products.length === 0 ? (
        <p className="text-slate-500 py-4">No products yet. Create one to route requests to its owners for approval.</p>
      ) : (
        <table className="w-full">
          <thead className="text-left text-slate-500"><tr><th className="py-2 pr-3">Product</th><th className="py-2 pr-3">Domains</th><th className="py-2 pr-3">Approvers</th><th className="py-2 pr-3">Budget</th><th className="py-2 pr-3">Rules</th><th /></tr></thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className="border-t border-slate-100 align-top">
                <td className="py-2 pr-3 font-bold">{p.name}<div className="font-normal text-slate-500">{p.description}</div></td>
                <td className="py-2 pr-3 font-mono break-all">{p.domains.join(', ') || '—'}</td>
                <td className="py-2 pr-3">{p.members.map((m) => <div key={m.userId}>{m.email} <span className="text-slate-400">{m.role.toLowerCase()}</span></div>)}{!p.members.length && <span className="text-slate-500">Tenant Admins</span>}</td>
                <td className="py-2 pr-3">{p.budgetCents === null ? 'No limit' : `${money(p.spentThisPeriodCents)} / ${money(p.budgetCents)}`}<div className="text-slate-400">per {p.budgetPeriod.toLowerCase()}</div></td>
                <td className="py-2 pr-3"><span className={pill()}>{p.approvalsRequired} approval{p.approvalsRequired > 1 ? 's' : ''}</span>{p.autoApproveRenewals && <span className={`${pill('bg-emerald-50 text-emerald-700 border-emerald-200')} ml-1`}>renewals auto</span>}</td>
                <td className="py-2 whitespace-nowrap">
                  {canManage && (<>
                    <button type="button" onClick={() => edit(p)} className="p-1 text-slate-500 hover:text-blue-600 cursor-pointer" aria-label={`Edit ${p.name}`}><Pencil className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => remove(p)} className="p-1 text-slate-500 hover:text-rose-600 cursor-pointer" aria-label={`Delete ${p.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                  </>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};
