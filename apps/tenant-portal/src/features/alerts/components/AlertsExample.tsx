import React from 'react';
import { AlertTriangle, BellRing, Mail } from 'lucide-react';

/** A made-up expiry email and chat message, shown tilted in the corner. */
export const AlertsExample: React.FC = () => (
  <div className="max-w-[430px] rounded-[22px] border border-white/10 bg-[#0B1020]/90 p-5 text-white">
    <div className="flex items-center gap-3">
      <div className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center">
        <Mail className="h-5 w-5 text-indigo-200" />
      </div>
      <div className="min-w-0">
        <div className="text-sm font-bold">CertFlow alerts</div>
        <div className="text-[11px] text-slate-400 truncate">to security@acme.com · just now</div>
      </div>
    </div>
    <div className="mt-4 rounded-xl bg-amber-400/10 border border-amber-300/25 p-3.5">
      <div className="flex items-center gap-2 text-xs font-extrabold text-amber-200">
        <AlertTriangle className="h-4 w-4" /> shop.acme.com expires in 7 days
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">
        Issued by Let&apos;s Encrypt. Expires 24 Dec 2026. Renew it now so visitors never see a security warning.
      </p>
      <span className="mt-3 inline-flex rounded-lg bg-white px-3 py-1.5 text-[11px] font-bold text-[#1E1B4B]">Renew now</span>
    </div>
    <div className="mt-2.5 flex items-center gap-2.5 rounded-xl bg-white/[0.04] border border-white/5 px-3 py-2.5">
      <BellRing className="h-4 w-4 text-rose-300 shrink-0" />
      <div className="min-w-0">
        <div className="text-xs font-bold truncate">old.acme.com expires tomorrow</div>
        <div className="text-[10px] text-slate-400">Also sent to your Slack channel</div>
      </div>
    </div>
  </div>
);
