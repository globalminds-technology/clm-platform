import * as React from 'react';
import { cn } from '../utils/cn';
import { DURATION, EASE_OUT, transition } from '../utils/motion';

export interface PillOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
}

export interface AnimatedPillTabsProps<T extends string = string> {
  options: PillOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Extra classes for the outer track (background / padding). */
  className?: string;
  /** Classes applied to each button. */
  buttonClassName?: string;
  /** Stretch every pill to an equal share of the track width. */
  fullWidth?: boolean;
  /** Accessible name for the group. */
  ariaLabel?: string;
}

/**
 * Pill filter group with a sliding highlight.
 *
 * The highlight is positioned from the measured rect of the active button and
 * animated with a CSS transition, so rapid clicking interrupts mid-flight and
 * the highlight follows the latest selection — no queue, no snap.
 */
export function AnimatedPillTabs<T extends string = string>({
  options,
  value,
  onChange,
  className,
  buttonClassName,
  fullWidth = false,
  ariaLabel,
}: AnimatedPillTabsProps<T>) {
  const trackRef = React.useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = React.useState<{
    left: number;
    width: number;
    top: number;
    height: number;
  } | null>(null);
  const [ready, setReady] = React.useState(false);

  const measure = React.useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const active = track.querySelector<HTMLElement>(`[data-pill-value="${CSS.escape(value)}"]`);
    if (!active) {
      setIndicator(null);
      return;
    }
    setIndicator({
      left: active.offsetLeft,
      width: active.offsetWidth,
      top: active.offsetTop,
      height: active.offsetHeight,
    });
  }, [value]);

  React.useLayoutEffect(() => {
    measure();
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, [measure, options.length]);

  React.useEffect(() => {
    if (!trackRef.current) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(trackRef.current);
    return () => ro.disconnect();
  }, [measure]);

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'relative flex items-center gap-1 rounded-xl border border-slate-100 bg-[#F8FAFC] p-0.5',
        fullWidth ? 'w-full' : 'w-fit max-w-full flex-wrap',
        className,
      )}
    >
      {indicator && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 shadow-sm shadow-blue-500/20"
          style={{
            left: indicator.left,
            width: indicator.width,
            top: indicator.top,
            height: indicator.height,
            opacity: ready ? 1 : 0,
            transition: transition('left, width, top, height, opacity', DURATION.move, EASE_OUT),
          }}
        />
      )}

      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            data-pill-value={opt.value}
            onClick={() => onChange(opt.value)}
            className={cn(
              'relative z-[1] cursor-pointer whitespace-nowrap rounded-lg px-3 py-2 text-[11px] font-bold',
              'outline-none transition-colors duration-200 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
              fullWidth ? 'flex-1' : 'shrink-0',
              active ? 'text-white' : 'text-slate-500 hover:text-slate-700',
              buttonClassName,
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
