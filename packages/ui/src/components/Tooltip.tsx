import * as React from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, Info, X } from 'lucide-react';
import { cn } from '../utils/cn';
import { usePresence } from '../hooks/usePresence';
import { DURATION, EASE_IN, EASE_OUT, prefersReducedMotion } from '../utils/motion';

/* -------------------------------------------------------------------------- */
/*  Tooltip — kept for API compatibility.                                      */
/*  Prefer <InfoBubble> (click-to-morph) for explanatory text.                 */
/* -------------------------------------------------------------------------- */

export interface TooltipProps {
  content: React.ReactNode;
  children?: React.ReactNode;
  position?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
  delayMs?: number;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  position = 'top',
  className,
  delayMs = 150,
}) => {
  const [isVisible, setIsVisible] = React.useState(false);
  const triggerRef = React.useRef<HTMLDivElement>(null);
  const timeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [coords, setCoords] = React.useState<{ top: number; left: number; arrowLeft: number }>({
    top: 0,
    left: 0,
    arrowLeft: 128,
  });

  const updateCoords = React.useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const tooltipWidth = 256;
    const centerX = rect.left + rect.width / 2;
    const clampedLeft = Math.max(12, Math.min(window.innerWidth - tooltipWidth - 12, centerX - tooltipWidth / 2));
    const arrowLeft = Math.max(14, Math.min(tooltipWidth - 14, centerX - clampedLeft));

    let top = rect.bottom + 8;
    if (position === 'top') top = rect.top - 8;
    else if (position === 'left' || position === 'right') top = rect.top + rect.height / 2;

    setCoords({ top, left: clampedLeft, arrowLeft });
  }, [position]);

  const show = () => {
    updateCoords();
    timeoutRef.current = setTimeout(() => {
      updateCoords();
      setIsVisible(true);
    }, delayMs);
  };

  const hide = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setIsVisible(false);
  };

  React.useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
  }, []);

  const tooltipEl =
    isVisible && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              transform:
                position === 'top'
                  ? 'translateY(-100%)'
                  : position === 'left' || position === 'right'
                    ? 'translateY(-50%)'
                    : undefined,
            }}
            className={cn(
              'pointer-events-none z-[99999] whitespace-normal rounded-xl bg-slate-900/95 backdrop-blur-sm p-3 text-xs font-normal text-slate-100 shadow-2xl border border-slate-700/80 w-64 text-left leading-relaxed normal-case tracking-normal',
              className,
            )}
          >
            {content}
            {(position === 'top' || position === 'bottom') && (
              <span
                style={{ left: coords.arrowLeft, transform: 'translateX(-50%)' }}
                className={cn(
                  'absolute w-0 h-0 border-solid',
                  position === 'top'
                    ? 'top-full border-t-slate-900 border-x-transparent border-b-transparent border-t-[5px] border-x-[5px]'
                    : 'bottom-full border-b-slate-900 border-x-transparent border-t-transparent border-b-[5px] border-x-[5px]',
                )}
              />
            )}
          </div>,
          document.body,
        )
      : null;

  return (
    <div
      ref={triggerRef}
      className="relative inline-flex items-center"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {tooltipEl}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  InfoBubble — click to morph the small (i) into an expanded panel.           */
/* -------------------------------------------------------------------------- */

export interface InfoBubbleProps {
  title?: string;
  content: React.ReactNode;
  position?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
  iconClassName?: string;
  variant?: 'help' | 'info';
}

const PANEL_WIDTH = 300;

export const InfoBubble: React.FC<InfoBubbleProps> = ({
  title,
  content,
  className,
  iconClassName,
  variant = 'info',
}) => {
  const IconComponent = variant === 'info' ? Info : HelpCircle;
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const { mounted, visible } = usePresence(open, DURATION.fast);

  const [placement, setPlacement] = React.useState<{
    top: number;
    left: number;
    originX: number;
    originY: number;
  } | null>(null);

  const reposition = React.useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const r = el.getBoundingClientRect();
    const panelH = panelRef.current?.offsetHeight ?? 150;

    const left = Math.max(12, Math.min(window.innerWidth - PANEL_WIDTH - 12, r.left + r.width / 2 - PANEL_WIDTH / 2));

    let top = r.bottom + 10;
    if (top + panelH > window.innerHeight - 12) {
      top = Math.max(12, r.top - 10 - panelH);
    }

    setPlacement({
      top,
      left,
      originX: r.left + r.width / 2 - left,
      originY: r.top + r.height / 2 - top,
    });
  }, []);

  React.useLayoutEffect(() => {
    if (open) reposition();
  }, [open, reposition]);

  // Keep the panel glued to its trigger while scrolling / resizing.
  React.useEffect(() => {
    if (!open) return;
    const handler = () => reposition();
    window.addEventListener('scroll', handler, true);
    window.addEventListener('resize', handler);
    return () => {
      window.removeEventListener('scroll', handler, true);
      window.removeEventListener('resize', handler);
    };
  }, [open, reposition]);

  // Close on outside click or Escape.
  React.useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Re-measure once the panel exists (height may have been an estimate).
  React.useLayoutEffect(() => {
    if (mounted && open) reposition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted]);

  const reduced = prefersReducedMotion();
  const shown = visible && open;

  const panel =
    mounted && placement && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={title ?? 'Information'}
            style={{
              position: 'fixed',
              top: placement.top,
              left: placement.left,
              width: PANEL_WIDTH,
              transformOrigin: `${placement.originX}px ${placement.originY}px`,
              opacity: shown ? 1 : 0,
              transform: shown ? 'scale(1)' : 'scale(0.12)',
              transition: reduced
                ? 'none'
                : `opacity ${shown ? DURATION.base : DURATION.fast}ms ${shown ? EASE_OUT : EASE_IN}, transform ${
                    shown ? 300 : DURATION.fast
                  }ms ${shown ? EASE_OUT : EASE_IN}`,
              pointerEvents: shown ? 'auto' : 'none',
            }}
            className={cn(
              'z-[99999] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15',
              'max-h-[60vh] overflow-y-auto',
              className,
            )}
          >
            <div className="flex items-start gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                <IconComponent className="h-3 w-3" />
              </span>
              {title && (
                <div className="flex-1 text-xs font-bold leading-snug tracking-tight text-slate-900">
                  {title}
                </div>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="-mr-1 shrink-0 rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="px-4 py-3 text-[11.5px] leading-relaxed text-slate-600">{content}</div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={cn(
          // The visual icon stays 14px, but `before:` widens the tap target to ~30px
          // without affecting layout, so it is thumb-reachable on phones.
          "relative ml-1 inline-flex shrink-0 items-center justify-center rounded-full align-middle text-slate-400 outline-none transition-colors before:absolute before:-top-3 before:bottom-0 before:-left-3 before:right-0 before:content-[''] hover:text-blue-600 focus-visible:text-blue-600 focus-visible:ring-2 focus-visible:ring-blue-500/40",
          open && 'text-blue-600',
          iconClassName,
        )}
      >
        <IconComponent className={cn('h-3.5 w-3.5', iconClassName)} />
      </button>
      {panel}
    </>
  );
};
