import * as React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { usePresence } from '../hooks/usePresence';
import { DURATION, EASE_IN, EASE_OUT, prefersReducedMotion } from '../utils/motion';

export interface OriginAwarePopoverProps {
  /** Render prop that receives (ref, toggle, close, open) */
  children: (props: {
    ref: React.RefObject<HTMLElement>;
    toggle: () => void;
    close: () => void;
    open: boolean;
  }) => React.ReactElement;
  /** Popover content */
  content: React.ReactNode;
  /** Additional className for the popover panel */
  className?: string;
  /** Offset from trigger in pixels */
  offset?: number;
  /** Default to bottom-center, flips to top if no space */
  placement?: 'bottom' | 'top' | 'left' | 'right';
  /** Width of the popover */
  width?: number | string;
  /** When true, the panel is as wide as the trigger element */
  matchTriggerWidth?: boolean;
  /** Called when popover opens/closes */
  onOpenChange?: (open: boolean) => void;
  /** Enable arrow pointing to trigger */
  showArrow?: boolean;
}

const ARROW_SIZE = 6;

export function OriginAwarePopover({
  children,
  content,
  className,
  offset = 8,
  placement = 'bottom',
  width = 260,
  matchTriggerWidth = false,
  onOpenChange,
  showArrow = true,
}: OriginAwarePopoverProps) {
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const { mounted, visible } = usePresence(open, DURATION.fast);

  const [placementState, setPlacementState] = React.useState<{
    top: number;
    left: number;
    panelWidth: number;
    arrowLeft: number;
    arrowTop: number;
    actualPlacement: 'bottom' | 'top' | 'left' | 'right';
    originX: number;
    originY: number;
  } | null>(null);

  const toggle = React.useCallback(() => setOpen((v) => !v), []);
  const close = React.useCallback(() => setOpen(false), []);

  const measure = React.useCallback(() => {
    const t = triggerRef.current;
    if (!t || typeof window === 'undefined') return;

    const r = t.getBoundingClientRect();
    const panelW = matchTriggerWidth
      ? Math.max(r.width, 120)
      : typeof width === 'number'
        ? width
        : parseInt(width, 10);
    const panelH = panelRef.current?.offsetHeight ?? 200;

    let top = 0;
    let left = 0;
    let arrowLeft = 0;
    let arrowTop = 0;
    let actualPlacement: 'bottom' | 'top' | 'left' | 'right' = placement;

    const tryPlacement = (p: 'bottom' | 'top' | 'left' | 'right') => {
      switch (p) {
        case 'bottom': {
          left = Math.max(8, Math.min(window.innerWidth - panelW - 8, r.left + r.width / 2 - panelW / 2));
          top = r.bottom + offset;
          arrowLeft = r.left + r.width / 2 - left;
          arrowTop = -ARROW_SIZE;
          return top + panelH <= window.innerHeight - 8;
        }
        case 'top': {
          left = Math.max(8, Math.min(window.innerWidth - panelW - 8, r.left + r.width / 2 - panelW / 2));
          top = r.top - offset - panelH;
          arrowLeft = r.left + r.width / 2 - left;
          arrowTop = panelH;
          return top >= 8;
        }
        case 'right': {
          left = r.right + offset;
          top = Math.max(8, Math.min(window.innerHeight - panelH - 8, r.top + r.height / 2 - panelH / 2));
          arrowLeft = -ARROW_SIZE;
          arrowTop = r.top + r.height / 2 - top;
          return left + panelW <= window.innerWidth - 8;
        }
        case 'left': {
          left = r.left - offset - panelW;
          top = Math.max(8, Math.min(window.innerHeight - panelH - 8, r.top + r.height / 2 - panelH / 2));
          arrowLeft = panelW;
          arrowTop = r.top + r.height / 2 - top;
          return left >= 8;
        }
      }
    };

    if (!tryPlacement(placement)) {
      const flipped = placement === 'bottom' ? 'top' : placement === 'top' ? 'bottom' : placement === 'left' ? 'right' : 'left';
      if (!tryPlacement(flipped)) {
        switch (placement) {
          case 'bottom': case 'top': {
            left = Math.max(8, Math.min(window.innerWidth - panelW - 8, r.left + r.width / 2 - panelW / 2));
            top = placement === 'bottom' ? r.bottom + offset : r.top - offset - panelH;
            if (top + panelH > window.innerHeight - 8) top = window.innerHeight - panelH - 8;
            if (top < 8) top = 8;
            arrowLeft = r.left + r.width / 2 - left;
            arrowTop = placement === 'bottom' ? -ARROW_SIZE : panelH;
            break;
          }
          case 'left': case 'right': {
            top = Math.max(8, Math.min(window.innerHeight - panelH - 8, r.top + r.height / 2 - panelH / 2));
            left = placement === 'right' ? r.right + offset : r.left - offset - panelW;
            if (left + panelW > window.innerWidth - 8) left = window.innerWidth - panelW - 8;
            if (left < 8) left = 8;
            arrowTop = r.top + r.height / 2 - top;
            arrowLeft = placement === 'right' ? -ARROW_SIZE : panelW;
            break;
          }
        }
        actualPlacement = placement;
      } else {
        actualPlacement = flipped;
      }
    }

    // Calculate origin point relative to panel for transform-origin
    const originX = r.left + r.width / 2 - left;
    const originY = r.top + r.height / 2 - top;

    setPlacementState({ top, left, panelWidth: panelW, arrowLeft, arrowTop, actualPlacement, originX, originY });
  }, [placement, width, offset, matchTriggerWidth]);

  React.useLayoutEffect(() => {
    if (open) measure();
  }, [open, measure]);

  React.useEffect(() => {
    if (!open) return;
    const handler = () => measure();
    window.addEventListener('scroll', handler, true);
    window.addEventListener('resize', handler);
    return () => {
      window.removeEventListener('scroll', handler, true);
      window.removeEventListener('resize', handler);
    };
  }, [open, measure]);

  React.useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      const node = e.target as Node;
      if (panelRef.current?.contains(node) || triggerRef.current?.contains(node)) return;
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

  React.useLayoutEffect(() => {
    if (mounted && open) measure();
  }, [mounted, open, measure]);

  const reduced = prefersReducedMotion();
  const shown = visible && open;

  const panel =
    mounted && placementState && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={panelRef}
            role="menu"
            style={{
              position: 'fixed',
              top: placementState.top,
              left: placementState.left,
              width: placementState.panelWidth,
              opacity: shown ? 1 : 0,
              transform: shown
                ? 'scale(1)'
                : 'scale(0.2)',
              transformOrigin: `${placementState.originX}px ${placementState.originY}px`,
              transition: reduced
                ? 'none'
                : `opacity ${shown ? DURATION.base : DURATION.fast}ms ${shown ? EASE_OUT : EASE_IN}, transform ${
                    shown ? DURATION.base : DURATION.fast
                  }ms ${shown ? EASE_OUT : EASE_IN}`,
              pointerEvents: shown ? 'auto' : 'none',
              willChange: 'transform, opacity',
              zIndex: 99998,
            }}
            className={cn(
              'overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15',
              className,
            )}
          >
            {showArrow && (
              <div
                style={{
                  position: 'absolute',
                  left: Math.max(ARROW_SIZE, Math.min(placementState.arrowLeft, placementState.panelWidth - ARROW_SIZE)),
                  top: placementState.arrowTop,
                  transform: 'translateX(-50%)',
                }}
                className={cn(
                  'w-0 h-0 border-solid',
                  placementState.actualPlacement === 'bottom'
                    ? 'top-0 border-b-white border-x-transparent border-t-transparent border-b-[6px] border-x-[6px]'
                    : placementState.actualPlacement === 'top'
                      ? 'bottom-0 border-t-white border-x-transparent border-b-transparent border-t-[6px] border-x-[6px]'
                      : placementState.actualPlacement === 'right'
                        ? 'left-0 border-l-white border-y-transparent border-r-transparent border-l-[6px] border-y-[6px]'
                        : 'right-0 border-r-white border-y-transparent border-l-transparent border-r-[6px] border-y-[6px]',
                )}
              />
            )}
            <div className="py-2">{content}</div>
          </div>,
          document.body,
        )
      : null;

  const triggerProps = { ref: triggerRef, toggle, close, open };

  onOpenChange?.(open);

  return <>{children(triggerProps)}{panel}</>;
}
