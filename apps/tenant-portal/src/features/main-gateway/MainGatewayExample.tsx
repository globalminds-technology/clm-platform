import React from 'react';
import { CalendarClock, Server } from 'lucide-react';

const SUBS: { name: string; where: string }[] = [
  { name: 'web-prod-01', where: 'Mumbai · nginx' },
  { name: 'db-01', where: 'Office · PostgreSQL' },
  { name: 'win-iis-02', where: 'Azure · IIS' },
];

/** A made-up main gateway with three substations, shown tilted in the corner. */
export const MainGatewayExample: React.FC = () => (
  <div className="max-w-[430px] rounded-[22px] border border-white/10 bg-[#0B1020]/90 p-5 text-white">
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center">
          <Server className="h-5 w-5 text-indigo-200" />
        </div>
        <div>
          <div className="text-sm font-bold">Main gateway</div>
          <div className="text-[11px] text-slate-400">3 of 3 substations healthy</div>
        </div>
      </div>
      <span className="rounded-full bg-emerald-400 px-3 py-1 text-[11px] font-extrabold text-[#052e1c]">CONNECTED</span>
    </div>
    <div className="mt-4 space-y-2">
      {SUBS.map((s) => (
        <div key={s.name} className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/5 px-3 py-2.5">
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">{s.name}</div>
            <div className="text-[10px] text-slate-400">{s.where}</div>
          </div>
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> ONLINE
          </span>
        </div>
      ))}
    </div>
    <div className="mt-3 flex items-center gap-2 rounded-xl bg-indigo-400/10 border border-indigo-300/20 px-3 py-2 text-[11px] text-indigo-100">
      <CalendarClock className="h-4 w-4 shrink-0" /> 2 renewals scheduled tonight at 02:00
    </div>
  </div>
);
