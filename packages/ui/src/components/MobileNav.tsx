import * as React from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, X, LogOut, ChevronRight } from 'lucide-react';
import { cn } from '../utils/cn';
import { DURATION, prefersReducedMotion } from '../utils/motion';
import { usePresence } from '../hooks/usePresence';
import { usePhoneLayout, useShortLandscape } from '../hooks/usePhoneLayout';

export interface MobileNavItem {
  id: string;
  /** Short label shown under the icon. */
  label: string;
  /** Full label used in the overflow sheet. */
  fullLabel?: string;
  icon: React.ReactNode;
  badge?: string | number;
  active?: boolean;
  onClick: () => void;
}

export interface MobileNavUser {
  name: string;
  role: string;
  initials: string;
  email?: string;
}

export interface MobileNavProps {
  /** Destinations shown in the bar (4 if there is overflow, otherwise up to 5). */
  primary: MobileNavItem[];
  /** Destinations that move into the "More" sheet. */
  overflow?: MobileNavItem[];
  accent?: 'blue' | 'emerald';
  user?: MobileNavUser;
  onLogout?: () => void;
}

const ACCENT = {
  blue: {
    text: 'text-blue-600',
    pill: 'bg-blue-50',
    bar: 'bg-blue-600',
    badge: 'bg-blue-600',
    button: 'hover:text-blue-600',
  },
  emerald: {
    text: 'text-emerald-600',
    pill: 'bg-emerald-50',
    bar: 'bg-emerald-600',
    badge: 'bg-emerald-600',
    button: 'hover:text-emerald-600',
  },
} as const;

/**
 * Bottom tab bar for phones. Fitts's law: every slot is a full-height,
 * thumb-width target (≥56px tall, ≥64px wide). The bar is hidden from `lg`
 * upward, where the sticky sidebar takes over.
 *
 * More than `maxSlots` destinations move the tail into a "More" sheet.
 */
