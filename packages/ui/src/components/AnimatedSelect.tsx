import * as React from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../utils/cn';
import { OriginAwarePopover } from './OriginAwarePopover';

export interface AnimatedSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface AnimatedSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: AnimatedSelectOption[];
  placeholder?: string;
  /** Panel width. Ignored when `matchTriggerWidth` is true. */
  width?: number | string;
  /** Make the menu exactly as wide as the trigger. Defaults to true. */
  matchTriggerWidth?: boolean;
  className?: string;
  buttonClassName?: string;
  panelClassName?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

/**
 * A native-select replacement with an animated, origin-aware dropdown panel.
 * Native <select> menus are drawn by the OS and cannot be animated, so the
 * whole control is rendered as a button + portal popover.
 */
export function AnimatedSelect({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  width = 220,
  matchTriggerWidth = true,
  className,
  buttonClassName,
  panelClassName,
  ariaLabel,
  disabled = false,
}: AnimatedSelectProps) {
  const closeRef = React.useRef<() => void>(() => {});
  const selected = options.find((option) => option.value === value);

  return (
    <div className={cn('relative', className)}>
      <OriginAwarePopover
        placement="bottom"
        offset={6}
        width={width}
        matchTriggerWidth={matchTriggerWidth}
        showArrow={false}
        className={cn('p-1', panelClassName)}
        content={
          <div role="listbox" aria-label={ariaLabel} className="max-h-64 overflow-y-auto">
            {options.map((option) => {
              const isSelected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={option.disabled}
                  onClick={() => {
                    onChange(option.value);
                    closeRef.current();
                  }}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-semibold transition-colors',
                    isSelected
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-700 hover:bg-slate-50',
                    option.disabled && 'opacity-40 cursor-not-allowed',
                  )}
                >
                  <span className="truncate">{option.label}</span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        }
      >
        {({ ref, toggle, close, open }) => {
          closeRef.current = close;
          return (
            <button
              ref={ref as React.RefObject<HTMLButtonElement>}
              type="button"
              onClick={toggle}
              disabled={disabled}
              aria-haspopup="listbox"
              aria-label={ariaLabel}
              aria-expanded={open}
              className={cn(
                'w-full flex items-center justify-between gap-2 px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:border-slate-300 focus:outline-none focus:border-blue-600 transition-colors',
                disabled && 'opacity-50 cursor-not-allowed',
                buttonClassName,
              )}
            >
              <span className="truncate">{selected?.label ?? placeholder}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>
          );
        }}
      </OriginAwarePopover>
    </div>
  );
}
