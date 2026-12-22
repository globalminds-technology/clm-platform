import React from 'react';
import { CheckCircle2, Clock3 } from 'lucide-react';

const FLOW: { title: string; who: string; done: boolean }[] = [
  { title: 'Requested', who: 'Priya · DevOps', done: true },
  { title: 'Approved', who: 'Ravi · product owner', done: true },
  { title: 'Issued', who: "Let's Encrypt", done: true },
  { title: 'Installed', who: 'web-prod-01 · nginx', done: false },
];

/** A made-up request moving through approval, shown tilted in the corner. */
export const RequestsExample: React.FC = () => (
  <div className="max-w-[430px] rounded-[22px] border border-white/10 bg-[#0B1020]/90 p-5 text-white">
    <div className="flex items-center justify-between">
      <div>
        <div className="text-sm font-bold">api.acme.com</div>
        <div className="text-[11px] text-slate-400">New certificate · Checkout app</div>
      </div>
      <span className="rounded-full bg-emerald-400 px-3 py-1 text-[11px] font-extrabold text-[#052e1c]">APPROVED</span>
    </div>
    <ol className="mt-5 space-y-2">
      {FLOW.map((s) => (
        <li key={s.title} className="flex items-center gap-3 rounded-xl bg-white/[0.04] border border-white/5 px-3 py-2.5">
          {s.done ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          ) : (
            <Clock3 className="h-4 w-4 text-amber-300 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold">{s.title}</div>
            <div className="text-[10px] text-slate-400 truncate">{s.who}</div>
          </div>
        </li>
      ))}
    </ol>
  </div>
);
