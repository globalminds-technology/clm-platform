import * as React from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../utils/cn';

export interface SearchSelectOption {
  value: string;
  label: string;
  /** Second line under the label (what a plan includes). */
  description?: string;
  /** Small grey text after the label (a country code). */
  hint?: string;
}

export interface SearchSelectProps {
  options: SearchSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  /** Show a search box. Turn off for short lists such as plans. */
  searchable?: boolean;
  /** Let the user type a value that is not in the list (a city we do not know). */
  allowCustom?: boolean;
  className?: string;
  'aria-label'?: string;
  id?: string;
}

/**
 * A dropdown with one choice. Opens a clean list under the field, can be searched,
 * works with the keyboard and never submits the surrounding form.
 */
export const SearchSelect: React.FC<SearchSelectProps> = ({
  options, value, onChange, placeholder = 'Select…', emptyText = 'No matches', disabled,
  searchable = true, allowCustom, className, 'aria-label': ariaLabel, id,
}) => {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLUListElement>(null);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  // Where the list opens: below the field, or above it when the page ends before the list does.
  const [place, setPlace] = React.useState<{ up: boolean; max: number }>({ up: false, max: 240 });
  const listId = React.useId();

  const current = options.find((o) => o.value === value);
  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => `${o.label} ${o.hint || ''}`.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const custom = allowCustom && query.trim() && !options.some((o) => o.label.toLowerCase() === query.trim().toLowerCase()) ? query.trim() : '';

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  });

  React.useEffect(() => {
    if (!open) return;
    const i = Math.max(0, shown.findIndex((o) => o.value === value));
    setActive(query ? 0 : i);
  }, [open, query]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  React.useLayoutEffect(() => {
    if (!open || !rootRef.current) return;
    const place_ = () => {
      const r = rootRef.current!.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - 16;
      const above = r.top - 16;
      const up = below < 220 && above > below;
      setPlace({ up, max: Math.max(120, Math.min(260, up ? above : below)) });
    };
    place_();
    window.addEventListener('resize', place_);
    window.addEventListener('scroll', place_, true);
    return () => { window.removeEventListener('resize', place_); window.removeEventListener('scroll', place_, true); };
  }, [open]);

  const close = () => { setOpen(false); setQuery(''); };
  const pick = (v: string) => { onChange(v); close(); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (shown[active]) pick(shown[active].value);
      else if (custom) pick(custom);
    } else if (e.key === 'Escape') close();
    else if (e.key === 'Tab') close();
  };

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <div
        className={cn(
          'flex h-[42px] w-full cursor-pointer items-center gap-2 rounded-xl border bg-slate-50 px-3 text-xs transition-colors',
          open ? 'border-blue-500 bg-white ring-2 ring-blue-100' : 'border-slate-200 hover:border-slate-300',
          disabled && 'pointer-events-none opacity-60',
        )}
        onClick={() => { setOpen(true); inputRef.current?.focus(); }}
      >
        {open && searchable ? (
          <input
            ref={inputRef}
            id={id}
            role="combobox"
            aria-label={ariaLabel}
            aria-expanded
            aria-controls={listId}
            aria-autocomplete="list"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={current?.label || value || placeholder}
            className="min-w-0 flex-1 bg-transparent py-1 text-slate-900 outline-none placeholder:text-slate-500"
          />
        ) : (
          <button
            type="button"
            id={id}
            ref={inputRef as unknown as React.RefObject<HTMLButtonElement>}
            role="combobox"
            aria-label={ariaLabel}
            aria-expanded={open}
            aria-controls={listId}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 truncate bg-transparent py-1 text-left outline-none"
          >
            {current || value ? <span className="font-medium text-slate-900">{current?.label ?? value}</span> : <span className="text-slate-400">{placeholder}</span>}
          </button>
        )}
        {current?.hint && !open && <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-600">{current.hint}</span>}
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
      </div>

      {open && (
        <div className={cn('absolute left-0 right-0 z-[60] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10', place.up ? 'bottom-full mb-1.5' : 'top-full mt-1.5')}>
          <ul ref={listRef} id={listId} role="listbox" style={{ maxHeight: place.max }} className="overflow-y-auto overscroll-contain py-1">
            {custom && (
              <li role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(custom)}
                className="cursor-pointer px-3 py-2 font-semibold text-blue-700 hover:bg-blue-50">Use “{custom}”</li>
            )}
            {shown.length === 0 && !custom && <li className="px-3 py-3 text-center text-slate-400">{emptyText}</li>}
            {shown.map((o, i) => {
              const on = o.value === value;
              return (
                <li
                  key={o.value}
                  role="option"
                  aria-selected={on}
                  data-active={i === active}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o.value)}
                  className={cn('flex cursor-pointer items-center gap-2 px-3 py-2', i === active && 'bg-slate-50')}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate', on ? 'font-bold text-blue-700' : 'font-medium text-slate-800')}>{o.label}</span>
                    {o.description && <span className="block text-[11px] text-slate-500">{o.description}</span>}
                  </span>
                  {o.hint && <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-400">{o.hint}</span>}
                  {on && <Check className="h-4 w-4 shrink-0 text-blue-600" />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};
