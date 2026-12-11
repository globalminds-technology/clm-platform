import * as React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  LogOut,
  User as UserIcon,
  Shield,
} from 'lucide-react';
import { cn } from '../utils/cn';
import { DURATION, EASE_OUT, transition } from '../utils/motion';
import { usePhoneLayout } from '../hooks/usePhoneLayout';
import { OriginAwarePopover } from './OriginAwarePopover';

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: string | number;
  active?: boolean;
  onClick: () => void;
  hidden?: boolean;
}

export interface SidebarUser {
  name: string;
  role: string;
  initials: string;
  email?: string;
}

export interface SidebarProps {
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  brandName: string;
  brandIcon: React.ReactNode;
  items: SidebarNavItem[];
  user?: SidebarUser;
  onLogout?: () => void;
  onOpenProfile?: () => void;
  className?: string;
}

/**
 * Sidebar with an animated sliding active indicator.
 *
 * The indicator's position/size is measured from the active button's
 * getBoundingClientRect and transitions with a spring-like ease-out.
 * Rapid navigation clicks are interruptible — the indicator chases the
 * latest target without queueing.
 */
export const Sidebar: React.FC<SidebarProps> = ({
  isCollapsed,
  onToggleCollapse,
  brandName,
  brandIcon,
  items,
  user,
  onLogout,
  onOpenProfile,
  className,
}) => {
  const [indicator, setIndicator] = React.useState<{ top: number; height: number } | null>(null);
  const navRef = React.useRef<HTMLDivElement>(null);
  const isPhone = usePhoneLayout();

  // Find the currently active item's id for dependency tracking
  const activeItemId = items.find((i) => !i.hidden && i.active)?.id;

  const measure = React.useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    const active = nav.querySelector<HTMLButtonElement>('[data-sidebar-active="true"]');
    if (!active) {
      setIndicator(null);
      return;
    }
    const { top, height } = active.getBoundingClientRect();
    const navRect = nav.getBoundingClientRect();
    setIndicator({ top: top - navRect.top, height });
  }, []);

  React.useLayoutEffect(() => {
    measure();
    const id = requestAnimationFrame(() => measure());
    return () => cancelAnimationFrame(id);
  }, [isCollapsed, activeItemId, measure]);

  React.useEffect(() => {
    if (!navRef.current) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(navRef.current);
    return () => ro.disconnect();
  }, [measure]);

  const visibleItems = items.filter((i) => !i.hidden);

  const profileMenu = user ? (
    <div className="py-1 space-y-0.5 min-w-[180px]">
      <div className="px-3 py-2 border-b border-slate-100">
        <div className="text-xs font-bold text-slate-900 truncate">{user.name}</div>
        {user.email && <div className="text-[11px] text-slate-500 truncate mt-0.5">{user.email}</div>}
        <div className="text-[10px] font-bold text-blue-600 uppercase tracking-wider mt-1 flex items-center gap-1">
          <Shield className="h-3 w-3" />
          {user.role}
        </div>
      </div>
      {onOpenProfile && (
        <button
          type="button"
          onClick={() => onOpenProfile()}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors text-left"
        >
          <UserIcon className="h-3.5 w-3.5 text-slate-500" />
          <span>Profile & Account</span>
        </button>
      )}
      {onLogout && (
        <button
          type="button"
          onClick={() => onLogout()}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition-colors text-left"
        >
          <LogOut className="h-3.5 w-3.5 text-rose-500" />
          <span>Log Out</span>
        </button>
      )}
    </div>
  ) : null;

  // The phone shell owns navigation below 768px and in short landscape.
  if (isPhone) return null;

  return (
    <aside
      className={cn(
        'max-md:hidden h-[calc(100dvh_-_1.5rem)] sticky top-3 flex flex-col overflow-hidden bg-white rounded-[28px] border border-slate-100 shadow-[0_10px_30px_-4px_rgba(15,23,42,0.04)] transition-all duration-300 ease-in-out shrink-0 z-30 select-none',
        isCollapsed ? 'w-[72px] p-2.5' : 'w-64 p-3.5',
        className,
      )}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Top: Brand + Collapse Toggle */}
        {isCollapsed ? (
          <div className="shrink-0 flex flex-col items-center pb-3.5 mb-3 border-b border-slate-100 gap-2">
            <div className="h-11 w-11 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20 shrink-0">
              {brandIcon}
            </div>
            <button
              onClick={onToggleCollapse}
              className="h-6 w-6 rounded-full bg-slate-50 hover:bg-slate-100 text-slate-500 hover:text-slate-900 flex items-center justify-center border border-slate-200 transition-colors shadow-xs"
              title="Expand sidebar"
              aria-label="Expand sidebar"
            >
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="shrink-0 flex items-center justify-between gap-2 pb-4 mb-3 border-b border-slate-100 px-1 min-h-[48px]">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="h-10 w-10 shrink-0 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20 overflow-hidden">
                {brandIcon}
              </div>
              <div className="min-w-0 flex-1 flex flex-col justify-center">
                <h1
                  className="font-extrabold text-[15px] leading-snug tracking-tight text-[#0F172A] line-clamp-2 break-words"
                  title={brandName}
                >
                  {brandName}
                </h1>
              </div>
            </div>
            <button
              onClick={onToggleCollapse}
              className="h-8 w-8 rounded-full bg-slate-50 hover:bg-slate-100 text-slate-500 hover:text-slate-900 flex items-center justify-center border border-slate-200 transition-colors shadow-xs shrink-0"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Navigation with Sliding Indicator */}
        <nav ref={navRef} className="relative min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain" role="navigation" aria-label="Main navigation">
          {indicator && !isCollapsed && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 right-0 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 shadow-md shadow-blue-500/25"
              style={{
                top: indicator.top,
                height: indicator.height,
                transition: transition('top, height', DURATION.move, EASE_OUT),
              }}
            />
          )}

          {visibleItems.map((item) => (
            <button
              key={item.id}
              onClick={item.onClick}
              title={isCollapsed ? item.label : undefined}
              data-sidebar-active={item.active ? 'true' : 'false'}
              className={cn(
                'relative z-[1] transition-all duration-200 group flex items-center outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                isCollapsed
                  ? 'w-11 h-11 mx-auto justify-center rounded-2xl p-0'
                  : 'w-full py-2.5 px-3.5 justify-between rounded-2xl text-sm font-semibold',
                item.active
                  ? isCollapsed
                    ? 'bg-gradient-to-tr from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/25'
                    : 'text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50',
              )}
            >
              <div className="relative flex items-center justify-center shrink-0">
                <span className="h-5 w-5 flex items-center justify-center">{item.icon}</span>
                {isCollapsed && item.badge !== undefined && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shadow-xs border border-white">
                    {item.badge}
                  </span>
                )}
              </div>

              {!isCollapsed && (
                <div className="flex items-center justify-between flex-1 min-w-0 ml-3">
                  <span className="truncate">{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ml-2',
                        item.active ? 'bg-white/20 text-white' : 'bg-blue-600 text-white',
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              )}

              {isCollapsed && (
                <div className="absolute left-full ml-3 px-3 py-1.5 bg-[#0F172A] text-white text-xs font-medium rounded-xl shadow-lg whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50">
                  {item.label} {item.badge !== undefined && `(${item.badge})`}
                </div>
              )}
            </button>
          ))}
        </nav>
      </div>

      {/* Bottom: User capsule with OriginAwarePopover */}
      {user && (
        <div className="shrink-0 pt-3 border-t border-slate-100">
          <OriginAwarePopover
            placement="bottom"
            offset={6}
            width={isCollapsed ? 220 : 240}
            content={profileMenu}
          >
            {({ ref, toggle }) => (
              <div
                ref={ref as React.RefObject<HTMLDivElement>}
                onClick={toggle}
                className={cn(
                  'flex items-center rounded-2xl transition-colors cursor-pointer',
                  isCollapsed ? 'justify-center p-0' : 'p-1.5 justify-between hover:bg-slate-50',
                )}
              >
                <div className={cn('flex items-center gap-2.5 min-w-0 cursor-pointer flex-1', isCollapsed && 'justify-center')}>
                  <div className="h-9 w-9 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
                    {user.initials}
                  </div>
                  {!isCollapsed && (
                    <div className="min-w-0 flex-1 text-left">
                      <div className="text-xs font-bold text-[#0F172A] truncate leading-tight">{user.name}</div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">{user.role}</div>
                    </div>
                  )}
                </div>
                {!isCollapsed && <MoreVertical className="h-4 w-4 text-slate-400 shrink-0" />}
              </div>
            )}
          </OriginAwarePopover>
        </div>
      )}
    </aside>
  );
};