export const MobileNav: React.FC<MobileNavProps> = ({
  primary,
  overflow,
  accent = 'blue',
  user,
  onLogout,
}) => {
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const { mounted, visible } = usePresence(sheetOpen, DURATION.fast);
  const reduced = prefersReducedMotion();
  const isPhone = usePhoneLayout();
  const isShort = useShortLandscape();
  const tone = ACCENT[accent];

  const overflowItems = overflow ?? [];
  const hasOverflow = overflowItems.length > 0;
  const barItems = primary.slice(0, hasOverflow ? 4 : 5);

  // ---- sheet drag-to-dismiss (Vaul-style: distance OR fling velocity) ----
  const [dragY, setDragY] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const drag = React.useRef({ startY: 0, lastY: 0, lastT: 0, velocity: 0 });

  const closeSheet = React.useCallback(() => setSheetOpen(false), []);

  React.useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSheet();
    };
    document.addEventListener('keydown', onKey);
    // Lock page scroll behind the sheet.
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [sheetOpen, closeSheet]);

  if (!isPhone) return null;

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { startY: e.clientY, lastY: e.clientY, lastT: performance.now(), velocity: 0 };
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    const now = performance.now();
    const dt = Math.max(1, now - drag.current.lastT);
    drag.current.velocity = (e.clientY - drag.current.lastY) / dt;
    drag.current.lastY = e.clientY;
    drag.current.lastT = now;
    setDragY(Math.max(0, e.clientY - drag.current.startY));
  };

  const onPointerUp = () => {
    if (!dragging) return;
    setDragging(false);
    const height = 420;
    const shouldClose = dragY > height * 0.25 || drag.current.velocity > 0.4;
    if (shouldClose) {
      closeSheet();
    }
    setDragY(0);
  };

  const sheetStyle: React.CSSProperties =
    reduced || dragging
      ? { transform: `translateY(${dragY}px)`, transition: 'none' }
      : {
          transform: visible ? `translateY(${dragY}px)` : 'translateY(100%)',
          transition: `transform ${visible ? DURATION.base : DURATION.fast}ms ${
            visible ? 'cubic-bezier(0.16, 1, 0.3, 1)' : 'cubic-bezier(0.7, 0, 0.84, 0)'
          }`,
        };

  const sheet =
    mounted && typeof document !== 'undefined'
      ? createPortal(
          <div className="fixed inset-0 z-[80]" role="presentation">
            {/* Scrim: 40% black, fades with the sheet (ui-principles #10) */}
            <div
              onClick={closeSheet}
              className="absolute inset-0 bg-slate-900/40"
              style={{
                opacity: visible ? 1 : 0,
                transition: reduced
                  ? 'none'
                  : `opacity ${visible ? DURATION.base : DURATION.fast}ms ease-out`,
              }}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="More navigation"
              className="absolute inset-x-0 bottom-0 rounded-t-[28px] bg-white shadow-[0_-20px_60px_-20px_rgba(15,23,42,0.45)]"
              style={sheetStyle}
            >
              {/* Drag handle (signifier, ui-principles-3 #16) */}
              <div
                className="flex justify-center pb-1 pt-2.5 touch-none cursor-grab active:cursor-grabbing"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              >
                <span className="h-1.5 w-10 rounded-full bg-slate-200" />
              </div>

              <div className="flex items-center justify-between px-5 pb-1 pt-1">
                <h2 className="text-sm font-extrabold tracking-tight text-[#0F172A]">
                  All pages
                </h2>
                <button
                  type="button"
                  onClick={closeSheet}
                  aria-label="Close menu"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="max-h-[62vh] overflow-y-auto px-3 pb-2">
                {overflowItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      closeSheet();
                      item.onClick();
                    }}
                    className={cn(
                      'flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-3 text-left transition-colors',
                      item.active ? cn(tone.pill, tone.text) : 'text-slate-700 hover:bg-slate-50',
                    )}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/70 ring-1 ring-slate-100">
                      {item.icon}
                    </span>
                    <span className="flex-1 text-sm font-bold">{item.fullLabel ?? item.label}</span>
                    {item.badge !== undefined && (
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[11px] font-bold text-white',
                          tone.badge,
                        )}
                      >
                        {item.badge}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </button>
                ))}
              </div>

              {user && (
                <div
                  className="flex items-center gap-3 border-t border-slate-100 px-5 py-3"
                  style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                    {user.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-[#0F172A]">{user.name}</div>
                    <div className="truncate text-[11px] text-slate-400">{user.role}</div>
                  </div>
                  {onLogout && (
                    <button
                      type="button"
                      onClick={() => {
                        closeSheet();
                        onLogout();
                      }}
                      className="flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-50"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Log out
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-40"
      >
        <div
          className="border-t border-slate-200/70 bg-white/95 shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.25)] backdrop-blur-xl"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="flex items-stretch">
            {barItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                aria-current={item.active ? 'page' : undefined}
                aria-label={
                  item.badge !== undefined ? `${item.label}, ${item.badge}` : undefined
                }
                className={cn(
                  'relative flex flex-1 items-center justify-center px-1 text-[10px] font-bold transition-colors',
                  isShort
                    ? 'min-h-[44px] flex-row gap-1.5 text-[11px]'
                    : 'min-h-[58px] flex-col gap-1 pt-1.5 pb-1.5',
                  item.active ? tone.text : cn('text-slate-500', tone.button),
                )}
              >
                {/* Active marker: one accent element per view (Von Restorff) */}
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-0 h-[3px] w-7 rounded-full transition-all duration-200',
                    item.active ? tone.bar : 'bg-transparent',
                  )}
                />
                <span
                  className={cn(
                    'relative flex items-center justify-center rounded-full transition-colors',
                    isShort ? 'h-5 w-6' : 'h-7 w-12',
                    item.active && tone.pill,
                  )}
                >
                  {item.icon}
                  {item.badge !== undefined && (
                    <span
                      className={cn(
                        'absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white',
                        tone.badge,
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </span>
                <span className="max-w-full truncate leading-none">{item.label}</span>
              </button>
            ))}

            {hasOverflow && (
              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={sheetOpen}
                className={cn(
                  'relative flex flex-1 items-center justify-center px-1 text-[10px] font-bold transition-colors',
                  isShort
                    ? 'min-h-[44px] flex-row gap-1.5 text-[11px]'
                    : 'min-h-[58px] flex-col gap-1 pt-1.5 pb-1.5',
                  overflowItems.some((i) => i.active)
                    ? tone.text
                    : cn('text-slate-500', tone.button),
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-0 h-[3px] w-7 rounded-full transition-all duration-200',
                    overflowItems.some((i) => i.active) ? tone.bar : 'bg-transparent',
                  )}
                />
                <span
                  className={cn(
                    'flex items-center justify-center rounded-full transition-colors',
                    isShort ? 'h-5 w-6' : 'h-7 w-12',
                    overflowItems.some((i) => i.active) && tone.pill,
                  )}
                >
                  <MoreHorizontal className="h-5 w-5" />
                </span>
                <span className="leading-none">More</span>
              </button>
            )}
          </div>
        </div>
      </nav>
      {sheet}
    </>
  );
};
