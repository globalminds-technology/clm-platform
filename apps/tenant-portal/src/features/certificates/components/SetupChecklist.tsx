import React from 'react';
import { AlertTriangle, CheckCircle2, UserRound } from 'lucide-react';
import type { ChecklistState, CoverageChecklist } from '@clm/shared-types';

const STATE: Record<ChecklistState, { icon: typeof CheckCircle2; className: string; word: string }> = {
  DONE: { icon: CheckCircle2, className: 'text-emerald-600', word: 'Done' },
  TODO: { icon: AlertTriangle, className: 'text-amber-600', word: 'To do' },
  PERSON: { icon: UserRound, className: 'text-blue-600', word: 'Needs a person' },
};

/** "What you need first": what is in place, what is missing, and what a person does each time. */
export const SetupChecklist: React.FC<{ checklist: CoverageChecklist; emptyText: string }> = ({ checklist, emptyText }) => {
  const missing = checklist.items.filter((i) => i.state === 'TODO').length;
  return (
    <div className={`p-4 rounded-2xl border space-y-2.5 text-xs ${missing ? 'bg-amber-50/60 border-amber-200' : 'bg-[#F8FAFC] border-slate-100'}`} data-testid="setup-checklist">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-extrabold text-[#0F172A]">What you need first</span>
        {checklist.items.length > 0 && (
          <span className={`text-[11px] font-bold ${missing ? 'text-amber-800' : 'text-emerald-700'}`}>
            {missing ? `${missing} to do before this works` : 'Everything is in place'}
          </span>
        )}
      </div>
      {checklist.items.length === 0 ? (
        <p className="text-slate-600">{emptyText}</p>
      ) : (
        <ul className="space-y-2">
          {checklist.items.map((i) => {
            const { icon: Icon, className, word } = STATE[i.state];
            return (
              <li key={i.id} className="flex items-start gap-2" data-state={i.state}>
                <Icon className={`h-4 w-4 shrink-0 ${className}`} aria-hidden="true" />
                <div className="min-w-0">
                  <span className="sr-only">{word}: </span>
                  <span className="font-semibold text-slate-800 break-words">{i.label}</span>
                  {i.detail && <p className="text-[11px] text-slate-600">{i.detail}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
