import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import { cn } from '../../utils/cn';
import { type ToastItem, toast } from './toast-store';
import { DURATION, EASE_IN, EASE_OUT, prefersReducedMotion } from '../../utils/motion';

export interface ToastProps {
  item: ToastItem;
}

export function Toast({ item }: ToastProps) {
  const barRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<Animation | null>(null);
  // Starts hidden and flips on the next frame, so the enter transition runs.
  const [entered, setEntered] = useState(false);

  const reduced = prefersReducedMotion();
  const isExiting = !!item.exiting;
  const shown = entered && !isExiting;

  // Enter animation (double RAF guarantees a painted start frame).
  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, []);

  const startBar = useCallback(() => {
    const el = barRef.current;
    if (!el || !item.duration || item.duration <= 0) return;
    if (prefersReducedMotion()) return;

    progressRef.current?.cancel();
    progressRef.current = el.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], {
      duration: item.duration,
      easing: 'linear',
      fill: 'forwards',
    });
  }, [item.duration]);

  useEffect(() => {
    startBar();
    return () => progressRef.current?.cancel();
  }, [startBar]);

  const hold = useCallback(() => {
    if (item.exiting) return;
    // Agreed behaviour: on hover, reset the timer to full and freeze it.
    toast.pause(item.id);
    progressRef.current?.cancel();
    startBar();
    progressRef.current?.pause();
  }, [item.id, item.exiting, startBar]);

  const release = useCallback(() => {
    if (item.exiting) return;
    // On leave, start a fresh full-duration countdown.
    progressRef.current?.cancel();
    startBar();
    toast.restart(item.id);
  }, [item.id, item.exiting, startBar]);

  const handleDismiss = useCallback(() => {
    // Animate out first, then the store removes the item.
    toast.beginExit(item.id);
  }, [item.id]);

  const barColors = {
    success: 'bg-emerald-500',
    error: 'bg-rose-500',
    warning: 'bg-amber-500',
    info: 'bg-blue-500',
  };

  const icons = {
    success: <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />,
    error: <AlertCircle className="h-5 w-5 text-rose-600 shrink-0" />,
    warning: <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />,
    info: <Info className="h-5 w-5 text-blue-600 shrink-0" />,
  };

  const borderStyles = {
    success: 'border-l-4 border-l-emerald-500',
    error: 'border-l-4 border-l-rose-500',
    warning: 'border-l-4 border-l-amber-500',
    info: 'border-l-4 border-l-blue-500',
  };

  const iconPillStyles = {
    success: 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/20',
    error: 'bg-rose-50 text-rose-600 ring-1 ring-rose-500/20',
    warning: 'bg-amber-50 text-amber-600 ring-1 ring-amber-500/20',
    info: 'bg-blue-50 text-blue-600 ring-1 ring-blue-500/20',
  };

  return (
    <div
      role="alert"
      onMouseEnter={hold}
      onMouseLeave={release}
      onFocusCapture={hold}
      onBlurCapture={(event) => {
        if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget as Node)) return;
        release();
      }}
      className={cn(
        'pointer-events-auto relative flex items-start gap-3.5 w-full p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xl shadow-slate-900/15',
        borderStyles[item.type],
      )}
      style={{
        opacity: shown ? 1 : 0,
        transform: shown ? 'translateY(0) scale(1)' : 'translateY(16px) scale(0.96)',
        transition: reduced
          ? 'none'
          : `opacity ${shown ? DURATION.base : DURATION.fast}ms ${shown ? EASE_OUT : EASE_IN}, transform ${shown ? DURATION.base : DURATION.fast}ms ${shown ? EASE_OUT : EASE_IN}`,
        pointerEvents: shown ? 'auto' : 'none',
        willChange: 'opacity, transform',
      }}
    >
      <div className={cn('p-2 rounded-xl flex items-center justify-center shrink-0 mt-0.5', iconPillStyles[item.type])}>
        {icons[item.type]}
      </div>

      <div className="flex-1 min-w-0 pr-1">
        <div className="text-sm font-bold text-slate-900 leading-snug tracking-tight">{item.title}</div>
        {item.description && (
          <div className="text-xs font-medium text-slate-600 mt-1 leading-relaxed">{item.description}</div>
        )}
      </div>

      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Close notification"
        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors shrink-0 -mr-1 -mt-0.5"
      >
        <X className="h-4 w-4" />
      </button>

      <div className="pointer-events-none absolute -top-px -left-1 -right-px -bottom-px rounded-2xl overflow-hidden" aria-hidden="true">
        <div className="absolute inset-x-0 top-0 h-[3px] bg-slate-100">
          <div ref={barRef} className={cn('h-full w-full origin-left', barColors[item.type])} />
        </div>
      </div>
    </div>
  );
}
