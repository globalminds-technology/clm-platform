import React from 'react';
import { CheckCircle2, Server } from 'lucide-react';

/** A made-up example of a connected substation, shown tilted on the intro screen. */
export const SubstationExample: React.FC = () => (
  <div className="max-w-[430px] rounded-[22px] border border-white/10 bg-[#0B1020]/90 backdrop-blur p-5 text-white">
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center">
          <Server className="h-5 w-5 text-indigo-200" />
        </div>
        <div>
          <div className="text-sm font-bold">web-prod-01</div>
          <div className="text-[11px] text-slate-400">Linux · nginx · Mumbai</div>
        </div>
      </div>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400 px-3 py-1 text-[11px] font-extrabold text-[#052e1c]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#052e1c]" /> ONLINE
      </span>
    </div>

    <div className="mt-5 grid grid-cols-3 gap-2.5">
      {[
        ['Certificates', '12'],
        ['Next renewal', '24 days'],
        ['Last check-in', '2 min ago'],
      ].map(([k, v]) => (
        <div key={k} className="rounded-xl bg-white/5 border border-white/10 p-3">
          <div className="text-[10px] text-slate-400">{k}</div>
          <div className="mt-1 text-sm font-extrabold">{v}</div>
        </div>
      ))}
    </div>

    <div className="mt-4 space-y-2">
      {[
        ['shop.acme.com', 'Renewed and installed, nginx reloaded'],
        ['api.acme.com', 'Renewed and installed, nginx reloaded'],
        ['mail.acme.com', 'Checked, valid for 61 more days'],
      ].map(([d, t]) => (
        <div key={d} className="flex items-center gap-2.5 rounded-xl bg-white/[0.03] border border-white/5 px-3 py-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">{d}</div>
            <div className="text-[10px] text-slate-400 truncate">{t}</div>
          </div>
        </div>
      ))}
    </div>
  </div>
);
