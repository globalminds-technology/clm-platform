export const REQUEST_STATUS_STYLE: Record<string, string> = {
  PENDING_ASSIGNMENT: 'bg-amber-50 text-amber-700 border-amber-200',
  PENDING_APPROVAL: 'bg-blue-50 text-blue-700 border-blue-200',
  APPROVED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  ISSUING: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  ISSUED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  CANCELLED: 'bg-slate-100 text-slate-500 border-slate-200',
};

export const PLACEMENT_STATUS_STYLE: Record<string, string> = {
  PENDING: 'bg-slate-50 text-slate-600 border-slate-200',
  KEY_PENDING: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  ISSUING: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  ISSUED: 'bg-blue-50 text-blue-700 border-blue-200',
  AWAITING_APPLY: 'bg-amber-50 text-amber-700 border-amber-200',
  SCHEDULED: 'bg-violet-50 text-violet-700 border-violet-200',
  DEPLOYING: 'bg-blue-50 text-blue-700 border-blue-200',
  DEPLOYED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
};

export const pill = (cls?: string) => `inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-bold ${cls || 'bg-slate-50 text-slate-600 border-slate-200'}`;
export const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : '—');
export const label = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
export const money = (cents: number | null | undefined) => (cents === null || cents === undefined ? '—' : `$${(cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const errMsg = (e: any) => e?.message || e?.response?.message || 'Request failed';
