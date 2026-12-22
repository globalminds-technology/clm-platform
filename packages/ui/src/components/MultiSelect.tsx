import * as React from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { cn } from '../utils/cn';

export interface MultiSelectOption {
  value: string;
  label: string;
  /** Small grey text after the label (a role, a region). */
  hint?: string;
}

export interface MultiSelectProps {
  options: MultiSelectOption[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

/**
 * A dropdown you can search, where several items can be picked. Picked items show as
 * chips you can remove; the list stays open while you pick.
 */
export const MultiSelect: React.FC<MultiSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Select…',
  emptyText = 'No matches',
  disabled,
  className,
  'aria-label': ariaLabel,
}) => {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const listId = React.useId();

  const selected = React.useMemo(() => new Set(value), [value]);
  const byValue = React.useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => `${o.label} ${o.hint || ''}`.toLowerCase().includes(q)) : options;
  }, [options, query]);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  React.useEffect(() => setActive(0), [query, open]);

  const toggle = (v: string) => onChange(selected.has(v) ? value.filter((x) => x !== v) : [...value, v]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, shown.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      // Never submit the surrounding form from here.
      e.preventDefault();
      if (open && shown[active]) toggle(shown[active].value);
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Backspace' && !query && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <div
        className={cn(
          'flex min-h-[38px] w-full flex-wrap items-center gap-1.5 rounded-xl border bg-white px-2 py-1.5 text-xs transition-colors',
          open ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-slate-200 hover:border-slate-300',
          disabled && 'pointer-events-none opacity-60',
        )}
        onClick={() => {
          setOpen(true);
          inputRef.current?.focus();
        }}
      >
        {value.map((v) => (
          <span key={v} className="inline-flex max-w-full items-center gap-1 rounded-lg bg-indigo-50 py-0.5 pl-2 pr-1 font-semibold text-indigo-900">
            <span className="truncate">{byValue.get(v)?.label ?? v}</span>
            <button
              type="button"
              aria-label={`Remove ${byValue.get(v)?.label ?? v}`}
              onClick={(e) => {
                e.stopPropagation();
                toggle(v);
              }}
              className="rounded p-0.5 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-900 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={value.length ? '' : placeholder}
          className="min-w-[60px] flex-1 bg-transparent px-1 py-0.5 outline-none placeholder:text-slate-400"
        />
        <ChevronDown className={cn('mr-1 h-4 w-4 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10">
          <ul id={listId} role="listbox" aria-multiselectable="true" className="max-h-56 overflow-y-auto py-1">
            {shown.length === 0 && <li className="px-3 py-3 text-center text-slate-400">{emptyText}</li>}
            {shown.map((o, i) => {
              const on = selected.has(o.value);
              return (
                <li
                  key={o.value}
                  role="option"
                  aria-selected={on}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => toggle(o.value)}
                  className={cn('flex cursor-pointer items-center gap-2 px-3 py-2', i === active && 'bg-slate-50')}
                >
                  <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300')}>
                    {on && <Check className="h-3 w-3" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{o.label}</span>
                  {o.hint && <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{o.hint}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};
