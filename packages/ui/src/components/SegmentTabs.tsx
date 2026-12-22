import * as React from 'react';
import { cn } from '../utils/cn';

export interface SegmentTab<T extends string = string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  /** A small count after the label. `tone` styles it while the tab is not selected. */
  badge?: { n: number; tone?: string };
}

export interface SegmentTabsProps<T extends string = string> {
  tabs: SegmentTab<T>[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
  ariaLabel?: string;
}

/**
 * Page tabs with a solid active tab, so the current section is obvious at a glance.
 * Inactive tabs are dark enough to read and light up on hover.
 */
export function SegmentTabs<T extends string = string>({ tabs, value, onChange, className, ariaLabel }: SegmentTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn('inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-slate-300/70 bg-slate-200/60 p-1', className)}
    >
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={cn(
              'flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold transition-all',
              active ? 'bg-blue-600 text-white shadow-md shadow-blue-900/25' : 'text-slate-700 hover:bg-white hover:text-slate-900',
            )}
          >
            {t.icon}
            <span>{t.label}</span>
            {t.badge && (
              <span className={cn('rounded-full px-1.5 py-px text-[10px] font-bold', active ? 'bg-white/25 text-white' : t.badge.tone || 'bg-slate-300 text-slate-800')}>{t.badge.n}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
